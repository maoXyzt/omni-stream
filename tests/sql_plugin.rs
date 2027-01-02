#![cfg(feature = "duckdb")]

use axum::{
  Extension, Json,
  extract::{Path, State},
  http::StatusCode,
};
use omni_stream::{
  config::{LocalConfig, SqlConfig, StorageConfig, StorageType},
  handlers::AppState,
  plugins::{Kind, Worker},
  sql::{
    QueryRequest, SqlState,
    convert::{ConvertRequest, convert_handler, convert_status_handler},
    query_handler,
  },
};
use std::{sync::Arc, time::Duration};

fn worker() -> Worker {
  Worker::new(
    Kind::DuckDb,
    env!("CARGO_BIN_EXE_omni-stream-plugin-duckdb").into(),
  )
}
fn local_config(root: &std::path::Path, follow_symlinks: bool) -> omni_stream::config::Config {
  omni_stream::config::Config {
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
  Arc::new(SqlState::from_config(&local_config(root, follow_symlinks)).with_worker(worker()))
}

fn req(key: &str, overwrite: bool) -> Json<ConvertRequest> {
  Json(ConvertRequest {
    key: key.into(),
    storage: None,
    overwrite,
    full_scan: false,
  })
}
/// Helper: poll `convert_status_handler` until the job reaches a terminal
/// state, then return the response. Bounded by a 15s timeout so a regression
/// that leaves a job stuck in `"running"` doesn't hang CI indefinitely.
async fn poll_until_done(
  app: AppState,
  sql_st: Arc<SqlState>,
  job_id: &str,
) -> omni_stream::sql::jobs::JobStatusResponse {
  tokio::time::timeout(Duration::from_secs(15), async {
    loop {
      let res = convert_status_handler(
        State(app.clone()),
        Extension(Arc::clone(&sql_st)),
        Path(job_id.to_string()),
      )
      .await
      .expect("status handler should not error while job exists");
      if res.0.state != "running" {
        return res.0;
      }
      tokio::time::sleep(Duration::from_millis(50)).await;
    }
  })
  .await
  .expect("convert job did not reach a terminal state within 15s")
}

#[tokio::test]
async fn end_to_end_local_convert() {
  let dir = tempfile::tempdir().unwrap();
  let root = dir.path().to_owned();
  let jsonl_path = root.join("test_e2e.jsonl");
  let parquet_path = root.join("test_e2e.parquet");
  // Write a small JSONL file.
  std::fs::write(
    &jsonl_path,
    b"{\"id\":1,\"name\":\"alice\"}\n{\"id\":2,\"name\":\"bob\"}\n",
  )
  .unwrap();
  // Remove any leftover parquet from previous run.
  let _ = std::fs::remove_file(&parquet_path);

  let sql_st = sql_state_local(&root, true);
  let cfg = local_config(&root, true);
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let state = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);

  // POST → 202 + job_id
  let (status, Json(accepted)) = convert_handler(
    State(state.clone()),
    Extension(Arc::clone(&sql_st)),
    req("test_e2e.jsonl", false),
  )
  .await
  .expect("convert should accept");
  assert_eq!(status, StatusCode::ACCEPTED);

  // Poll until terminal state.
  let result = poll_until_done(state.clone(), Arc::clone(&sql_st), &accepted.job_id).await;
  assert_eq!(result.state, "done", "job failed: {result:?}");
  assert_eq!(result.rows_written, Some(2));
  assert_eq!(result.output_key.as_deref(), Some("test_e2e.parquet"));
  assert!(
    parquet_path.exists(),
    "parquet file should have been written"
  );

  let path = parquet_path.to_string_lossy().replace('\'', "''");
  let Json(result) = query_handler(
    State(state),
    Extension(sql_st),
    Json(QueryRequest {
      sql: format!("SELECT id, name FROM '{path}' ORDER BY id"),
      storage: None,
    }),
  )
  .await
  .expect("read back converted Parquet through the SQL sandbox");
  assert_eq!(
    serde_json::json!(result.rows),
    serde_json::json!([[1, "alice"], [2, "bob"]])
  );
}

