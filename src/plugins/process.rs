use super::Kind;
use crate::error::AppError;
use serde::{Serialize, de::DeserializeOwned};
use std::{
  io::{Read, Write},
  path::{Path, PathBuf},
  process::Stdio,
  sync::Arc,
  time::{Duration, Instant},
};
use tokio::{
  io::{AsyncReadExt, AsyncWriteExt},
  process::Command,
  sync::{OwnedSemaphorePermit, Semaphore},
};

const REQUEST_LIMIT: usize = 4 << 20;
// Large binaries may spend several seconds in OS verification on first launch.
// The overall request deadline still covers startup and execution together.
const HANDSHAKE_TIMEOUT: Duration = Duration::from_secs(25);

/// Cap serialized messages while writing, including JSON escape expansion.
pub fn encode(value: &impl Serialize, limit: usize) -> serde_json::Result<Vec<u8>> {
  struct Limited(Vec<u8>, usize);
  impl Write for Limited {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
      if bytes.len() > self.1 - self.0.len() {
        return Err(std::io::Error::other("plugin message too large"));
      }
      self.0.extend_from_slice(bytes);
      Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
      Ok(())
    }
  }
  let mut writer = Limited(Vec::new(), limit);
  serde_json::to_writer(&mut writer, value)?;
  Ok(writer.0)
}

#[derive(Clone)]
pub struct Worker {
  kind: Kind,
  path: PathBuf,
  slots: Arc<Semaphore>,
}

impl Worker {
  pub fn new(kind: Kind, path: PathBuf) -> Self {
    let limit = match kind {
      Kind::DuckDb => 2,
      Kind::Lance => 4,
    };
    Self {
      kind,
      path,
      slots: Arc::new(Semaphore::new(limit)),
    }
  }

  pub fn path(&self) -> &Path {
    &self.path
  }

  // Reserve before accepting a background job so overload never builds an
  // unbounded queue of detached tasks or buffered requests.
  pub(crate) fn reserve(&self) -> Result<Slot, AppError> {
    let permit = self
      .slots
      .clone()
      .try_acquire_owned()
      .map_err(|_| AppError::Busy(format!("{} workers are busy", self.kind.name())))?;
    Ok(Slot {
      worker: self.clone(),
      _permit: permit,
    })
  }
}

pub(crate) struct Slot {
  worker: Worker,
  _permit: OwnedSemaphorePermit,
}

/// Each official operation declares its wire format and output budget.
/// The selected executable must implement the matching protocol.
pub(crate) trait PluginRequest: Serialize {
  const KIND: Kind;
  const RESPONSE_LIMIT: usize;
}

impl Slot {
  pub(crate) async fn run<R: PluginRequest>(
    &self,
    request: &R,
    timeout: Duration,
  ) -> Result<bytes::Bytes, AppError> {
    if self.worker.kind != R::KIND {
      return Err(AppError::Backend("wrong plugin for request".into()));
    }
    self.run_bounded(request, R::RESPONSE_LIMIT, timeout).await
  }

  async fn run_bounded(
    &self,
    request: &impl Serialize,
    limit: usize,
    timeout: Duration,
  ) -> Result<bytes::Bytes, AppError> {
    let input = encode(request, REQUEST_LIMIT)
      .map_err(|_| AppError::Unsupported("cannot encode plugin request within 4 MiB".into()))?;
    let start = Instant::now();
    let worker = &self.worker;
    let name = worker.kind.package();
    let mut child = Command::new(&worker.path)
      .arg("--stdio-v1")
      .env("TOKIO_WORKER_THREADS", "2")
      .env("LANCE_CPU_THREADS", "2")
      .env("LANCE_IO_THREADS", "2")
      .env_remove("OMNI_AUTH_TOKEN")
      .stdin(Stdio::piped())
      .stdout(Stdio::piped())
      // Worker diagnostics may contain SQL, credentials or storage configuration.
      .stderr(Stdio::null())
      .kill_on_drop(true)
      .spawn()
      .map_err(|e| {
        tracing::warn!(
          plugin = name,
          stage = "spawn",
          elapsed_ms = start.elapsed().as_millis() as u64,
          kind = ?e.kind(),
          "plugin startup failed",
        );
        AppError::StorageInvalid(format!("cannot start {name}: {e}"))
      })?;
    let mut stage = "handshake";
    let exchange = self.exchange(&mut child, input, limit, &mut stage);
    let outcome = tokio::time::timeout(timeout, exchange).await;
    let timed_out = outcome.is_err();
    let result = outcome.unwrap_or_else(|_| {
      Err(match worker.kind {
        Kind::DuckDb => AppError::QueryTimeout(timeout.as_secs()),
        Kind::Lance => AppError::Backend("Lance preview timed out".into()),
      })
    });
    if result.is_err() {
      // Reap before returning so the caller can safely remove staged files.
      let status = match child.try_wait() {
        Ok(Some(status)) => Some(status),
        _ => {
          let _ = child.start_kill();
          child.wait().await.ok()
        }
      };
      tracing::warn!(
        plugin = name,
        stage,
        timed_out,
        elapsed_ms = start.elapsed().as_millis() as u64,
        ?status,
        "plugin request failed"
      );
    }
    result
  }

