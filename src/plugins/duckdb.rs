//! Version 1 uses a fresh connection and a single statement per process.
//! The server constructs sandbox setup and COPY commands; never accept them
//! directly from the HTTP request or log the setup (it can contain secrets).
use super::{
  Kind,
  process::{PluginRequest, Slot},
};
use crate::{error::AppError, sql::ColumnInfo};
use serde::{Deserialize, Serialize};
use std::{
  sync::atomic::{AtomicU8, Ordering},
  time::Duration,
};

pub const RESULT_LIMIT: usize = 16 << 20;
pub type Rows = (Vec<ColumnInfo>, Vec<Vec<serde_json::Value>>, bool);

#[derive(Deserialize, Serialize)]
pub enum Operation {
  Query { sql: String, max_rows: usize },
  Convert { copy_sql: String },
}

#[derive(Deserialize, Serialize)]
pub struct Request {
  pub setup: String,
  pub operation: Operation,
}

impl PluginRequest for Request {
  const KIND: Kind = Kind::DuckDb;
  const RESPONSE_LIMIT: usize = RESULT_LIMIT;
}

#[derive(Deserialize, Serialize)]
pub enum Reply {
  Rows(Rows),
  Converted(u64),
  Failed(String),
  SetupFailed,
  HttpfsUnavailable,
  TooLarge,
}

/// Null until a request actually tries to load httpfs. No idle probes.
#[derive(Default)]
pub struct HttpfsStatus(AtomicU8);

impl HttpfsStatus {
  pub fn get(&self) -> Option<bool> {
    match self.0.load(Ordering::Relaxed) {
      1 => Some(true),
      2 => Some(false),
      _ => None,
    }
  }
}

impl Slot {
  pub(crate) async fn execute_duckdb(
    self,
    status: &HttpfsStatus,
    request: Request,
    timeout_secs: u64,
    s3: bool,
  ) -> Result<Reply, AppError> {
    let output = self
      .run(&request, Duration::from_secs(timeout_secs))
      .await?;
    let reply: Reply = tokio::task::spawn_blocking(move || serde_json::from_slice(&output))
      .await
      .map_err(|_| AppError::Backend("DuckDB response decoder failed".into()))?
      .map_err(|_| AppError::Backend("invalid DuckDB plugin response".into()))?;
    if s3 && !matches!(reply, Reply::SetupFailed) {
      status.0.store(
        if matches!(reply, Reply::HttpfsUnavailable) {
          2
        } else {
          1
        },
        Ordering::Relaxed,
      );
    }
    match reply {
      Reply::SetupFailed => Err(AppError::Backend("SQL session setup failed".into())),
      Reply::HttpfsUnavailable => Err(AppError::Unsupported(
        "DuckDB httpfs unavailable. Install the httpfs extension for S3 access.".into(),
      )),
      Reply::TooLarge => Err(AppError::Unsupported(
        "SQL result exceeds 16 MiB or one million cells. Select fewer columns or rows.".into(),
      )),
      other => Ok(other),
    }
  }
}