#[tokio::test]
async fn conversion_publishes_to_the_exact_sql_storage_name() {
  let dir = tempfile::tempdir().unwrap();
  let root = dir.path();
  // Keep the other root inside the SQL sandbox so a wrong choice could
  // silently overwrite its file instead of being rejected by DuckDB.
  let archive = root.join("archive");
  tokio::fs::create_dir(&archive).await.unwrap();
  let other = archive.join("events.parquet");
  tokio::fs::write(&other, b"unrelated").await.unwrap();
  tokio::fs::write(root.join("events.csv"), b"id,name\n1,Alice\n")
    .await
    .unwrap();

  let mut cfg = local_config(&archive, true);
  cfg.storages[0].name = "data".into();
  let mut selected = local_config(root, true).storages.remove(0);
  selected.name = "data ".into();
  selected.active = false;
  cfg.storages.push(selected);
  let registry = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let app = AppState::new(
    registry,
    None,
    None,
    Arc::new("test".into()),
    true,
    true,
    true,
  );
  let sql = Arc::new(SqlState::from_config(&cfg).with_worker(worker()));
  let mut request = req("events.csv", true);
  request.0.storage = Some("data ".into());
  let (_, Json(job)) = convert_handler(State(app.clone()), Extension(sql.clone()), request)
    .await
    .unwrap();
  let result = poll_until_done(app, sql, &job.job_id).await;
  assert_eq!(result.state, "done", "{result:?}");
  assert_eq!(result.rows_written, Some(1));
  assert!(root.join("events.parquet").is_file());
  assert_eq!(tokio::fs::read(other).await.unwrap(), b"unrelated");
}

#[tokio::test]
async fn end_to_end_local_convert_tsv() {
  let dir = tempfile::tempdir().unwrap();
  let root = dir.path().to_owned();
  let tsv_path = root.join("test_e2e.tsv");
  let parquet_path = root.join("test_e2e.parquet");
  std::fs::write(&tsv_path, b"id\tname\n1\talice\n2\tbob\n").unwrap();
  let _ = std::fs::remove_file(&parquet_path);

  let cfg = local_config(&root, true);
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let state = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
  let sql_st = sql_state_local(&root, true);

  let (status, Json(accepted)) = convert_handler(
    State(state.clone()),
    Extension(Arc::clone(&sql_st)),
    req("test_e2e.tsv", false),
  )
  .await
  .expect("TSV convert should accept");
  assert_eq!(status, StatusCode::ACCEPTED);

  let result = poll_until_done(state, sql_st, &accepted.job_id).await;
  assert_eq!(result.state, "done", "job failed: {result:?}");
  assert_eq!(result.rows_written, Some(2));
  assert!(
    parquet_path.exists(),
    "parquet file should have been written"
  );
}

async fn local_query_rows(sql: &str) -> serde_json::Value {
  let dir = tempfile::tempdir().unwrap();
  let mut cfg = local_config(dir.path(), true);
  cfg.sql.threads = 2;
  cfg.sql.memory_limit = "256MiB".into();
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let app = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
  let res = query_handler(
    State(app),
    Extension(Arc::new(SqlState::from_config(&cfg).with_worker(worker()))),
    Json(QueryRequest {
      sql: sql.into(),
      storage: None,
    }),
  )
  .await
  .expect("local query should succeed");
  serde_json::json!(res.0.rows)
}

#[tokio::test]
async fn local_worker_locks_resource_limits_and_disables_external_access() {
  let rows = local_query_rows(
    "SELECT current_setting('threads'), current_setting('memory_limit'),
            current_setting('lock_configuration'), current_setting('enable_external_access')",
  )
  .await;
  assert_eq!(rows, serde_json::json!([[2, "256.0 MiB", true, false]]));
}