  async fn exchange(
    &self,
    child: &mut tokio::process::Child,
    input: Vec<u8>,
    limit: usize,
    stage: &mut &'static str,
  ) -> Result<bytes::Bytes, AppError> {
    let worker = &self.worker;
    let name = worker.kind.package();
    let invalid = || {
      AppError::Backend(format!(
        "invalid {name} response; check plugin compatibility"
      ))
    };
    let mut stdout = child.stdout.take().ok_or_else(invalid)?;
    let mut stdin = child.stdin.take().ok_or_else(invalid)?;
    // Don't send a storage configuration or SQL setup to the wrong worker.
    let expected = worker.kind.greeting();
    let mut hello = vec![0; expected.len()];
    tokio::time::timeout(HANDSHAKE_TIMEOUT, stdout.read_exact(&mut hello))
      .await
      .map_err(|_| AppError::StorageInvalid(format!("{name} startup timed out")))?
      .map_err(|_| AppError::StorageInvalid(format!("{name} exited before handshake")))?;
    if hello != expected.as_bytes() {
      return Err(AppError::StorageInvalid(format!(
        "incompatible {name}; reinstall it and restart"
      )));
    }
    *stage = "request";
    stdin.write_all(&input).await?;
    drop(stdin);
    drop(input);
    *stage = "response";
    let mut output = Vec::new();
    stdout
      .take(limit as u64 + 1)
      .read_to_end(&mut output)
      .await?;
    if output.len() > limit {
      return Err(invalid());
    }
    *stage = "exit";
    let status = child.wait().await?;
    if worker.kind == Kind::Lance && status.code() == Some(75) {
      return Err(AppError::LancePageTooLarge(
        "Reading this preview exceeds the 4 MiB decode budget.",
      ));
    }
    if !status.success() {
      return Err(AppError::Backend(format!("{name} exited with {status}")));
    }
    Ok(output.into())
  }
}

// Called only at worker entry/exit, outside the async runtime.
pub fn receive<T: DeserializeOwned>(kind: Kind) -> anyhow::Result<T> {
  anyhow::ensure!(
    std::env::args().nth(1).as_deref() == Some("--stdio-v1"),
    "Internal worker. Start omni-stream instead."
  );
  send(kind.greeting().as_bytes())?;
  let mut input = Vec::new();
  std::io::stdin()
    .lock()
    .take(REQUEST_LIMIT as u64 + 1)
    .read_to_end(&mut input)?;
  anyhow::ensure!(input.len() <= REQUEST_LIMIT, "plugin request too large");
  serde_json::from_slice(&input).map_err(|_| anyhow::anyhow!("invalid plugin request"))
}

pub fn send(data: &[u8]) -> anyhow::Result<()> {
  let mut out = std::io::stdout().lock();
  out.write_all(data)?;
  out.flush()?;
  Ok(())
}

#[cfg(all(test, unix))]
mod tests {
  use super::*;
  use std::os::unix::fs::PermissionsExt;

  fn fixture(body: &str) -> (tempfile::TempDir, Worker) {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("worker");
    std::fs::write(&path, format!("#!/bin/sh\n{body}\n")).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
    (dir, Worker::new(Kind::DuckDb, path))
  }

  #[test]
  fn enforces_encoded_size_including_escapes() {
    assert!(encode(&"\n", 4).is_ok());
    assert!(encode(&"\n", 3).is_err());
  }

  #[tokio::test]
  async fn checks_version_before_sending_input() {
    let (_dir, worker) = fixture("echo 'omni-stream duckdb v2'; cat");
    let result = worker
      .reserve()
      .unwrap()
      .run_bounded(&"secret", 16, Duration::from_secs(10))
      .await;
    assert!(matches!(result, Err(AppError::StorageInvalid(_))));
  }

  #[tokio::test]
  async fn limits_output_and_detects_crashes() {
    for command in ["echo oversized", "exit 1"] {
      let (_dir, worker) = fixture(&format!(
        "echo 'omni-stream duckdb v1'; cat >/dev/null; {command}"
      ));
      let result = worker
        .reserve()
        .unwrap()
        .run_bounded(&(), 4, Duration::from_secs(10))
        .await;
      assert!(matches!(result, Err(AppError::Backend(_))));
    }
  }

  #[tokio::test]
  async fn timeout_releases_concurrency_slot() {
    let (_dir, worker) = fixture("exec sleep 30");
    let _first = worker.reserve().unwrap();
    let second = worker.reserve().unwrap();
    assert!(matches!(worker.clone().reserve(), Err(AppError::Busy(_))));
    let result = second.run_bounded(&(), 4, Duration::from_millis(100)).await;
    assert!(matches!(result, Err(AppError::QueryTimeout(_))));
    drop(second);
    assert!(worker.reserve().is_ok());
  }
}
