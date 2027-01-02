use super::{AppError, filter};
use arrow_array::{Array, FixedSizeListArray, Float32Array, UInt64Array};
use arrow_schema::DataType;
use futures::StreamExt;
use lance_linalg::distance::MetricType;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Query {
  field: String,
  row: usize,
  k: usize,
  metric: Metric,
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Metric {
  Cosine,
  L2,
}

pub(super) fn dimensions(name: &str, ty: &DataType) -> Option<i32> {
  match ty {
    DataType::FixedSizeList(child, n)
      if (1..=2048).contains(n)
        && child.data_type() == &DataType::Float32
        && !name.is_empty()
        && name.len() <= 256
        && !name.contains(['.', '`'])
        && !matches!(name, "_distance" | "_rowoffset" | "_rowid" | "_rowaddr") =>
    {
      Some(*n)
    }
    _ => None,
  }
}

fn squared_norm(values: &Float32Array) -> f32 {
  // PrimitiveArray::slice already slices the ScalarBuffer returned by values().
  values.values().iter().map(|v| v * v).sum()
}

fn invalid() -> AppError {
  AppError::Unsupported("invalid Lance similarity query or reference vector".into())
}

pub(super) async fn search(
  ds: &lance::Dataset,
  raw: &str,
  conditions: Option<&str>,
  total: usize,
  map: impl Fn(lance::Error) -> AppError + Copy,
) -> Result<(Vec<u64>, Vec<f32>), AppError> {
  let query: Query = serde_json::from_str(raw).map_err(|_| invalid())?;
  if !(1..=50).contains(&query.k)
    || !(1..=total).contains(&query.row)
    || ds
      .schema()
      .fields
      .iter()
      .any(|f| matches!(f.name.as_str(), "_distance" | "_rowoffset"))
  {
    return Err(invalid());
  }
  let field = ds
    .schema()
    .fields
    .iter()
    .find(|f| f.name == query.field)
    .ok_or_else(invalid)?;
  dimensions(&field.name, &field.data_type()).ok_or_else(invalid)?;
  let index = (query.row - 1) as u64;
  let projection = ds.schema().project_by_ids(&[field.id], true);
  let batch = ds.take(&[index], projection).await.map_err(map)?;
  let vectors = batch
    .column(0)
    .as_any()
    .downcast_ref::<FixedSizeListArray>()
    .ok_or_else(invalid)?;
  if vectors.len() != 1 || vectors.is_null(0) {
    return Err(invalid());
  }
  let vector = vectors.value(0);
  let values = vector
    .as_any()
    .downcast_ref::<Float32Array>()
    .ok_or_else(invalid)?;
  let norm = squared_norm(values);
  if values.null_count() != 0
    || !norm.is_finite()
    || (matches!(query.metric, Metric::Cosine) && norm == 0.0)
  {
    return Err(invalid());
  }
  let metric = match query.metric {
    Metric::Cosine => MetricType::Cosine,
    Metric::L2 => MetricType::L2,
  };
  let mut scanner = ds.scan();
  if let Some(raw) = conditions {
    scanner
      .filter_expr(filter::expression(ds.schema(), raw)?)
      .prefilter(true);
  }
  // Exact, bounded top-k. An approximate index may change ordering across
  // rebuilds or use a different metric. Request one extra to exclude the seed.
  scanner
    .nearest(&field.name, values, query.k + 1)
    .map_err(map)?
    .distance_metric(metric)
    .use_index(false)
    .batch_size(512)
    .batch_readahead(1)
    .fragment_readahead(1)
    .target_parallelism(1)
    .io_buffer_size(2 << 20)
    .project(&["_rowoffset"])
    .map_err(map)?;
  let mut stream = scanner.try_into_stream().await.map_err(map)?;
  let mut hits = Vec::new();
  while let Some(batch) = stream.next().await {
    let batch = batch.map_err(map)?;
    let offsets = batch
      .column_by_name("_rowoffset")
      .and_then(|a| a.as_any().downcast_ref::<UInt64Array>())
      .ok_or_else(invalid)?;
    let distances = batch
      .column_by_name("_distance")
      .and_then(|a| a.as_any().downcast_ref::<Float32Array>())
      .ok_or_else(invalid)?;
    for (row, dist) in offsets.iter().zip(distances.iter()) {
      if let (Some(row), Some(dist)) = (row, dist)
        && row != index
        && dist.is_finite()
      {
        hits.push((row, dist));
      }
    }
  }
  hits.sort_by(|a, b| a.1.total_cmp(&b.1).then(a.0.cmp(&b.0)));
  hits.truncate(query.k);
  Ok(hits.into_iter().unzip())
}

#[cfg(test)]
mod tests {
  use super::super::{PageQuery, page};
  use super::*;
  use crate::storage::local::LocalFsBackend;
  use arrow_array::{Int32Array, RecordBatch, RecordBatchIterator, types::Float32Type};
  use std::sync::Arc;

  #[test]
  fn norm_only_reads_the_selected_vector() {
    let values = Float32Array::from(vec![f32::NAN, 3.0, 4.0, f32::INFINITY]);
    assert_eq!(squared_norm(&values.slice(1, 2)), 25.0);
  }

  #[tokio::test]
  async fn ranks_projected_vectors_after_filter_and_excludes_reference() {
    let vectors = FixedSizeListArray::from_iter_primitive::<Float32Type, _, _>(
      [[1., 0.], [0., 1.], [1., 0.1], [1., 0.2], [0., 0.]]
        .into_iter()
        .map(|pair| Some(pair.map(Some))),
      2,
    );
    let batch = RecordBatch::try_from_iter([
      ("id", Arc::new(Int32Array::from(vec![1, 2, 3, 4, 5])) as _),
      ("vec", Arc::new(vectors) as _),
    ])
    .unwrap();
    let key = "v.lance";
    let root = tempfile::tempdir().unwrap();
    let storage = Arc::new(LocalFsBackend::new(root.path(), false, true));
    let schema = batch.schema();
    let reader = RecordBatchIterator::new([Ok(batch)], schema);
    lance::Dataset::write(reader, root.path().join(key).to_str().unwrap(), None)
      .await
      .unwrap();
    let query = |row, k, metric: &str| PageQuery {
      version: Some(1),
      schema_only: true,
      similar: Some(serde_json::json!({"field":"vec","row":row,"metric":metric,"k":k}).to_string()),
      ..Default::default()
    };
    for metric in ["l2", "cosine"] {
      let result = page(storage.clone(), key, query(1, 2, metric))
        .await
        .unwrap();
      assert_eq!(result.matches, Some(vec![2, 3]));
      assert!(result.distances.unwrap().is_sorted());
      assert_eq!(result.columns[1].dimensions, Some(2));
    }
    let filtered = PageQuery {
      filter: Some(r#"[{"field":"id","op":"ge","value":"4"}]"#.into()),
      ..query(1, 1, "l2")
    };
    assert_eq!(
      page(storage.clone(), key, filtered).await.unwrap().matches,
      Some(vec![3])
    );
    for bad in [
      query(0, 1, "l2"),
      query(1, 51, "l2"),
      query(6, 1, "cosine"),
      query(5, 1, "cosine"),
      query(1, 1, "invalid"),
      PageQuery {
        version: None,
        ..query(1, 2, "l2")
      },
      PageQuery {
        physical: true,
        ..query(1, 2, "l2")
      },
    ] {
      assert!(page(storage.clone(), key, bad).await.is_err());
    }
  }
}
