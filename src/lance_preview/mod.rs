mod budget;
mod decimal;
mod embedded;
mod filter;
mod similar;
mod store;
pub mod worker;

use crate::{error::AppError, storage::StorageBackend};
use arrow_schema::DataType;
use axum::{
  http::header,
  response::{IntoResponse, Response},
};
use futures::{StreamExt, TryStreamExt, stream};
use lance::{dataset::builder::DatasetBuilder, datatypes::Schema, session::Session};
use lance_file::{
  reader::{FileReader, FileReaderOptions},
  versions,
};
use lance_io::{
  ReadBatchParams,
  object_store::{ObjectStoreProvider, ObjectStoreRegistry},
  scheduler::{ScanScheduler, SchedulerConfig},
  utils::CachedFileSize,
};
use omni_stream::plugins::lance::{DISPLAY_BYTES, PageQuery};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
  collections::HashSet,
  error::Error as _,
  io::{self, Write},
  sync::Arc,
};

const MAX_SHARED_VERSION: u64 = (1u64 << 53) - 1;
const PAGE_ROWS: usize = 20;
const DISPLAY_LIMIT: &str = "The preview exceeds the 4 MiB display limit.";

// Arrow string escaping and vector formatting can expand a small binary
// batch considerably. Enforce the byte cap while constructing either JSON
// representation, including the schema.
#[derive(Default)]
struct PageBuffer(Vec<u8>);

impl Write for PageBuffer {
  fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
    if buf.len() > DISPLAY_BYTES - self.0.len() {
      return Err(io::Error::new(
        io::ErrorKind::FileTooLarge,
        "Lance page exceeds the display budget",
      ));
    }
    self.0.extend_from_slice(buf);
    Ok(buf.len())
  }
  fn flush(&mut self) -> io::Result<()> {
    Ok(())
  }
}

#[derive(Serialize)]
struct DatasetPage {
  #[serde(skip)]
  image: Option<Vec<u8>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  version: Option<u64>,
  #[serde(skip_serializing_if = "Option::is_none")]
  versions: Option<Vec<u64>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  committed_at: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  file_format: Option<String>,
  #[serde(skip_serializing_if = "Option::is_none")]
  fragments: Option<usize>,
  #[serde(skip_serializing_if = "Option::is_none")]
  file_size: Option<u64>,
  total: usize,
  offset: usize,
  columns: Vec<Column>,
  rows: Vec<Value>,
  #[serde(skip_serializing_if = "Option::is_none")]
  matches: Option<Vec<u64>>,
  #[serde(skip_serializing_if = "Option::is_none")]
  distances: Option<Vec<f32>>,
}

#[derive(Serialize)]
struct Column {
  id: i32,
  name: String,
  #[serde(rename = "type")]
  data_type: String,
  #[serde(skip_serializing_if = "std::ops::Not::not")]
  embedded: bool,
  #[serde(skip_serializing_if = "Option::is_none")]
  dimensions: Option<i32>,
  omitted: bool,
  nullable: bool,
}

async fn page_response(
  backend: Arc<dyn StorageBackend>,
  key: &str,
  query: PageQuery,
) -> Result<Response, AppError> {
  let page = page(backend, key, query).await?;
  if let Some(bytes) = page.image {
    return Ok(bytes.into_response());
  }
  let mut output = PageBuffer::default();
  budget::format_output(|| serde_json::to_writer(&mut output, &page)).map_err(|e| {
    if e.io_error_kind() == Some(io::ErrorKind::FileTooLarge) {
      AppError::LancePageTooLarge(DISPLAY_LIMIT)
    } else {
      AppError::Unsupported(e.to_string())
    }
  })?;
  Ok(([(header::CONTENT_TYPE, "application/json")], output.0).into_response())
}

fn dataset_error(error: lance::Error) -> AppError {
  let mut cause = error.source();
  while let Some(err) = cause {
    if let Some(storage) = err.downcast_ref::<AppError>()
      && (matches!(
        storage,
        AppError::ObjectReadForbidden(_) | AppError::Forbidden(_)
      ) || matches!(storage, AppError::Io(e) if e.kind() == std::io::ErrorKind::PermissionDenied))
    {
      return AppError::Forbidden("access to the dataset was denied".into());
    }
    cause = err.source();
  }
  AppError::InvalidModel(format!("Lance: {error}"))
}

