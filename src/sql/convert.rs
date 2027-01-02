//! `POST /api/convert` — convert a JSONL/NDJSON/TSV/CSV file to Parquet
//! in-place via DuckDB.
//!
//! The endpoint is gated behind the same triple condition as `/api/query`
//! (DuckDB plugin + `auth.enabled` + `[sql].enabled`). It reuses the same
//! sandboxed session setup so the DuckDB process is confined to the storage's
//! root directory (local) or S3 bucket scope (S3) — exactly the same write
//! permissions the SQL editor already grants.
//!
//! ## Async job model
//!
//! Unlike the synchronous `query_handler`, conversions of large files can take
//! tens of minutes and must not be held open in an HTTP connection.  The
//! handler therefore:
//! 1. Validates the request synchronously (auth / format / 409 conflict) and
//!    returns fast error responses for those cases.
//! 2. Registers a job in `SqlState::jobs`, spawns a detached `tokio::spawn`
//!    task that runs the conversion, and immediately returns **202 Accepted**
//!    with `{ "job_id": "…" }`.
//! 3. The detached task updates the job registry when it finishes (done /
//!    failed).  The frontend polls `GET /api/convert/{id}` to track progress.

use std::io;
use std::sync::Arc;
use std::time::Instant;

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::{Extension, Json};
use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::handlers::AppState;
use crate::storage::local::safe_join;

use super::jobs::JobStatusResponse;
use super::session;
use super::{SqlState, SqlTarget};

// --- request / response types ------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ConvertRequest {
  /// Storage-relative path of the source file (e.g.
  /// `"logs/2024/events.jsonl"` or `"data/records.tsv"`).
  /// Supported formats: `.jsonl`, `.ndjson`, `.tsv`, `.csv`.
  /// Leading slashes are stripped.
  pub key: String,
  /// Storage name; defaults to the server's active storage when absent.
  pub storage: Option<String>,
  /// When true, overwrite an existing `.parquet` file at the output path.
  /// When false (default), a pre-existing output causes a 409 Conflict.
  #[serde(default)]
  pub overwrite: bool,
  /// Infer JSONL columns from every record before writing Parquet.
  #[serde(default)]
  pub full_scan: bool,
}

/// Immediate response from `POST /api/convert` (202 Accepted).
/// The client should poll `GET /api/convert/{job_id}` until `state` is
/// `"done"` or `"failed"`.
#[derive(Debug, Serialize)]
pub struct ConvertAccepted {
  pub job_id: String,
}

// --- POST /api/convert -------------------------------------------------------

