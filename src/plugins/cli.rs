use super::{Kind, Plugins, prefix};
use anyhow::{Context, bail};
use tokio::process::Command;

const USAGE: &str = "usage: omni-stream plugin list | <install|update|uninstall> <duckdb|lance>";

pub async fn command(args: Vec<String>) -> anyhow::Result<()> {
  match args.as_slice() {
    [op] if op == "list" => {
      let plugins = Plugins::discover().await?;
      for (kind, worker) in [(Kind::DuckDb, plugins.duckdb), (Kind::Lance, plugins.lance)] {
        let location = worker
          .map(|w| w.path().display().to_string())
          .unwrap_or_else(|| "not installed".into());
        println!("{:<10} {location}", kind.name());
      }
    }
    [op, name] if matches!(op.as_str(), "install" | "update" | "uninstall") => {
      let kind = Kind::ALL
        .into_iter()
        .find(|k| k.name() == name)
        .with_context(|| format!("unknown plugin: {name}. {USAGE}"))?;
      let dest = prefix().context("cannot locate the user plugin directory")?;
      anyhow::ensure!(dest.is_absolute(), "plugin directory must be absolute");
      let remove = op == "uninstall";
      let binary = dest.join("bin").join(kind.executable());
      let plugins = Plugins::discover().await?;
      let current = match kind {
        Kind::DuckDb => plugins.duckdb,
        Kind::Lance => plugins.lance,
      };
      if !remove {
        anyhow::ensure!(
          std::env::var_os("OMNI_PLUGIN_DIR").is_none(),
          "OMNI_PLUGIN_DIR overrides managed plugins. Place {} there or unset OMNI_PLUGIN_DIR.",
          kind.executable()
        );
        if let Some(worker) = current {
          anyhow::ensure!(
            worker.path().starts_with(&dest),
            "{} takes precedence. Update it with its original installer.",
            worker.path().display()
          );
        }
      } else {
        anyhow::ensure!(
          super::executable(&binary).await,
          "No managed {name} plugin. Check `omni-stream plugin list` and use the original installer."
        );
      }
      let mut uv = Command::new("uv");
      // --prefix puts metadata under lib/pythonX.Y, making uninstall
      // silently skip the package after a Python minor upgrade.
      uv.args([
        "pip",
        if remove { "uninstall" } else { "install" },
        "--target",
      ])
      .arg(&dest);
      if remove {
        uv.arg(kind.package());
      } else {
        uv.args(["--only-binary", ":all:", "--no-deps", "--reinstall"])
          .arg(format!("{}=={}", kind.package(), env!("CARGO_PKG_VERSION")));
      }
      let status = uv.status().await.context("plugin management requires uv. Alternatively use pip in the same environment as omni-stream")?;
      anyhow::ensure!(status.success(), "uv exited with {status}");
      if remove {
        anyhow::ensure!(
          !tokio::fs::try_exists(&binary).await?,
          "uv left {} installed. Reinstall with this CLI and retry uninstall.",
          binary.display()
        );
      } else {
        anyhow::ensure!(
          super::executable(&binary).await,
          "uv did not install an executable at {}",
          binary.display()
        );
      }
      println!(
        "Managed plugins: {}. Run `omni-stream plugin list` to check the selected path, then restart the server.",
        dest.display()
      );
    }
    [flag] if matches!(flag.as_str(), "-h" | "--help") => println!("{USAGE}"),
    _ => bail!("{USAGE}"),
  }
  Ok(())
}