#[tokio::test]
async fn supports_legacy_and_modern_lambdas_alongside_json_arrows() {
  let rows = local_query_rows(
    r#"SELECT list_transform([2], x -> x + 1)[1],
              list_transform([3], lambda x: x + 1)[1],
              ('{"key":"value"}'::JSON ->> 'key')"#,
  )
  .await;
  assert_eq!(rows, serde_json::json!([[3, 4, "value"]]));
}

#[tokio::test]
async fn executes_select_end_to_end() {
  let dir = tempfile::tempdir().unwrap();
  let cfg = local_config(dir.path(), true);
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let app = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
  let res = query_handler(
    State(app),
    Extension(sql_state_local(dir.path(), true)),
    Json(QueryRequest {
      sql:
        "SELECT 1 AS a, 'x' AS b, 9.0 / 37.0 AS fraction, NULL::INTEGER AS missing, '雪' AS label"
          .into(),
      storage: None,
    }),
  )
  .await
  .expect("query should succeed");
  let body = res.0;
  assert_eq!(body.row_count, 1);
  assert_eq!(body.columns.len(), 5);
  assert_eq!(body.columns[0].name, "a");
  assert!(!body.truncated);
  assert_eq!(body.rows[0][0], serde_json::json!(1));
  assert_eq!(body.rows[0][1], serde_json::json!("x"));
  assert_eq!(body.rows[0][3], serde_json::Value::Null);
  assert_eq!(body.rows[0][4], serde_json::json!("雪"));
  // JSON parsing in the host must preserve the worker's exact Float64 bits.
  assert_eq!(
    body.rows[0][2].as_f64().unwrap().to_bits(),
    (9.0_f64 / 37.0).to_bits()
  );
}

#[tokio::test]
async fn select_query_runs_without_auth_token() {
  // Read-only queries require only read permission (the route middleware
  // handles that); no bearer token is needed for SELECT.
  let dir = tempfile::tempdir().unwrap();
  let cfg = local_config(dir.path(), true);
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let app = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
  let res = query_handler(
    State(app),
    Extension(sql_state_local(dir.path(), true)),
    Json(QueryRequest {
      sql: "SELECT 1 AS a".into(),
      storage: None,
    }),
  )
  .await
  .expect("read-only query should succeed");
  assert_eq!(res.0.row_count, 1);
}

#[cfg(unix)]
#[tokio::test]
async fn failed_workers_leave_no_partial_output_and_allow_retry() {
  use std::os::unix::fs::PermissionsExt;
  let logs = tempfile::NamedTempFile::new().unwrap();
  let subscriber = tracing_subscriber::fmt()
    .without_time()
    .with_ansi(false)
    .with_writer(logs.reopen().unwrap())
    .finish();
  let _guard = tracing::subscriber::set_default(subscriber);
  for (command, overwrite) in [("exec sleep 30", false), ("exit 1", true)] {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let output = root.join("data.parquet");
    std::fs::write(root.join("data.csv"), "id,name\n1,alice\n").unwrap();
    if overwrite {
      std::fs::write(&output, b"original").unwrap();
    }
    let script = root.join("worker");
    std::fs::write(
      &script,
      format!(
        r#"#!/bin/sh
set -e
echo 'omni-stream duckdb v1'
IFS= read -r request || :
echo private-stderr >&2
echo "$request" >&2
cd "${{0%/*}}"
for d in .omni-convert-*; do
  echo partial > "$d/output.parquet"
done
: > started
{command}
"#
      ),
    )
    .unwrap();
    std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o700)).unwrap();
    let mut cfg = local_config(root, true);
    cfg.sql.convert_timeout_secs = 5;
    let reg = omni_stream::storage::factory::create_registry(&cfg)
      .await
      .unwrap();
    let state = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
    let sql = Arc::new(SqlState::from_config(&cfg).with_worker(Worker::new(Kind::DuckDb, script)));
    let (_, Json(job)) = convert_handler(
      State(state.clone()),
      Extension(sql.clone()),
      req("data.csv", overwrite),
    )
    .await
    .unwrap();
    let failed = poll_until_done(state.clone(), sql, &job.job_id).await;
    assert_eq!(failed.state, "failed");
    assert!(root.join("started").exists(), "{failed:?}");
    assert!(!std::fs::read_dir(root).unwrap().any(|entry| {
      entry
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".omni-convert-")
    }));
    if overwrite {
      assert_eq!(std::fs::read(output).unwrap(), b"original");
    } else {
      assert!(failed.summary.unwrap().contains("timed out"));
      assert!(!output.exists());
      let sql = sql_state_local(root, true);
      let (_, Json(job)) = convert_handler(
        State(state.clone()),
        Extension(sql.clone()),
        req("data.csv", false),
      )
      .await
      .unwrap();
      assert_eq!(poll_until_done(state, sql, &job.job_id).await.state, "done");
      assert!(output.exists());
    }
  }
  let log = std::fs::read_to_string(logs.path()).unwrap();
  assert!(
    log.contains("duckdb") && log.contains("stage=") && log.contains("status="),
    "{log}"
  );
  assert!(!log.contains("private-stderr") && !log.contains("read_csv_auto"));
}