#[tracing::instrument(skip_all)]
pub async fn convert_handler(
  State(state): State<AppState>,
  Extension(sql_state): Extension<Arc<SqlState>>,
  Json(req): Json<ConvertRequest>,
) -> Result<(StatusCode, Json<ConvertAccepted>), AppError> {
  // Runtime gate: same condition as query_handler.
  if !state.sql_enabled() {
    return Err(AppError::Forbidden(
      "convert endpoint disabled: requires auth.enabled = true (and [sql] enabled)".into(),
    ));
  }

  let key = req.key.trim_start_matches('/');

  let lower = key.to_lowercase();
  let is_json_lines = lower.ends_with(".jsonl") || lower.ends_with(".ndjson");
  let is_csv_like = lower.ends_with(".tsv") || lower.ends_with(".csv");
  if !is_json_lines && !is_csv_like {
    return Err(AppError::Unsupported(format!(
      "convert: expected a .jsonl, .ndjson, .tsv, or .csv source file, got '{key}'"
    )));
  }

  let reader = match (is_json_lines, req.full_scan) {
    (true, false) => Reader::Json,
    (true, true) => Reader::JsonFull,
    (false, false) => Reader::Csv,
    (false, true) => {
      return Err(AppError::Unsupported(
        "full_scan requires JSONL or NDJSON".into(),
      ));
    }
  };

  // Replace the extension with .parquet.
  let dot = key
    .rfind('.')
    .ok_or_else(|| AppError::InvalidPath("missing extension".into()))?;
  let output_key = format!("{}.parquet", &key[..dot]);

  // Resolve the SqlTarget — reuses the same error-handling as query_handler
  // (unknown storage → 404, follow_symlinks=false → 400 Unsupported).
  let (storage_name, target) = sql_state.resolve(req.storage.as_deref())?;
  // The file API trims request selectors. SQL names are exact, so use the
  // resolved key for both the conflict check and publication.
  let backend = &state.entry_by_name(storage_name)?.backend;
  let (in_uri, out_uri) = build_uris(target, key, &output_key)?;
  // Local SQL can reach dot directories hidden by the file API.
  let exists = match target {
    SqlTarget::Local { .. } => tokio::fs::try_exists(&out_uri).await?,
    SqlTarget::S3(_) => match backend.stat(&output_key).await {
      Ok(_) => true,
      Err(AppError::NotFound(_)) => false,
      Err(AppError::Io(e)) if e.kind() == io::ErrorKind::NotFound => false,
      Err(e) => return Err(e),
    },
  };
  if exists && !req.overwrite {
    return Err(AppError::Conflict(format!(
      "output file already exists: '{output_key}'. Set overwrite=true to replace it."
    )));
  }

  // Conversions use a separate thread count (typically 1) so the per-thread
  // non-spillable Parquet row-group write buffer (~64 MiB × threads) fits
  // within memory_limit even for files of several hundred megabytes.
  let mut convert_cfg = sql_state.cfg.clone();
  // Clamp to at least 1: convert_threads = 0 would be invalid for DuckDB
  // (SET threads = 0 is rejected at runtime).  Warn so operators can spot
  // the misconfiguration in logs rather than silently getting threads = 1.
  if convert_cfg.convert_threads == 0 {
    tracing::warn!(
      "convert_threads = 0 is invalid; clamping to 1. \
       Set [sql].convert_threads to a positive integer in the server config."
    );
  }
  convert_cfg.threads = convert_cfg.convert_threads.max(1);
  let session = sql_state.prepare(&convert_cfg, target).await?;
  let stage = match target {
    SqlTarget::Local { .. } => Some(backend.stage_conversion(&output_key, req.overwrite).await?),
    SqlTarget::S3(_) => None,
  };
  let copy_sql = match &stage {
    Some(stage) => build_copy_sql(reader, &in_uri, &stage.path().to_string_lossy()),
    None => build_copy_sql(reader, &in_uri, &out_uri),
  };

  // All synchronous validation passed — register the job and detach.
  let job_id = sql_state.jobs.register();

  // Determine target kind for logging inside the spawned task.
  let is_s3 = matches!(target, SqlTarget::S3(_));
  let storage_name = storage_name.to_owned();

  // Detach the conversion; the HTTP response returns immediately so the client
  // connection is not held open for the full (potentially multi-minute) run.
  let sql_state_task = Arc::clone(&sql_state);
  let job_id_task = job_id.clone();
  tokio::spawn(async move {
    run_conversion_task(
      sql_state_task,
      ConversionTask {
        session,
        httpfs: state.httpfs_ready,
        job_id: job_id_task,
        storage_name,
        reader,
        copy_sql,
        stage,
        out_uri,
        output_key,
        is_s3,
      },
    )
    .await;
  });

  Ok((StatusCode::ACCEPTED, Json(ConvertAccepted { job_id })))
}

// --- GET /api/convert/{job_id} -----------------------------------------------

#[tracing::instrument(skip_all)]
pub async fn convert_status_handler(
  State(state): State<AppState>,
  Extension(sql_state): Extension<Arc<SqlState>>,
  Path(job_id): Path<String>,
) -> Result<Json<JobStatusResponse>, AppError> {
  if !state.sql_enabled() {
    return Err(AppError::Forbidden(
      "convert endpoint disabled: requires auth.enabled = true (and [sql] enabled)".into(),
    ));
  }
  sql_state
    .jobs
    .status(&job_id)
    .map(Json)
    .ok_or_else(|| AppError::NotFound(format!("convert job not found: '{job_id}'")))
}

// --- detached conversion task ------------------------------------------------

