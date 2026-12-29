//! Official workers are executables, never shared libraries or HTTP services.
//! Discovery only inspects trusted install directories. A request starts one
//! disposable process. No HTTP request can install or select an executable.
mod cli;
pub mod duckdb;
pub mod lance;
mod process;
pub use cli::command;
pub(crate) use process::Slot;
pub use process::{Worker, encode, receive, send};

use crate::config::Config;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
  DuckDb,
  Lance,
}

impl Kind {
  const ALL: [Self; 2] = [Self::DuckDb, Self::Lance];

  fn name(self) -> &'static str {
    match self {
      Self::DuckDb => "duckdb",
      Self::Lance => "lance",
    }
  }

  fn package(self) -> String {
    format!("omni-stream-plugin-{}", self.name())
  }

  fn executable(self) -> String {
    format!("{}{}", self.package(), std::env::consts::EXE_SUFFIX)
  }

  fn greeting(self) -> String {
    format!("omni-stream {} v1\n", self.name())
  }

  fn missing_hint(self, wheels: bool, custom_dir: bool) -> String {
    let (feature, setting) = match self {
      Self::DuckDb => ("SQL", "sql.enabled"),
      Self::Lance => ("Lance preview", "lance.enabled"),
    };
    let name = self.name();
    let action = if custom_dir {
      format!(
        "Place {} in OMNI_PLUGIN_DIR or unset the override and restart.",
        self.executable()
      )
    } else if wheels {
      format!(
        "Run `omni-stream plugin install {name}` and restart, or use `uvx --from 'omni-stream[{name}]' omni-stream`."
      )
    } else {
      format!(
        "No {} wheel for this target. Use Linux x86_64 (glibc 2.28+) or macOS arm64.",
        self.package()
      )
    };
    format!(
      "{feature} disabled: {} not found. {action} To disable this request, set {setting} to false.",
      self.package()
    )
  }
}

fn prefix() -> Option<PathBuf> {
  directories::ProjectDirs::from("", "", "omni-stream")
    .map(|dirs| dirs.data_local_dir().join("plugins"))
}

async fn executable(path: &Path) -> bool {
  let Ok(meta) = tokio::fs::metadata(path).await else {
    return false;
  };
  #[cfg(unix)]
  {
    use std::os::unix::fs::PermissionsExt;
    if meta.permissions().mode() & 0o111 == 0 {
      return false;
    }
  }
  meta.is_file()
}

async fn find(kind: Kind, sibling: &Path, installed: Option<&Path>) -> Option<Worker> {
  for dir in [Some(sibling), installed].into_iter().flatten() {
    let path = dir.join(kind.executable());
    if executable(&path).await {
      return Some(Worker::new(kind, path));
    }
  }
  None
}

#[derive(Default)]
pub struct Plugins {
  pub duckdb: Option<Worker>,
  pub lance: Option<Worker>,
}

impl Plugins {
  pub async fn discover() -> anyhow::Result<Self> {
    let mut dir = std::env::current_exe()?;
    dir.pop();
    let user = prefix().map(|p| p.join(if cfg!(windows) { "Scripts" } else { "bin" }));
    let (sibling, installed) = match std::env::var_os("OMNI_PLUGIN_DIR") {
      Some(path) => {
        let path = PathBuf::from(path);
        anyhow::ensure!(
          path.is_absolute(),
          "OMNI_PLUGIN_DIR must be an absolute directory"
        );
        (path, None)
      }
      None => (dir, user),
    };
    Ok(Self {
      duckdb: find(Kind::DuckDb, &sibling, installed.as_deref()).await,
      lance: find(Kind::Lance, &sibling, installed.as_deref()).await,
    })
  }

  pub fn enabled(mut self, cfg: &Config) -> Self {
    let wheels = cfg!(any(
      all(
        target_os = "linux",
        target_arch = "x86_64",
        target_env = "gnu"
      ),
      all(target_os = "macos", target_arch = "aarch64")
    ));
    for (kind, enabled, worker) in [
      (Kind::DuckDb, cfg.sql.enabled, &mut self.duckdb),
      (Kind::Lance, cfg.lance.enabled, &mut self.lance),
    ] {
      match enabled {
        Some(false) => *worker = None,
        Some(true) if worker.is_none() => tracing::warn!(
          "{}",
          kind.missing_hint(wheels, std::env::var_os("OMNI_PLUGIN_DIR").is_some())
        ),
        _ => {}
      }
    }
    if !cfg.auth.enabled {
      if cfg.sql.enabled == Some(true) {
        tracing::warn!("SQL requires auth.enabled = true and a non-empty auth.token");
      }
      self.duckdb = None;
    }
    self
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn unsupported_platforms_do_not_suggest_unavailable_wheels() {
    for kind in Kind::ALL {
      let custom = kind.missing_hint(true, true);
      assert!(custom.contains("OMNI_PLUGIN_DIR") && !custom.contains("uvx"));
      let hint = kind.missing_hint(false, false);
      assert!(hint.contains("glibc") && !hint.contains("uvx") && !hint.contains("plugin install"));
      assert!(kind.missing_hint(true, false).contains(&format!(
        "uvx --from 'omni-stream[{}]' omni-stream",
        kind.name()
      )));
    }
  }

  #[cfg(unix)]
  #[tokio::test]
  async fn discovery_prefers_siblings_and_skips_non_executables() {
    use std::os::unix::fs::PermissionsExt;
    let sibling = tempfile::tempdir().unwrap();
    let managed = tempfile::tempdir().unwrap();
    let kind = Kind::DuckDb;
    let local = sibling.path().join(kind.executable());
    let user = managed.path().join(kind.executable());
    let discover = || find(kind, sibling.path(), Some(managed.path()));
    assert!(discover().await.is_none());
    for path in [&local, &user] {
      std::fs::write(path, b"").unwrap();
      std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o700)).unwrap();
    }
    assert_eq!(discover().await.unwrap().path(), local);
    std::fs::set_permissions(&local, std::fs::Permissions::from_mode(0o600)).unwrap();
    assert_eq!(discover().await.unwrap().path(), user);
  }

  #[test]
  fn installed_plugins_still_obey_switches_and_auth() {
    let installed = || Plugins {
      duckdb: Some(Worker::new(Kind::DuckDb, "unused".into())),
      lance: Some(Worker::new(Kind::Lance, "unused".into())),
    };
    let mut cfg: Config = toml::from_str("").unwrap();
    assert!(installed().enabled(&cfg).duckdb.is_none());
    assert!(installed().enabled(&cfg).lance.is_some());
    cfg.auth.enabled = true;
    assert!(installed().enabled(&cfg).duckdb.is_some());
    cfg.sql.enabled = Some(false);
    cfg.lance.enabled = Some(false);
    let enabled = installed().enabled(&cfg);
    assert!(enabled.duckdb.is_none() && enabled.lance.is_none());
    assert!(Plugins::default().enabled(&cfg).lance.is_none());
  }
}
