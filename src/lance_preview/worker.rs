//! One request per process keeps the allocator budget isolated from the HTTP server.
use super::{DISPLAY_BYTES, budget, page_response};
use axum::response::IntoResponse;
use omni_stream::{
  plugins::{self, Kind, lance::Request},
  storage::factory::build_one,
};

pub fn run() -> anyhow::Result<()> {
  let Request(storage, key, query) = plugins::receive(Kind::Lance)?;
  let runtime = tokio::runtime::Runtime::new()?;
  let (status, body) = runtime.block_on(async {
    let backend = build_one(&storage).await?;
    if query.history || query.filter.is_some() || query.similar.is_some() {
      budget::enable_scan();
    } else if !query.schema_only {
      budget::enable();
    }
    let response = page_response(backend, &key, query)
      .await
      .unwrap_or_else(IntoResponse::into_response);
    let status = response.status();
    let body = axum::body::to_bytes(response.into_body(), DISPLAY_BYTES).await?;
    Ok::<_, anyhow::Error>((status, body))
  })?;
  plugins::send(&status.as_u16().to_be_bytes())?;
  plugins::send(&body)
}