fn projected(ty: &DataType) -> bool {
  match ty {
    DataType::FixedSizeList(item, n) => (1..=2048).contains(n) && item.data_type().is_numeric(),
    DataType::Utf8
    | DataType::LargeUtf8
    | DataType::Utf8View
    | DataType::Boolean
    | DataType::Null => true,
    other => other.is_numeric() || other.is_temporal(),
  }
}

fn preview_columns(schema: &Schema, query: &PageQuery) -> Result<(Vec<Column>, Schema), AppError> {
  let ids = query
    .columns
    .as_deref()
    .filter(|_| !query.schema_only)
    .map(serde_json::from_str::<HashSet<i32>>)
    .transpose()
    .map_err(|_| AppError::Unsupported("columns must be a JSON array of field IDs".into()))?;
  let mut columns = Vec::new();
  let mut projection = Schema::default();
  for field in &schema.fields {
    if ids.as_ref().is_some_and(|ids| !ids.contains(&field.id)) {
      continue;
    }
    let ty = field.data_type();
    let embedded = matches!(ty, DataType::Binary | DataType::LargeBinary)
      && !field.is_blob()
      && !field.is_blob_v2();
    if let Some(id) = query.image_field {
      if id == field.id && embedded {
        projection.fields.push(field.clone());
      }
      continue;
    }
    let omitted = !projected(&ty);
    if !query.schema_only && !omitted {
      projection.fields.push(field.clone());
    }
    columns.push(Column {
      id: field.id,
      name: field.name.clone(),
      data_type: ty.to_string(),
      embedded,
      dimensions: if query.physical {
        None
      } else {
        similar::dimensions(&field.name, &ty)
      },
      omitted,
      nullable: field.nullable,
    });
  }
  if query.image_field.is_some() && projection.fields.len() != 1 {
    return Err(AppError::Unsupported(
      "expected one inline binary field".into(),
    ));
  }
  if ids.is_some_and(|ids| ids.is_empty() || ids.len() != projection.fields.len()) {
    return Err(AppError::Unsupported(
      "select one or more previewable columns".into(),
    ));
  }
  Ok((columns, projection))
}

