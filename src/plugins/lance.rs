use super::{Kind, process::PluginRequest};
use crate::{config::StorageConfig, error::AppError, handlers::AppState};
use axum::{
  extract::{Path, Query, State},
  http::{StatusCode, header},
  response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};
use std::time::Duration;

pub const DISPLAY_BYTES: usize = 4 << 20;

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
pub struct PageQuery {
  pub physical: bool,
  pub schema_only: bool,
  pub storage: Option<String>,
  // JSON array of top-level Lance field IDs, passed through unchanged.
  pub columns: Option<String>,
  pub offset: usize,
  pub limit: Option<usize>,
  pub version: Option<u64>,
}

#[derive(Serialize, Deserialize)]
pub struct Request(pub StorageConfig, pub String, pub PageQuery);

impl PluginRequest for Request {
  const KIND: Kind = Kind::Lance;
  // Big-endian HTTP status followed by the JSON response.
  const RESPONSE_LIMIT: usize = DISPLAY_BYTES + 2;
}

#[tracing::instrument(skip_all, fields(dataset = %key, offset = query.offset))]
pub async fn handler(
  State(state): State<AppState>,
  Path(key): Path<String>,
  Query(query): Query<PageQuery>,
) -> Result<Response, AppError> {
  let entry = state.resolve_entry(query.storage.as_deref())?;
  let worker = state
    .lance
    .as_ref()
    .ok_or_else(|| AppError::Unsupported("Lance plugin disabled".into()))?;
  let mut output = worker
    .reserve()?
    .run(
      &Request(entry.config.clone(), key, query),
      Duration::from_secs(25),
    )
    .await?;
  let invalid = || AppError::Backend("invalid Lance preview worker response".into());
  let status = output.get(..2).ok_or_else(invalid)?;
  let status =
    StatusCode::from_u16(u16::from_be_bytes([status[0], status[1]])).map_err(|_| invalid())?;
  Ok(
    (
      status,
      [(header::CONTENT_TYPE, "application/json")],
      output.split_off(2),
    )
      .into_response(),
  )
}