#[tokio::test]
async fn retry_json_schema_mismatch_preserves_late_fields_and_rejects_bad_data() {
  let dir = tempfile::tempdir().unwrap();
  let root = dir.path();
  let cfg = local_config(root, true);
  let reg = omni_stream::storage::factory::create_registry(&cfg)
    .await
    .unwrap();
  let app = AppState::new(reg, None, None, Arc::new("test".into()), true, true, true);
  let sql = sql_state_local(root, true);
  let source = root.join("mixed.ndjson");
  let output = root.join("mixed.parquet");
  let mut input = "{\"id\":1,\"meta\":7}\n".repeat(25000);
  input.push_str("{\"id\":2,\"meta\":{\"score\":42},\"late\":true}\n");
  std::fs::write(&source, input).unwrap();

  let convert = async |full_scan, overwrite| {
    let mut request = req("mixed.ndjson", overwrite);
    request.0.full_scan = full_scan;
    let (_, Json(job)) = convert_handler(State(app.clone()), Extension(sql.clone()), request)
      .await
      .unwrap();
    poll_until_done(app.clone(), sql.clone(), &job.job_id).await
  };
  let failed = convert(false, false).await;
  assert!(failed.retry_full_scan, "{failed:?}");
  assert!(!output.exists());

  let done = convert(true, false).await;
  assert_eq!(done.rows_written, Some(25001), "{done:?}");
  assert!(!done.retry_full_scan);
  let path = output.to_string_lossy().replace('\'', "''");
  let Json(result) = query_handler(
    State(app.clone()),
    Extension(sql.clone()),
    Json(QueryRequest {
      sql: format!("SELECT id, CAST(meta AS VARCHAR), late FROM '{path}' ORDER BY id DESC LIMIT 2"),
      storage: None,
    }),
  )
  .await
  .unwrap();
  assert_eq!(
    serde_json::json!(result.rows),
    serde_json::json!([[2, "{\"score\":42}", true], [1, "7", null]])
  );

  let original = std::fs::read(&output).unwrap();
  std::fs::write(source, "{\"id\":1}\nnot-json\n").unwrap();
  for full_scan in [false, true] {
    let malformed = convert(full_scan, true).await;
    assert_eq!(malformed.state, "failed");
    assert!(!malformed.retry_full_scan);
    assert!(
      malformed.summary.as_deref().unwrap().contains("parsed"),
      "{malformed:?}"
    );
    assert_eq!(std::fs::read(&output).unwrap(), original);
  }
}