/// Parameters forwarded into the detached background conversion task.
struct ConversionTask {
  session: session::Prepared,
  httpfs: Arc<crate::plugins::duckdb::HttpfsStatus>,
  job_id: String,
  storage_name: String,
  reader: Reader,
  copy_sql: String,
  stage: Option<Box<dyn crate::storage::StagedConversion>>,
  out_uri: String,
  output_key: String,
  is_s3: bool,
}

/// The worker timeout covers setup and COPY. Record the result for polling.
async fn run_conversion_task(sql_state: Arc<SqlState>, task: ConversionTask) {
  let ConversionTask {
    session,
    httpfs,
    job_id,
    storage_name,
    reader,
    copy_sql,
    stage,
    out_uri,
    output_key,
    is_s3,
  } = task;
  let timeout_secs = sql_state.cfg.convert_timeout_secs;
  let start = Instant::now();

  use crate::plugins::duckdb::{Operation, Reply};
  let mut result = session
    .execute(
      &httpfs,
      Operation::Convert { copy_sql },
      timeout_secs,
      is_s3,
    )
    .await;
  if let Some(stage) = stage
    && let Err(error) = stage
      .finish(matches!(result, Ok(Reply::Converted(_))))
      .await
  {
    result = Err(error);
  }
  let elapsed = start.elapsed();
  let target_kind = if is_s3 { "s3" } else { "local" };

  match result {
    Ok(Reply::Converted(rows_written)) => {
      // SECURITY: log target kind and out_uri only — never log `setup` (which
      // contains CREATE SECRET … KEY_ID … SECRET …) or any credential field.
      tracing::info!(
        storage = storage_name.as_str(),
        target = target_kind,
        out_uri = %out_uri,
        rows_written,
        elapsed_ms = elapsed.as_millis() as u64,
        "convert succeeded",
      );
      sql_state.jobs.complete(&job_id, output_key, rows_written);
    }
    Err(AppError::QueryTimeout(_)) => {
      tracing::warn!(
        storage = storage_name.as_str(),
        out_uri = %out_uri,
        elapsed_ms = elapsed.as_millis() as u64,
        "convert timed out",
      );
      let msg = format!("Conversion timed out after {timeout_secs}s.");
      sql_state.jobs.fail(
        &job_id,
        msg.clone(),
        format!(
          "The conversion exceeded the {timeout_secs}s limit. \
           For very large files consider increasing `convert_timeout_secs` in \
           the server configuration."
        ),
        msg,
      );
    }
    Ok(Reply::Failed(raw)) => {
      // Match the engine diagnostic, never arbitrary text in a filename or a data value.
      if reader == Reader::Json
        && raw.starts_with("Invalid Input Error: JSON transform error in file")
      {
        sql_state.jobs.fail_with_scan_retry(&job_id, raw);
        return;
      }
      // Re-resolve the target kind for diag. This is a cheap HashMap lookup
      // inside sql_state and cannot fail because the job was only registered
      // after a successful resolve in convert_handler.
      let target_for_diag = sql_state.targets.get(&storage_name);
      let diag = target_for_diag
        .and_then(|t| super::diag::diagnose(t, Some(&out_uri), &raw))
        .unwrap_or_else(|| {
          let hint = if is_s3 {
            format!(
              "Could not write '{}'. Review the S3 endpoint, credentials, and bucket \
               permissions. The DuckDB error is shown below.",
              out_uri,
            )
          } else {
            format!(
              "Could not write '{}'. Check that the storage root is writable by \
               the server process. The DuckDB error is shown below.",
              out_uri,
            )
          };
          super::diag::Diagnosis {
            summary: "The conversion failed.".into(),
            hint,
          }
        });
      // SECURITY: log target kind and out_uri only — never log `setup` or
      // any credential field.
      tracing::error!(
        storage = storage_name.as_str(),
        target = target_kind,
        out_uri = %out_uri,
        summary = %diag.summary,
        "convert failed",
      );
      sql_state.jobs.fail(&job_id, diag.summary, diag.hint, raw);
    }
    Ok(_) => sql_state.jobs.fail(
      &job_id,
      "Invalid plugin response".into(),
      String::new(),
      String::new(),
    ),
    Err(e) => {
      let msg = e.to_string();
      tracing::error!(
        storage = storage_name.as_str(),
        out_uri = %out_uri,
        error = %msg,
        "convert failed (unexpected error)",
      );
      sql_state
        .jobs
        .fail(&job_id, "Conversion failed.".into(), msg.clone(), msg);
    }
  }
}

