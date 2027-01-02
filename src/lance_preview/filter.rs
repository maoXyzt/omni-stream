use super::{AppError, PageQuery, Schema};
use arrow_array::{Array, UInt64Array};
use arrow_schema::DataType;
use datafusion_expr::{Expr, ident, lit};
use datafusion_functions::string::expr_fn::contains;
use futures::StreamExt;
use serde::Deserialize;

const MAX_MATCHES: usize = 100_000;

fn invalid() -> AppError {
  AppError::Unsupported("invalid Lance filter or row selection".into())
}

pub(super) fn validate(q: &PageQuery) -> Result<(), AppError> {
  if let Some(similar) = &q.similar
    && (similar.len() > 2048 || q.version.is_none() || q.indices.is_some())
  {
    return Err(invalid());
  }
  if let Some(raw) = q.filter.as_ref().or(q.similar.as_ref())
    && (raw.len() > 2048
      || !q.schema_only
      || q.physical
      || q.image_field.is_some()
      || q.offset != 0
      || q.limit.is_some()
      || q.columns.is_some())
  {
    return Err(invalid());
  }
  if let Some(raw) = &q.indices
    && (raw.len() > 512
      || q.schema_only
      || q.physical
      || q.image_field.is_some()
      || q.version.is_none()
      || q.offset != 0
      || q.limit.is_some())
  {
    return Err(invalid());
  }
  Ok(())
}