async fn page(
  backend: Arc<dyn StorageBackend>,
  root: &str,
  query: PageQuery,
) -> Result<DatasetPage, AppError> {
  let root = root.trim_end_matches('/');
  if !root.to_ascii_lowercase().ends_with(".lance")
    || root
      .split('/')
      .any(|s| matches!(s, "" | "." | "..") || s.contains('\\'))
  {
    return Err(AppError::InvalidPath(root.into()));
  }
  filter::validate(&query)?;
  if query.history
    && (query.physical
      || !query.schema_only
      || !matches!(query.version, Some(1..=MAX_SHARED_VERSION))
      || query.filter.is_some()
      || query.similar.is_some()
      || query.columns.is_some()
      || query.offset != 0
      || query.limit.is_some())
  {
    return Err(AppError::Unsupported(
      "history requires a pinned dataset schema".into(),
    ));
  }
  let limit = if query.image_field.is_some() {
    if query.schema_only
      || query.columns.is_some()
      || query.limit.is_some()
      || (!query.physical && query.version.is_none())
    {
      return Err(AppError::Unsupported(
        "image reads require a single field and a pinned dataset or physical file".into(),
      ));
    }
    1
  } else {
    query.limit.unwrap_or(PAGE_ROWS)
  };
  if !(1..=PAGE_ROWS).contains(&limit) {
    return Err(AppError::InvalidRange("limit must be 1..20".into()));
  }

  enum Source {
    Dataset(Box<lance::Dataset>),
    File(FileReader),
  }
  let store = Arc::new(store::DatasetStore::new(backend.clone(), root));
  let read_error = |error| {
    if store
      .read_limit_hit
      .load(std::sync::atomic::Ordering::Relaxed)
    {
      AppError::LancePageTooLarge("Reading this preview exceeds the 32 MiB storage read limit.")
    } else {
      dataset_error(error)
    }
  };
  let mut file_size = None;
  let mut source = if query.physical {
    if query.version.is_some() {
      return Err(AppError::Unsupported(
        "physical files have no snapshot version".into(),
      ));
    }
    backend.check_read_scope(root, root).await?;
    let meta = backend.stat(root).await?;
    file_size = Some(meta.size);
    let virtual_uri =
      url::Url::parse("memory:///selected-file").map_err(|e| AppError::Backend(e.to_string()))?;
    let object_store = store
      .new_store(virtual_uri, &Default::default())
      .await
      .map_err(read_error)?;
    let scheduler = ScanScheduler::new(Arc::new(object_store), SchedulerConfig::new(4 << 20));
    let file = scheduler
      .open_file(
        &object_store::path::Path::from("selected-file"),
        &CachedFileSize::new(meta.size),
      )
      .await
      .map_err(read_error)?;
    let reader = FileReader::try_open(
      file,
      None,
      Default::default(),
      &lance::cache::LanceCache::no_cache(),
      FileReaderOptions {
        batch_size_bytes: Some(DISPLAY_BYTES as u64),
        ..Default::default()
      },
    )
    .await
    .map_err(read_error)?;
    Source::File(reader)
  } else {
    // A missing versions directory identifies an ordinary folder. Preserve all
    // subsequent errors (missing fragments, stale snapshots, corrupt manifests).
    if query.version.is_none() {
      backend
        .check_read_scope(root, &format!("{root}/_versions"))
        .await?;
      let versions = backend
        .list_files(&format!("{root}/_versions/"), None)
        .await?;
      if versions.entries.is_empty() {
        return Err(AppError::NotFound("Lance versions directory".into()));
      }
    }

    let registry = Arc::new(ObjectStoreRegistry::empty());
    registry.insert("memory", store.clone());
    let session = Arc::new(Session::new(0, 2 << 20, registry));
    let mut builder = DatasetBuilder::from_uri("memory:///dataset").with_session(session);
    if let Some(version) = query.version {
      builder = builder.with_version(version);
    }
    let ds = builder.load().await.map_err(read_error)?;
    if !ds.manifest().base_paths.is_empty() {
      return Err(AppError::Unsupported("external Lance base paths".into()));
    }
    Source::Dataset(Box::new(ds))
  };
  let (schema, total, version, file_format) = match &source {
    Source::File(f) => (
      f.schema().as_ref(),
      usize::try_from(f.num_rows())
        .map_err(|_| AppError::Unsupported("file row count too large".into()))?,
      None,
      Some(f.version().to_string()),
    ),
    Source::Dataset(ds) => (
      ds.schema(),
      ds.count_rows(None).await.map_err(read_error)?,
      Some(ds.version().version),
      None,
    ),
  };
  if query.offset > total || (query.image_field.is_some() && query.offset == total) {
    return Err(AppError::InvalidRange(
      "offset exceeds dataset row count".into(),
    ));
  }
  let (columns, mut projection) = preview_columns(schema, &query)?;
  let mut result = DatasetPage {
    image: None,
    version,
    file_format,
    file_size,
    total,
    offset: query.offset,
    columns,
    rows: Vec::new(),
    matches: None,
    distances: None,
    versions: if query.history {
      Some(store.history().await?)
    } else {
      None
    },
    committed_at: match &source {
      Source::Dataset(ds) if query.schema_only => Some(ds.manifest().timestamp().to_rfc3339()),
      _ => None,
    },
    fragments: match &source {
      Source::Dataset(ds) => Some(ds.manifest().fragments.len()),
      Source::File(_) => None,
    },
  };
  if let (Some(raw), Source::Dataset(ds)) = (&query.similar, &source) {
    let (positions, distances) =
      similar::search(ds, raw, query.filter.as_deref(), total, read_error).await?;
    result.matches = Some(positions);
    result.distances = Some(distances);
  } else if let (Some(raw), Source::Dataset(ds)) = (&query.filter, &source) {
    result.matches = Some(filter::scan(ds, raw, read_error).await?);
  }
  if query.schema_only {
    return Ok(result);
  }
  let range = filter::indices(&query, total, limit)?;
  let mut rows: Vec<Value> = if range.is_empty() || projection.fields.is_empty() {
    vec![json!({}); range.len()]
  } else {
    // Lance parses names as paths and rejects empty names. Use temporary names
    // only in this request's in-memory snapshot, then restore the Arrow names.
    let mut original_schema = None;
    if let Source::Dataset(ds) = &mut source
      && ds
        .schema()
        .fields
        .iter()
        .any(|f| f.name.is_empty() || f.name.contains('`'))
    {
      original_schema = Some(Arc::new(arrow_schema::Schema::from(&projection)));
      let fields = &mut Arc::make_mut(&mut ds.manifest).schema.fields;
      for field in fields.iter_mut().chain(&mut projection.fields) {
        field.name = format!("f{}", field.id);
      }
    }
    let mut batches = match &source {
      Source::Dataset(ds) if query.indices.is_some() => {
        // Coalesce sparse reads across matching fragments. A page is at
        // most 20 rows, and the client splits an over-budget page on 413.
        let offsets: Vec<_> = range.into_iter().map(|n| n as u64).collect();
        stream::once(async move {
          ds.take(&offsets, Arc::new(projection))
            .await
            .map_err(read_error)
        })
        .boxed()
      }
      Source::Dataset(ds) => {
        let projection = Arc::new(projection);
        // take() materializes every requested row. Decode successive rows on
        // demand so an over-budget page can stop before fetching its tail.
        stream::iter(range)
          .then(move |row| {
            let projection = projection.clone();
            async move { ds.take(&[row as u64], projection).await.map_err(read_error) }
          })
          .boxed()
      }
      Source::File(f) => {
        // Resolve physical columns by ID so literal names are never parsed as paths.
        let (ids, indices) = versions::data_file_columns(f.version(), f.schema());
        let mapping = ids
          .into_iter()
          .zip(indices)
          .filter(|(_, index)| *index >= 0)
          .map(|(id, index)| (id as u32, index as u32))
          .collect();
        let projection =
          versions::reader_projection_from_field_ids(f.version(), &projection, &mapping)
            .map_err(read_error)?;
        f.read_stream_projected(
          ReadBatchParams::Range(query.offset..query.offset + range.len()),
          1,
          1,
          projection,
          lance_encoding::decoder::FilterExpression::no_filter(),
        )
        .await
        .map_err(read_error)?
        .map_err(read_error)
        .boxed()
      }
    };
    if query.image_field.is_some() {
      let batch = batches
        .try_next()
        .await?
        .ok_or_else(|| AppError::NotFound("missing row".into()))?;
      result.image = Some(
        tokio::task::spawn_blocking(move || embedded::render(batch, query.thumbnail))
          .await
          .map_err(|e| AppError::Backend(e.to_string()))??,
      );
      return Ok(result);
    }
    let mut writer: arrow_json::ArrayWriter<_> = arrow_json::WriterBuilder::new()
      .with_encoder_factory(Arc::new(decimal::DecimalStrings))
      .build(PageBuffer::default());
    let write_error = |e: arrow_schema::ArrowError| match e {
      arrow_schema::ArrowError::IoError(_, cause)
        if cause.kind() == io::ErrorKind::FileTooLarge =>
      {
        AppError::LancePageTooLarge(DISPLAY_LIMIT)
      }
      other => AppError::Unsupported(other.to_string()),
    };
    while let Some(batch) = batches.try_next().await? {
      if batch.get_array_memory_size() > DISPLAY_BYTES {
        return Err(AppError::LancePageTooLarge(DISPLAY_LIMIT));
      }
      let batch = if let Some(schema) = &original_schema {
        arrow_array::RecordBatch::try_new(schema.clone(), batch.columns().to_vec())
          .map_err(write_error)?
      } else {
        batch
      };
      budget::format_output(|| writer.write(&batch)).map_err(write_error)?;
    }
    budget::format_output(|| writer.finish()).map_err(write_error)?;
    budget::format_output(|| serde_json::from_slice(&writer.into_inner().0))
      .map_err(|e| AppError::Backend(e.to_string()))?
  };
  for row in &mut rows {
    preserve_integer_precision(row);
  }
  tracing::debug!(
    range_bytes = store.bytes_requested(),
    offset = query.offset,
    "read Lance page"
  );
  result.rows = rows;
  Ok(result)
}