// --- SQL helpers -------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq)]
enum Reader {
  Csv,
  Json,
  JsonFull,
}

/// Build the COPY statement that converts a JSONL/CSV source to Parquet.
///
/// `ROW_GROUP_SIZE_BYTES '64MB'` caps the per-thread non-spillable Parquet
/// write buffer that DuckDB allocates while writing.  The default (~120 MiB
/// per thread) causes OOM on files of a few hundred megabytes when
/// `memory_limit` is at its default of 512 MB.  Limiting to 64 MiB gives
/// headroom for the JSON/CSV read buffers and the DuckDB buffer pool.
///
/// Note: only the byte ceiling is overridden; `ROW_GROUP_SIZE` (row count)
/// keeps its default of 122,880 rows so the decision is "whichever limit is
/// hit first", which preserves good row-group quality for narrow tables while
/// bounding memory for wide-row datasets.
fn build_copy_sql(reader: Reader, in_uri: &str, out_uri: &str) -> String {
  // Keep the normal path sampled. Full inference can read a remote object twice.
  let (read_fn, options) = match reader {
    Reader::Csv => ("read_csv_auto", ""),
    Reader::Json => ("read_json_auto", ""),
    Reader::JsonFull => ("read_json_auto", ", sample_size = -1"),
  };
  format!(
    "COPY (SELECT * FROM {read_fn}('{}'{options})) TO '{}' (FORMAT PARQUET, ROW_GROUP_SIZE_BYTES '64MB')",
    session::sql_escape(in_uri),
    session::sql_escape(out_uri),
  )
}

// --- URI helpers -------------------------------------------------------------

/// Build the DuckDB-visible URIs for the source file and destination Parquet.
fn build_uris(
  target: &SqlTarget,
  key: &str,
  output_key: &str,
) -> Result<(String, String), AppError> {
  match target {
    SqlTarget::Local { root_path } => {
      let in_full = safe_join(root_path, key)?;
      let out_full = safe_join(root_path, output_key)?;
      Ok((
        in_full.to_string_lossy().into_owned(),
        out_full.to_string_lossy().into_owned(),
      ))
    }
    SqlTarget::S3(s3) => {
      // When the storage pins a single bucket, prepend `s3://<bucket>/`.
      // In multi-bucket mode the key's first segment is already the bucket
      // name, so `s3://<key>` is the correct URI directly.
      let (in_uri, out_uri) = match s3.fixed_bucket() {
        Some(bucket) => (
          format!("s3://{}/{}", bucket, key.trim_start_matches('/')),
          format!("s3://{}/{}", bucket, output_key.trim_start_matches('/')),
        ),
        None => (
          format!("s3://{}", key.trim_start_matches('/')),
          format!("s3://{}", output_key.trim_start_matches('/')),
        ),
      };
      Ok((in_uri, out_uri))
    }
  }
}

// --- tests -------------------------------------------------------------------

#[cfg(test)]
mod tests {
  use std::collections::HashMap;
  use std::path::PathBuf;

  use super::*;
  use crate::config::{LocalConfig, S3Config, SqlConfig, StorageConfig, StorageType};
  use crate::storage::factory::BackendRegistry;

  fn app_state(sql_enabled: bool) -> AppState {
    let reg = BackendRegistry {
      backends: HashMap::new(),
      invalid: HashMap::new(),
      order: vec![],
      default_name: "t".into(),
    };
    AppState::new(
      reg,
      None,
      None,
      Arc::new("test".into()),
      true,
      true,
      sql_enabled,
    )
  }