pub(super) fn indices(q: &PageQuery, total: usize, limit: usize) -> Result<Vec<usize>, AppError> {
  if let Some(raw) = &q.indices {
    let rows: Vec<usize> = serde_json::from_str(raw).map_err(|_| invalid())?;
    if rows.is_empty()
      || rows.len() > super::PAGE_ROWS
      || !rows.is_sorted_by(|a, b| a < b)
      || rows.iter().any(|&n| n >= total)
    {
      return Err(invalid());
    }
    return Ok(rows);
  }
  Ok((q.offset..q.offset.saturating_add(limit).min(total)).collect())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Condition {
  field: String,
  op: String,
  value: String,
}

fn predicate(schema: &Schema, c: Condition) -> Result<Expr, AppError> {
  let f = schema
    .fields
    .iter()
    .find(|f| f.name == c.field)
    .ok_or_else(invalid)?;
  if f.name.is_empty()
    || f.name.contains(['.', '`'])
    || matches!(
      f.name.as_str(),
      "_rowid"
        | "_rowaddr"
        | "_rowoffset"
        | "_row_created_at_version"
        | "_row_last_updated_at_version"
    )
  {
    return Err(invalid());
  }
  let col = ident(&f.name);
  let v = c.value.as_str();
  let ty = f.data_type();
  use DataType::*;
  let numeric = matches!(
    ty,
    Int8 | Int16 | Int32 | Int64 | UInt8 | UInt16 | UInt32 | UInt64 | Float32 | Float64
  );
  if (!numeric && !matches!(ty, Utf8 | LargeUtf8 | Boolean)) || v.len() > 256 {
    return Err(invalid());
  }
  if v.is_empty() {
    match c.op.as_str() {
      "null" => return Ok(col.is_null()),
      "notNull" => return Ok(col.is_not_null()),
      _ => {}
    }
  }
  macro_rules! number {
    ($t:ty) => {
      lit(v.parse::<$t>().map_err(|_| invalid())?)
    };
  }
  let value = match ty {
    Utf8 | LargeUtf8 => {
      if c.op == "contains" && !v.is_empty() {
        return Ok(contains(col, lit(v)));
      }
      lit(v)
    }
    Boolean => number!(bool),
    Int8 => number!(i8),
    Int16 => number!(i16),
    Int32 => number!(i32),
    Int64 => number!(i64),
    UInt8 => number!(u8),
    UInt16 => number!(u16),
    UInt32 => number!(u32),
    UInt64 => number!(u64),
    Float32 if v.parse::<f32>().is_ok_and(f32::is_finite) => number!(f32),
    Float64 if v.parse::<f64>().is_ok_and(f64::is_finite) => number!(f64),
    _ => return Err(invalid()),
  };
  Ok(match c.op.as_str() {
    "eq" => col.eq(value),
    "ne" => col.not_eq(value),
    "lt" if numeric => col.lt(value),
    "le" if numeric => col.lt_eq(value),
    "gt" if numeric => col.gt(value),
    "ge" if numeric => col.gt_eq(value),
    _ => return Err(invalid()),
  })
}

pub(super) fn expression(schema: &Schema, raw: &str) -> Result<Expr, AppError> {
  let conditions: Vec<Condition> = serde_json::from_str(raw).map_err(|_| invalid())?;
  if !(1..=4).contains(&conditions.len()) || schema.fields.iter().any(|f| f.name == "_rowoffset") {
    return Err(invalid());
  }
  let mut conditions = conditions.into_iter().map(|c| predicate(schema, c));
  let first = conditions.next().ok_or_else(invalid)??;
  let expr = conditions.try_fold(first, |a, b| b.map(|b| a.and(b)))?;
  Ok(expr)
}

pub(super) async fn scan(
  ds: &lance::Dataset,
  raw: &str,
  map: impl Fn(lance::Error) -> AppError + Copy,
) -> Result<Vec<u64>, AppError> {
  let expr = expression(ds.schema(), raw)?;
  let mut scanner = ds.scan();
  // Logical offsets account for deleted records. Project only the virtual
  // offset so neither large display columns nor binary values enter the scan.
  scanner
    .filter_expr(expr)
    .scan_in_order(true)
    .batch_size(1024)
    .batch_readahead(1)
    .fragment_readahead(1)
    .target_parallelism(1)
    .io_buffer_size(2 << 20)
    .project(&["_rowoffset"])
    .map_err(map)?
    .limit(Some(MAX_MATCHES as i64 + 1), None)
    .map_err(map)?;
  let mut stream = scanner.try_into_stream().await.map_err(map)?;
  let mut positions = Vec::new();
  while let Some(batch) = stream.next().await {
    let batch = batch.map_err(map)?;
    let offsets = batch
      .column_by_name("_rowoffset")
      .and_then(|a| a.as_any().downcast_ref::<UInt64Array>())
      .ok_or_else(invalid)?;
    if offsets.null_count() > 0 {
      return Err(invalid());
    }
    if positions.len() + offsets.len() > MAX_MATCHES {
      return Err(AppError::LancePageTooLarge(
        "More than 100000 matches. Narrow the filter.",
      ));
    }
    positions.extend_from_slice(offsets.values());
  }
  normalize(&mut positions);
  Ok(positions)
}

fn normalize(positions: &mut Vec<u64>) {
  positions.sort_unstable();
  positions.dedup();
}

#[cfg(test)]
mod tests {
  use super::super::page;
  use super::*;
  use crate::storage::local::LocalFsBackend;
  use arrow_array::{BooleanArray, Int64Array, RecordBatch, RecordBatchIterator, StringArray};
  use std::sync::Arc;

  #[test]
  fn match_positions_are_strictly_increasing() {
    let mut positions = vec![30, 0, 30, 11, 0];
    normalize(&mut positions);
    assert_eq!(positions, [0, 11, 30]);
  }

  #[tokio::test]
  async fn filters_snapshot_offsets_then_projects_only_requested_columns() {
    let root = tempfile::tempdir().unwrap();
    let batch = RecordBatch::try_from_iter([
      (
        "id",
        Arc::new(Int64Array::from(vec![1, 2, 3, 4, 9007199254740993])) as _,
      ),
      (
        "label",
        Arc::new(StringArray::from(vec![
          Some("A"),
          Some("B"),
          None,
          Some("A%_"),
          Some("A' OR 1=1"),
        ])) as _,
      ),
      (
        "checked",
        Arc::new(BooleanArray::from(vec![true, false, true, true, false])) as _,
      ),
    ])
    .unwrap();
    let schema = batch.schema();
    let key = "test.lance";
    let mut ds = lance::Dataset::write(
      RecordBatchIterator::new([Ok(batch)], schema),
      root.path().join(key).to_str().unwrap(),
      None,
    )
    .await
    .unwrap();
    ds.delete("id = 2").await.unwrap();
    let storage = Arc::new(LocalFsBackend::new(root.path(), false, true));
    let query = |version, raw: &str| PageQuery {
      schema_only: true,
      version: Some(version),
      filter: Some(raw.into()),
      ..Default::default()
    };
    let raw =
      r#"[{"field":"id","op":"ge","value":"4"},{"field":"label","op":"contains","value":"A"}]"#;
    let latest = page(storage.clone(), key, query(2, raw)).await.unwrap();
    assert_eq!(latest.matches, Some(vec![2, 3]));
    assert!(latest.rows.is_empty());
    assert_eq!(
      page(storage.clone(), key, query(1, raw))
        .await
        .unwrap()
        .matches,
      Some(vec![3, 4])
    );
    let projected = page(
      storage.clone(),
      key,
      PageQuery {
        version: Some(2),
        indices: Some("[0,3]".into()),
        columns: Some("[0]".into()),
        ..Default::default()
      },
    )
    .await
    .unwrap();
    assert_eq!(
      projected.rows,
      vec![
        serde_json::json!({"id":1}),
        serde_json::json!({"id":"9007199254740993"})
      ]
    );
    for (field, op, value, want) in [
      ("label", "null", "", vec![1]),
      ("label", "contains", "%_", vec![2]),
      ("label", "eq", "A' OR 1=1", vec![3]),
      ("checked", "eq", "true", vec![0, 1, 2]),
      ("id", "eq", "9007199254740993", vec![3]),
      ("id", "lt", "0", vec![]),
    ] {
      let raw = serde_json::json!([{"field":field,"op":op,"value":value}]).to_string();
      assert_eq!(
        page(storage.clone(), key, query(2, &raw))
          .await
          .unwrap()
          .matches,
        Some(want),
        "{raw}"
      );
    }
    for bad in [
      "[]",
      "not json",
      r#"[{"field":"id","op":"eq","value":"1 OR 1=1"}]"#,
      r#"[{"field":"label","op":"sql","value":"a"}]"#,
      r#"[{"field":"missing","op":"eq","value":"1"}]"#,
    ] {
      assert!(page(storage.clone(), key, query(2, bad)).await.is_err());
    }
  }

  #[test]
  fn rejects_ambiguous_and_unbounded_reads() {
    let rows = |raw: &str| PageQuery {
      version: Some(1),
      indices: Some(raw.into()),
      ..Default::default()
    };
    for raw in ["[]", "[1,1]", "[4,3]", "[-1]", "[5]", "[1.5]"] {
      assert!(indices(&rows(raw), 5, 20).is_err());
    }
    assert!(
      indices(
        &rows(&serde_json::json!((0..21).collect::<Vec<_>>()).to_string()),
        22,
        20
      )
      .is_err()
    );
    for bad in [
      PageQuery {
        physical: true,
        ..rows("[1]")
      },
      PageQuery {
        version: None,
        ..rows("[1]")
      },
      PageQuery {
        image_field: Some(0),
        ..rows("[1]")
      },
      PageQuery {
        filter: Some("[]".into()),
        ..rows("[1]")
      },
      PageQuery {
        schema_only: true,
        filter: Some("a".repeat(2049)),
        ..Default::default()
      },
    ] {
      assert!(validate(&bad).is_err());
    }
  }
}