// Preserve values that a JavaScript Number cannot represent exactly.
fn preserve_integer_precision(value: &mut Value) {
  const SAFE: u64 = (1 << 53) - 1;
  match value {
    Value::Number(n)
      if n.as_u64().is_some_and(|v| v > SAFE)
        || n.as_i64().is_some_and(|v| v.unsigned_abs() > SAFE) =>
    {
      *value = Value::String(n.to_string());
    }
    Value::Object(fields) => fields.values_mut().for_each(preserve_integer_precision),
    Value::Array(values) => values.iter_mut().for_each(preserve_integer_precision),
    _ => {}
  }
}

#[cfg(test)]
mod tests {
  use super::*;
  #[test]
  fn preserves_nested_integer_and_decimal_precision() {
    use arrow_array::{Decimal128Array, RecordBatch};
    let mut nested = json!({"items":[{"id":9007199254740993_i64,"count":7}]});
    preserve_integer_precision(&mut nested);
    assert_eq!(
      nested,
      json!({"items":[{"id":"9007199254740993","count":7}]})
    );

    let values = Decimal128Array::from(vec![Some(12345678901234567890123456789_i128), None])
      .with_precision_and_scale(30, 8)
      .unwrap();
    let batch =
      RecordBatch::try_from_iter([("price", Arc::new(values) as arrow_array::ArrayRef)]).unwrap();
    let mut writer: arrow_json::ArrayWriter<_> = arrow_json::WriterBuilder::new()
      .with_encoder_factory(Arc::new(decimal::DecimalStrings))
      .build(Vec::new());
    writer.write(&batch).unwrap();
    writer.finish().unwrap();
    assert_eq!(
      serde_json::from_slice::<Value>(&writer.into_inner()).unwrap(),
      json!([{"price":"123456789012345678901.23456789"}, {}])
    );
  }