  fn local_config(root: &std::path::Path, follow_symlinks: bool) -> crate::config::Config {
    crate::config::Config {
      server: Default::default(),
      storages: vec![StorageConfig {
        name: "t".into(),
        r#type: StorageType::Local,
        active: true,
        writeable: false,
        s3: None,
        local: Some(LocalConfig {
          root_path: root.to_path_buf(),
          follow_symlinks,
          hide_dot_entries: true,
        }),
      }],
      auth: Default::default(),
      thumbnails: Default::default(),
      transcoding: Default::default(),
      sql: SqlConfig::default(),
      lance: Default::default(),
    }
  }

  fn sql_state_local(root: &std::path::Path, follow_symlinks: bool) -> Arc<SqlState> {
    Arc::new(SqlState::from_config(&local_config(root, follow_symlinks)))
  }

  fn tmp_root() -> PathBuf {
    let dir = std::env::temp_dir().join("omni-convert-test");
    std::fs::create_dir_all(&dir).unwrap();
    dir
  }

  fn req(key: &str, overwrite: bool) -> Json<ConvertRequest> {
    Json(ConvertRequest {
      key: key.into(),
      storage: Some("t".into()),
      overwrite,
      full_scan: false,
    })
  }

  // --- Unit tests (no DuckDB execution) ------------------------------------

  #[test]
  fn build_copy_sql_contains_row_group_size_bytes() {
    let sql = build_copy_sql(Reader::Json, "/data/in.jsonl", "/data/out.parquet");
    assert!(
      sql.contains("ROW_GROUP_SIZE_BYTES '64MB'"),
      "COPY must cap row-group size to limit non-spillable write buffer: {sql}"
    );
    assert!(
      sql.contains("/data/in.jsonl"),
      "in_uri must appear in SQL: {sql}"
    );
    assert!(
      sql.contains("/data/out.parquet"),
      "out_uri must appear in SQL: {sql}"
    );
  }

  #[test]
  fn build_copy_sql_escapes_single_quotes_in_uris() {
    let sql = build_copy_sql(Reader::Csv, "/data/it's.csv", "/data/out's.parquet");
    assert!(
      sql.contains("/data/it''s.csv"),
      "single quotes in in_uri must be escaped: {sql}"
    );
    assert!(
      sql.contains("/data/out''s.parquet"),
      "single quotes in out_uri must be escaped: {sql}"
    );
  }

  #[test]
  fn build_uris_local() {
    let root = PathBuf::from("/data/storage");
    let target = SqlTarget::Local { root_path: root };
    let (in_uri, out_uri) = build_uris(&target, "sub/file.jsonl", "sub/file.parquet").unwrap();
    assert_eq!(in_uri, "/data/storage/sub/file.jsonl");
    assert_eq!(out_uri, "/data/storage/sub/file.parquet");
  }

  #[test]
  fn build_uris_local_rejects_traversal() {
    let root = PathBuf::from("/data/storage");
    let target = SqlTarget::Local { root_path: root };
    assert!(build_uris(&target, "../escape.jsonl", "../escape.parquet").is_err());
  }

  #[test]
  fn build_uris_s3_fixed_bucket() {
    let s3 = S3Config {
      endpoint: None,
      bucket: Some("my-bucket".into()),
      access_key: Some("k".into()),
      secret_key: Some("s".into()),
      credentials: None,
      region: None,
      force_path_style: true,
    };
    let target = SqlTarget::S3(s3);
    let (in_uri, out_uri) =
      build_uris(&target, "path/to/data.jsonl", "path/to/data.parquet").unwrap();
    assert_eq!(in_uri, "s3://my-bucket/path/to/data.jsonl");
    assert_eq!(out_uri, "s3://my-bucket/path/to/data.parquet");
  }

  #[test]
  fn build_uris_s3_multi_bucket() {
    let s3 = S3Config {
      endpoint: None,
      bucket: None, // multi-bucket
      access_key: Some("k".into()),
      secret_key: Some("s".into()),
      credentials: None,
      region: None,
      force_path_style: true,
    };
    let target = SqlTarget::S3(s3);
    let (in_uri, out_uri) =
      build_uris(&target, "bucket-a/file.jsonl", "bucket-a/file.parquet").unwrap();
    assert_eq!(in_uri, "s3://bucket-a/file.jsonl");
    assert_eq!(out_uri, "s3://bucket-a/file.parquet");
  }

