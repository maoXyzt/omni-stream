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
  pub image_field: Option<i32>,
  pub thumbnail: bool,
  pub schema_only: bool,
  pub history: bool,
  pub storage: Option<String>,
  // JSON array of top-level Lance field IDs, passed through unchanged.
  pub columns: Option<String>,
  // Structured predicates for a filtered schema, or a page of snapshot offsets.
  pub filter: Option<String>,
  pub similar: Option<String>,
  pub indices: Option<String>,
  pub offset: usize,
  pub limit: Option<usize>,
  pub version: Option<u64>,
}

#[derive(Serialize, Deserialize)]
pub struct Request(pub StorageConfig, pub String, pub PageQuery);

impl PluginRequest for Request {
  const KIND: Kind = Kind::Lance;
  // Big-endian HTTP status followed by bounded JSON or validated image bytes.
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
  let image = query.image_field.is_some();
  // Reserve capacity for foreground page reads even during thumbnail bursts.
  static IMAGE_QUEUE: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(24);
  static IMAGE_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
  let _permit = if image {
    let admission = IMAGE_QUEUE
      .try_acquire()
      .map_err(|_| AppError::Busy("Lance image queue is full".into()))?;
    Some((
      admission,
      tokio::time::timeout(Duration::from_secs(8), IMAGE_SLOTS.acquire())
        .await
        .map_err(|_| AppError::Busy("Lance images are busy".into()))?
        .map_err(|_| AppError::Busy("Lance images unavailable".into()))?,
    ))
  } else {
    None
  };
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
  let mime = if image && status.is_success() {
    match image::guess_format(&output[2..]).map_err(|_| invalid())? {
      image::ImageFormat::Jpeg => "image/jpeg",
      image::ImageFormat::Png => "image/png",
      image::ImageFormat::WebP => "image/webp",
      _ => return Err(invalid()),
    }
  } else {
    "application/json"
  };
  Ok(
    (
      status,
      [
        (header::CONTENT_TYPE, mime),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
        (header::CACHE_CONTROL, "private, no-store"),
        (
          header::CONTENT_SECURITY_POLICY,
          "default-src 'none'; sandbox",
        ),
      ],
      output.split_off(2),
    )
      .into_response(),
  )
}