  #[test]
  fn separates_inline_images_from_json_projections() {
    use arrow_schema::Field;
    let schema = Schema::try_from(&arrow_schema::Schema::new(vec![
      Field::new("caption", DataType::Utf8, true),
      Field::new("image", DataType::Binary, true),
      Field::new("result", DataType::LargeBinary, true),
    ]))
    .unwrap();
    let (columns, projection) = preview_columns(&schema, &PageQuery::default()).unwrap();
    assert_eq!(projection.fields.len(), 1);
    assert!(columns[1].embedded && columns[1].omitted && columns[2].embedded);
    for id in [0, 1, 2, 3] {
      let query = PageQuery {
        image_field: Some(id),
        ..Default::default()
      };
      let result = preview_columns(&schema, &query);
      if id == 1 || id == 2 {
        let fields = result.unwrap().1.fields;
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].id, id);
      } else {
        assert!(result.is_err());
      }
    }
  }

  #[test]
  fn selects_top_level_ids_in_schema_order() {
    use arrow_schema::Field;

    // The list's child occupies ID 1, so the next top-level ID is 2.
    let arrow = arrow_schema::Schema::new(vec![
      Field::new_list("items", Field::new("item", DataType::Int64, true), true),
      Field::new("x", DataType::Int64, true),
      Field::new("y", DataType::Int64, true),
    ]);
    let schema = Schema::try_from(&arrow).unwrap();
    let query = |ids: &str| PageQuery {
      columns: Some(ids.into()),
      ..Default::default()
    };
    let (columns, _) = preview_columns(&schema, &query("[3,2,3]")).unwrap();
    assert_eq!(columns.iter().map(|c| c.id).collect::<Vec<_>>(), [2, 3]);
    assert!(preview_columns(&schema, &query("[1]")).is_err());
  }

  #[tokio::test]
  async fn column_names_are_literals_in_both_readers() {
    for name in ["`price`", ""] {
      check_column_names(name).await;
    }
  }

  async fn check_column_names(name: &str) {
    use crate::storage::local::LocalFsBackend;
    use arrow_array::{Int64Array, RecordBatch, RecordBatchIterator};

    let root = tempfile::tempdir().unwrap();
    let batch = RecordBatch::try_from_iter([
      ("price", Arc::new(Int64Array::from(vec![11])) as _),
      (name, Arc::new(Int64Array::from(vec![22])) as _),
    ])
    .unwrap();
    let schema = batch.schema();
    let reader = RecordBatchIterator::new([Ok(batch)], schema);
    let key = "names.lance";
    let ds = lance::Dataset::write(reader, root.path().join(key).to_str().unwrap(), None)
      .await
      .unwrap();
    let file = format!("{key}/data/{}", ds.manifest().fragments[0].files[0].path);
    let storage = Arc::new(LocalFsBackend::new(root.path(), false, true));
    for (path, physical) in [(key, false), (file.as_str(), true)] {
      let query = |columns| PageQuery {
        physical,
        columns,
        ..Default::default()
      };
      let all = page(storage.clone(), path, query(None)).await.unwrap();
      assert_eq!(all.rows, [json!({"price": 11, (name): 22})]);
      for (field, value) in all.columns.iter().zip([11, 22]) {
        let selected = query(Some(json!([field.id]).to_string()));
        let result = page(storage.clone(), path, selected).await.unwrap();
        assert_eq!(result.columns.len(), 1);
        assert_eq!(result.columns[0].name, field.name);
        assert_eq!(result.rows, [json!({(&field.name): value})]);
      }
    }
  }

  #[tokio::test]
  async fn reads_only_the_requested_inline_cell() {
    use crate::storage::local::LocalFsBackend;
    use arrow_array::{BinaryArray, RecordBatch, RecordBatchIterator};
    let mut bytes = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgb8(16, 8)
      .write_to(&mut bytes, image::ImageFormat::WebP)
      .unwrap();
    let root = tempfile::tempdir().unwrap();
    let batch = RecordBatch::try_from_iter([(
      "image",
      Arc::new(BinaryArray::from(vec![
        None,
        Some(bytes.get_ref().as_slice()),
      ])) as _,
    )])
    .unwrap();
    let schema = batch.schema();
    let key = "images.lance";
    let ds = lance::Dataset::write(
      RecordBatchIterator::new([Ok(batch)], schema),
      root.path().join(key).to_str().unwrap(),
      None,
    )
    .await
    .unwrap();
    let file = format!("{key}/data/{}", ds.manifest().fragments[0].files[0].path);
    let storage = Arc::new(LocalFsBackend::new(root.path(), false, true));
    let query = |physical: bool| PageQuery {
      physical,
      version: (!physical).then_some(1),
      image_field: Some(0),
      offset: 1,
      ..Default::default()
    };
    for (path, physical) in [(key, false), (file.as_str(), true)] {
      let result = page(storage.clone(), path, query(physical)).await.unwrap();
      assert!(result.rows.is_empty());
      assert_eq!(result.image.as_ref(), Some(bytes.get_ref()));
      for invalid in [
        PageQuery {
          offset: 0,
          ..query(physical)
        },
        PageQuery {
          offset: 2,
          ..query(physical)
        },
        PageQuery {
          schema_only: true,
          ..query(physical)
        },
        PageQuery {
          limit: Some(1),
          ..query(physical)
        },
        PageQuery {
          columns: Some("[0]".into()),
          ..query(physical)
        },
        PageQuery {
          version: physical.then_some(1),
          ..query(physical)
        },
      ] {
        assert!(page(storage.clone(), path, invalid).await.is_err());
      }
    }
  }

  #[tokio::test]
  async fn file_keeps_deleted_rows_and_dataset_respects_snapshot() {
    use crate::storage::local::LocalFsBackend;
    let dir = tempfile::tempdir().unwrap();
    let dataset = dir.path().join("fixture.lance");
    let schema = arrow_schema::Schema::new(vec![
      arrow_schema::Field::new("id", DataType::Int64, false),
      arrow_schema::Field::new("payload", DataType::Binary, true),
    ]);
    let reader = arrow_json::ReaderBuilder::new(Arc::new(schema))
      .build(std::io::Cursor::new(
        b"{\"id\":1}\n{\"id\":9007199254740993}\n",
      ))
      .unwrap();
    let mut ds = lance::Dataset::write(reader, dataset.to_str().unwrap(), None)
      .await
      .unwrap();
    let storage = Arc::new(LocalFsBackend::new(dir.path(), false, true));
    let query = PageQuery {
      offset: 1,
      limit: Some(20),
      version: Some(1),
      ..Default::default()
    };
    let result = page(storage.clone(), "fixture.lance/", query)
      .await
      .unwrap();
    assert!(result.columns[1].omitted);
    assert_eq!(result.total, 2);
    assert_eq!(result.rows, vec![json!({"id":"9007199254740993"})]);
    let file = format!(
      "fixture.lance/data/{}",
      ds.get_fragments()[0].metadata().files[0].path
    );
    ds.delete("id = 1").await.unwrap();
    let history = || PageQuery {
      history: true,
      schema_only: true,
      version: Some(1),
      ..Default::default()
    };
    let first = page(storage.clone(), "fixture.lance/", history())
      .await
      .unwrap();
    assert_eq!(first.versions, Some(vec![2, 1]));
    assert!(first.committed_at.is_some());
    assert_eq!(first.total, 2);
    assert!(first.rows.is_empty());
    assert!(result.versions.is_none());
    for bad in [
      PageQuery {
        physical: true,
        ..history()
      },
      PageQuery {
        version: Some(MAX_SHARED_VERSION + 1),
        ..history()
      },
      PageQuery {
        version: Some(0),
        ..history()
      },
      PageQuery {
        version: None,
        ..history()
      },
      PageQuery {
        schema_only: false,
        ..history()
      },
    ] {
      assert!(page(storage.clone(), "fixture.lance/", bad).await.is_err());
    }
    let query = |physical| PageQuery {
      physical,
      ..Default::default()
    };
    for (key, physical) in [("fixture.lance", false), (file.as_str(), true)] {
      let metadata = page(
        storage.clone(),
        key,
        PageQuery {
          schema_only: true,
          // An empty selection is invalid for data but must not filter the schema.
          columns: Some("[]".into()),
          ..query(physical)
        },
      )
      .await
      .unwrap();
      assert!(metadata.rows.is_empty());
      assert_eq!(metadata.file_size.is_some(), physical);
      assert_eq!(metadata.fragments, (!physical).then_some(1));
      assert_eq!(metadata.columns.len(), 2);
      assert!(metadata.columns[1].nullable);
      for columns in ["[]", "[1]", "[0,99]", "[-1]", r#"["id"]"#, "bad"] {
        let result = page(
          storage.clone(),
          key,
          PageQuery {
            columns: Some(columns.into()),
            ..query(physical)
          },
        )
        .await;
        assert!(matches!(result, Err(AppError::Unsupported(_))));
      }
    }
    let snapshot = page(storage.clone(), "fixture.lance", query(false))
      .await
      .unwrap();
    assert_eq!(snapshot.total, 1);
    assert_eq!(snapshot.version, Some(2));
    assert_eq!(snapshot.rows, result.rows);
    let physical = page(storage.clone(), &file, query(true)).await.unwrap();
    assert_eq!(physical.total, 2);
    assert!(physical.version.is_none());
    assert!(physical.file_format.is_some());
    assert_eq!(
      physical.rows,
      vec![json!({"id":1}), json!({"id":"9007199254740993"})]
    );
    tokio::fs::copy(dir.path().join(&file), dir.path().join("single.lance"))
      .await
      .unwrap();
    let single = page(storage.clone(), "single.lance", query(true))
      .await
      .unwrap();
    assert_eq!(single.rows, physical.rows);

    tokio::fs::remove_file(dir.path().join(&file))
      .await
      .unwrap();
    let missing_file = page(storage.clone(), &file, query(true))
      .await
      .err()
      .unwrap();
    assert_eq!(
      missing_file.into_response().status(),
      axum::http::StatusCode::NOT_FOUND
    );
    let broken_dataset = page(storage, "fixture.lance", query(false))
      .await
      .err()
      .unwrap();
    assert!(matches!(broken_dataset, AppError::InvalidModel(_)));
  }
  #[cfg(unix)]
  #[tokio::test]
  async fn members_must_resolve_inside_the_dataset() {
    use crate::storage::local::LocalFsBackend;
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("preview.lance");
    tokio::fs::create_dir(&root).await.unwrap();
    tokio::fs::write(dir.path().join("sibling"), b"other dataset")
      .await
      .unwrap();
    tokio::fs::symlink("../sibling", root.join("part"))
      .await
      .unwrap();
    let backend = LocalFsBackend::new(dir.path(), true, true);
    assert!(matches!(
      backend
        .check_read_scope("preview.lance", "preview.lance/part")
        .await,
      Err(AppError::Forbidden(_))
    ));
    for follow in [true, false] {
      let backend = LocalFsBackend::new(dir.path(), follow, true);
      assert!(matches!(
        backend
          .get_scoped_file("preview.lance", "preview.lance/part", Default::default())
          .await,
        Err(AppError::Forbidden(_))
      ));
    }
  }

  #[test]
  fn excludes_unbounded_binary_and_large_vectors() {
    assert!(!projected(&DataType::Binary));
    let item = Arc::new(arrow_schema::Field::new("item", DataType::Float32, false));
    assert!(projected(&DataType::FixedSizeList(item.clone(), 768)));
    assert!(!projected(&DataType::FixedSizeList(item, 8192)));
  }
}