  #[test]
  fn output_key_replaces_suffix_jsonl() {
    let key = "dir/data.jsonl";
    let dot = key.rfind('.').unwrap();
    assert_eq!(format!("{}.parquet", &key[..dot]), "dir/data.parquet");
  }

  #[test]
  fn output_key_replaces_suffix_ndjson() {
    let key = "dir/stream.ndjson";
    let dot = key.rfind('.').unwrap();
    assert_eq!(format!("{}.parquet", &key[..dot]), "dir/stream.parquet");
  }

  // --- Integration tests (requires DuckDB execution) -----------------------

  #[tokio::test]
  async fn rejects_when_sql_disabled() {
    let res = convert_handler(
      State(app_state(false)),
      Extension(sql_state_local(&tmp_root(), true)),
      req("a.jsonl", false),
    )
    .await;
    assert!(matches!(res, Err(AppError::Forbidden(_))), "{res:?}");
  }

  #[tokio::test]
  async fn full_scan_is_opt_in_and_json_only() {
    let input: ConvertRequest = serde_json::from_str(r#"{"key":"a.jsonl"}"#).unwrap();
    assert!(!input.full_scan);
    assert!(!build_copy_sql(Reader::Json, "a.jsonl", "a.parquet").contains("sample_size"));
    for key in ["a.csv", "a.tsv"] {
      let mut request = req(key, false);
      request.0.full_scan = true;
      let res = convert_handler(
        State(app_state(true)),
        Extension(sql_state_local(&tmp_root(), true)),
        request,
      )
      .await;
      assert!(matches!(res, Err(AppError::Unsupported(_))));
    }
  }

  #[tokio::test]
  async fn rejects_unsupported_suffix() {
    for bad in ["data.xml", "archive.tar.gz", "image.png"] {
      let res = convert_handler(
        State(app_state(true)),
        Extension(sql_state_local(&tmp_root(), true)),
        req(bad, false),
      )
      .await;
      assert!(
        matches!(res, Err(AppError::Unsupported(_))),
        "expected Unsupported for {bad}: {res:?}"
      );
    }
  }

  #[tokio::test]
  async fn rejects_follow_symlinks_false() {
    let res = convert_handler(
      State(app_state(true)),
      Extension(sql_state_local(&tmp_root(), false)),
      req("a.jsonl", false),
    )
    .await;
    assert!(matches!(res, Err(AppError::Unsupported(_))), "{res:?}");
  }

  #[tokio::test]
  async fn rejects_conflict_when_output_exists() {
    use axum::response::IntoResponse;

    let root = tmp_root();
    let private = root.join(".private");
    tokio::fs::create_dir_all(&private).await.unwrap();
    tokio::fs::write(private.join("data.csv"), b"id\n1\n")
      .await
      .unwrap();
    let output = private.join("data.parquet");
    tokio::fs::write(&output, b"original output").await.unwrap();
    let cfg = local_config(&root, true);
    let registry = crate::storage::factory::create_registry(&cfg)
      .await
      .unwrap();
    let state = AppState::new(
      registry,
      None,
      None,
      Arc::new("test".into()),
      true,
      true,
      true,
    );
    let err = convert_handler(
      State(state),
      Extension(Arc::new(SqlState::from_config(&cfg))),
      req(".private/data.csv", false),
    )
    .await
    .unwrap_err();
    assert_eq!(err.into_response().status(), StatusCode::CONFLICT);
    assert_eq!(tokio::fs::read(output).await.unwrap(), b"original output");
  }

  #[tokio::test]
  async fn status_returns_404_for_unknown_job() {
    let res = convert_status_handler(
      State(app_state(true)),
      Extension(sql_state_local(&tmp_root(), true)),
      Path("999".to_string()),
    )
    .await;
    assert!(matches!(res, Err(AppError::NotFound(_))), "{res:?}");
  }
}
