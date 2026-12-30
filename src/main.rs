mod cli_style;
use omni_stream::{auth, config, handlers, plugins, sql, storage, thumbs, transcode};
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use anyhow::{Context, bail};
use axum::Router;
use axum::extract::DefaultBodyLimit;
use axum::http::StatusCode;
use axum::middleware;
use axum::routing::{get, post};
use omni_stream::error::AppError;
use tokio::time::MissedTickBehavior;
use tower_http::timeout::TimeoutLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

use crate::auth::{AuthLayer, auth_middleware};
use crate::config::Config;
use crate::handlers::{
  AppState, delete_file_handler, list_handler, list_storages_handler, move_file_handler,
  proxy_handler, put_file_handler, raw_handler, raw_root_handler, safetensors_handler,
  server_info_handler, stat_handler, static_handler, thumb_handler, transcode_handler,
};
use crate::storage::factory::create_registry;
use crate::thumbs::ThumbState;
use crate::transcode::TranscodeState;

/// Upper bound on a single file-write request body (`PUT /api/files`). Text
/// and code files are small; the cap keeps a write from buffering an
/// unbounded request into memory (the handler collects the body into `Bytes`).
/// axum's default extractor limit is 2 MiB, so this is set explicitly to allow
/// larger edits. Mirrored in the SPA, which disables the editor above it.
const MAX_PUT_BYTES: usize = 16 * 1024 * 1024;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
  init_tracing();

  // CLI subcommands short-circuit the server. Dispatch happens BEFORE
  // `Config::load()` so `config init` / `config list` / `config check
  // <path>` work on a fresh host where no config file exists yet.
  //
  // Hand-rolled parser, not clap: the surface is a handful of positional
  // subcommands plus one flag (`serve --port`), and a derive-clap setup would
  // add ~100 KB plus several seconds of compile time for no UX win. Revisit
  // when the flag surface grows (e.g. `--format json`, `--color={auto,always,never}`).
  let mut argv = std::env::args().skip(1);
  let cfg = match argv.next() {
    Some(sub) => match sub.as_str() {
      "plugin" => return plugins::command(argv.collect()).await,
      "config" => return run_config_admin(argv.collect::<Vec<_>>()),
      "cache" => {
        let cfg = Config::load().context("load configuration")?;
        return run_cache_admin(argv.collect::<Vec<_>>(), &cfg);
      }
      "serve" => {
        let args = argv.collect::<Vec<_>>();
        if args.iter().any(|a| a == "-h" || a == "--help") {
          print_serve_help();
          return Ok(());
        }
        let serve = parse_serve_args(args)?;
        Config::for_local_root(serve.location, serve.port)
          .context("build local serve configuration")?
      }
      "-h" | "--help" | "help" => {
        print_top_help();
        return Ok(());
      }
      "-V" | "--version" => {
        println!("{}", env!("CARGO_PKG_VERSION"));
        return Ok(());
      }
      other => {
        eprintln!(
          "{} {} {}",
          cli_style::icon_fail(),
          cli_style::red("unknown subcommand:"),
          cli_style::cyan(other),
        );
        print_top_help();
        std::process::exit(2);
      }
    },
    None => Config::load().context("load configuration")?,
  };

  // Config is immutable post-load (design §6) — wrap in Arc so future code paths
  // (e.g. handlers exposing version/health info) can share it cheaply.
  let cfg = Arc::new(cfg);

  let registry = create_registry(&cfg).await?;
  let thumb = ThumbState::build(&cfg.thumbnails).context("init thumbnail cache")?;
  let transcode = TranscodeState::build(&cfg.transcoding).await;
  if let Some(t) = thumb.as_ref() {
    spawn_thumb_sweep(t.clone());
  }
  // Resolve the display hostname once at startup; the value is immutable for
  // the process lifetime so it's safe to share via Arc.
  let hostname = Arc::new(resolve_display_hostname(cfg.server.hostname.as_deref()));
  // One shared token, applied to two route groups with different strictness:
  // the read group enforces it only on a full lockdown (`!public_read`), the
  // write group enforces it whenever the gate is on.
  let auth_token = AuthLayer::token_from_config(&cfg.auth).context("init auth gate")?;
  if !cfg.auth.enabled {
    tracing::info!("auth gate disabled (open API)");
  } else if cfg.auth.public_read {
    tracing::info!("auth gate enabled: reads public, writes require a Bearer token");
  } else {
    tracing::info!("auth gate enabled: every request requires a Bearer token");
  }
  let plugins = plugins::Plugins::discover().await?.enabled(&cfg);
  let sql_enabled = plugins.duckdb.is_some();
  let lance_enabled = plugins.lance.is_some();
  tracing::info!(sql_enabled, lance_enabled, "on-demand plugin capabilities");
  let state = AppState::new(
    registry,
    thumb,
    transcode,
    hostname,
    cfg.auth.enabled,
    cfg.auth.public_read,
    sql_enabled,
  );
  let app = build_router(&cfg, state, auth_token, plugins);

  let addr = format!("{}:{}", cfg.server.host, cfg.server.port);
  let listener = tokio::net::TcpListener::bind(&addr)
    .await
    .with_context(|| format!("bind {addr}"))?;
  tracing::info!("OmniStream listening on http://{addr}");
  axum::serve(listener, app)
    .with_graceful_shutdown(shutdown_signal())
    .await?;
  Ok(())
}

#[tracing::instrument]
async fn sql_disabled() -> AppError {
  AppError::Forbidden(
    "SQL and conversion require the DuckDB plugin, authentication and SQL enabled".into(),
  )
}

#[tracing::instrument]
async fn lance_disabled() -> AppError {
  AppError::Forbidden("Lance preview requires the Lance plugin and Lance enabled".into())
}

fn build_router(
  cfg: &Config,
  state: AppState,
  auth_token: Arc<String>,
  plugins: plugins::Plugins,
) -> Router {
  let read_auth = AuthLayer::read(&cfg.auth, auth_token.clone());
  let lance_enabled = plugins.lance.is_some();
  let state = state.with_lance(plugins.lance);
  let sql_enabled = plugins.duckdb.is_some();
  // Bounded per-route timeout for the catalog endpoints. Catalogs touch
  // every entry under a prefix (especially `list` walking many pages), and
  // an unbounded backend hang would leave the SPA stuck on a spinner. 25 s
  // is generous enough that the single-scan local-fs path completes on any
  // realistic directory but short enough that a stuck request fails fast
  // and surfaces a 408 the frontend can react to.
  //
  // `proxy` is deliberately excluded — file streams can legitimately run
  // for minutes on large downloads.
  let catalog_timeout =
    TimeoutLayer::with_status_code(StatusCode::REQUEST_TIMEOUT, Duration::from_secs(25));

  // Read / browse group. `read_auth` only enforces the token on a full
  // lockdown (auth on + `public_read = false`); in the default gated mode
  // these stay public. The SPA fallback is added last, outside any
  // route_layer, so the login UI loads even when reads are locked.
  let app = Router::new()
    .route("/api/server", get(server_info_handler))
    .route("/api/storages", get(list_storages_handler))
    .route("/api/list", get(list_handler).layer(catalog_timeout))
    .route("/api/stat/{*key}", get(stat_handler).layer(catalog_timeout))
    .route(
      "/api/safetensors/{*key}",
      get(safetensors_handler).layer(catalog_timeout),
    )
    .route("/api/proxy/{*key}", get(proxy_handler))
    .route("/api/transcode/{*key}", get(transcode_handler))
    .route(
      "/api/thumb/{*key}",
      get(thumb_handler).layer(catalog_timeout),
    )
    // copyparty-style navigable file mount: serves a stored .html as a live
    // page and lets its relative fetches reach sibling files / `?ls`
    // directory listings, with storage encoded in the path so relative
    // resolution preserves it. A *read* surface — gated only on a full
    // lockdown; no per-route timeout (it streams arbitrarily large files,
    // same rationale as proxy). NOTE: top-level browser navigation can't send
    // a Bearer header, so under a full lockdown a standalone page can't auth
    // its sub-resource fetches — that needs a `/raw`-scoped session cookie
    // (not implemented yet). Three shapes: `/raw/t` and `/raw/t/` both list
    // the storage root (the `{*path}` wildcard does NOT match an empty
    // segment, so the trailing-slash form needs its own route or it falls
    // through to the SPA), `/raw/t/...` serves a file or, with `?ls` / a
    // trailing slash, a sub-directory.
    .route("/raw/{storage}", get(raw_root_handler))
    .route("/raw/{storage}/", get(raw_root_handler))
    .route("/raw/{storage}/{*path}", get(raw_handler));

  // Disabled routes must retain their auth gates and never fall through to the SPA.
  let app = if lance_enabled {
    app.route(
      "/api/lance/{*key}",
      get(plugins::lance::handler).layer(catalog_timeout),
    )
  } else {
    app.route("/api/lance/{*key}", get(lance_disabled))
  };
  let app = if sql_enabled {
    app.route(
      "/api/query",
      post(sql::query_handler).layer(TimeoutLayer::with_status_code(
        StatusCode::REQUEST_TIMEOUT,
        Duration::from_secs(cfg.sql.query_timeout_secs.saturating_add(5)),
      )),
    )
  } else {
    app.route("/api/query", post(sql_disabled))
  };

  let app = app.route_layer(middleware::from_fn_with_state(read_auth, auth_middleware));

  // File writes use their own router. The token is required when auth is on. The
  // per-storage `writeable` flag is enforced inside the handlers via
  // `resolve_writeable`. The body cap bounds how much a single PUT can buffer.
  let app = {
    let write_auth = AuthLayer::write(&cfg.auth, auth_token.clone());
    let files_router = Router::new()
      .route(
        "/api/files/{*key}",
        axum::routing::put(put_file_handler).delete(delete_file_handler),
      )
      .route("/api/move", axum::routing::post(move_file_handler))
      .layer(DefaultBodyLimit::max(MAX_PUT_BYTES))
      .route_layer(middleware::from_fn_with_state(write_auth, auth_middleware));
    app.merge(files_router)
  };

  // Write / privileged group. `/api/convert` writes a Parquet file, so it
  // always requires the token when the gate is on (`write_auth`), independent
  // of `public_read`. Future mutating endpoints (upload / delete) belong here
  // too. Merged in so it keeps its own auth layer.
  //
  // NOTE: `/api/convert` (POST) has NO TimeoutLayer — the HTTP handler returns
  // immediately (202 Accepted) after spawning a background task, so there is
  // nothing to time out at the HTTP layer. The background task enforces
  // `convert_timeout_secs` by terminating the worker.
  let write_auth = AuthLayer::write(&cfg.auth, auth_token);
  let conversions = if sql_enabled {
    Router::new()
      .route("/api/convert", post(sql::convert::convert_handler))
      .route(
        "/api/convert/{job_id}",
        get(sql::convert::convert_status_handler),
      )
  } else {
    Router::new()
      .route("/api/convert", post(sql_disabled))
      .route("/api/convert/{job_id}", get(sql_disabled))
  };
  let app =
    app.merge(conversions.route_layer(middleware::from_fn_with_state(write_auth, auth_middleware)));
  let app = if let Some(worker) = plugins.duckdb {
    let sql_state = sql::SqlState::from_config(cfg).with_worker(worker);
    app.layer(axum::Extension(Arc::new(sql_state)))
  } else {
    app
  };
  app
    // Public static documentation, independent of storage read permissions.
    .route("/docs", get(docs_index))
    .route(
      "/docs/",
      get(|| async { axum::response::Redirect::permanent("../docs") }),
    )
    .route("/docs/raw.md", get(raw_guide))
    .fallback(static_handler)
    .with_state(state)
    .layer(TraceLayer::new_for_http())
}

#[tracing::instrument]
async fn docs_index() -> axum::response::Html<&'static str> {
  axum::response::Html(include_str!("../docs/index.html"))
}

#[tracing::instrument]
async fn raw_guide() -> impl axum::response::IntoResponse {
  (
    [(
      axum::http::header::CONTENT_TYPE,
      "text/markdown; charset=utf-8",
    )],
    include_str!("../docs/raw.md"),
  )
}

fn resolve_display_hostname(configured: Option<&str>) -> String {
  let configured = configured.map(str::trim).filter(|s| !s.is_empty());
  configured.map(str::to_owned).unwrap_or_else(|| {
    hostname::get()
      .ok()
      .and_then(|s| s.into_string().ok())
      .unwrap_or_else(|| "unknown".into())
  })
}

#[cfg(test)]
mod tests {
  use super::*;
  use axum::{body::Body, http::Request};
  use tower::ServiceExt;

  async fn locked_router() -> (tempfile::TempDir, Router) {
    let root = tempfile::tempdir().unwrap();
    let mut cfg = Config::for_local_root(root.path().to_owned(), None).unwrap();
    cfg.auth.enabled = true;
    cfg.auth.public_read = false;
    cfg.auth.token = Some("test".into());
    let registry = create_registry(&cfg).await.unwrap();
    let state = AppState::new(
      registry,
      None,
      None,
      Arc::new("test".into()),
      true,
      false,
      false,
    );
    let app = build_router(
      &cfg,
      state,
      AuthLayer::token_from_config(&cfg.auth).unwrap(),
      plugins::Plugins::default(),
    );
    (root, app)
  }

  #[tokio::test]
  async fn docs_index_links_to_the_public_guide() {
    let (_root, app) = locked_router().await;
    let req = Request::get("/docs/").body(Body::empty()).unwrap();
    let redirect = app.clone().oneshot(req).await.unwrap();
    assert_eq!(redirect.status(), StatusCode::PERMANENT_REDIRECT);
    assert_eq!(redirect.headers()["location"], "../docs");

    let req = Request::get("/docs").body(Body::empty()).unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(res.headers()["content-type"], "text/html; charset=utf-8");
    let body = axum::body::to_bytes(res.into_body(), 64 * 1024)
      .await
      .unwrap();
    let html = std::str::from_utf8(&body).unwrap();
    assert!(html.contains(r#"href="docs/raw.md""#));
  }

  #[tokio::test]
  async fn raw_guide_is_public_markdown_even_when_reads_are_locked() {
    let (_root, app) = locked_router().await;
    let req = Request::get("/docs/raw.md").body(Body::empty()).unwrap();
    let res = app.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
      res.headers()["content-type"],
      "text/markdown; charset=utf-8"
    );
    let guide = include_str!("../docs/raw.md");
    let body = axum::body::to_bytes(res.into_body(), guide.len())
      .await
      .unwrap();
    assert_eq!(body, guide);
  }

  #[tokio::test]
  async fn disabled_plugins_keep_auth_and_return_json_errors() {
    let (_root, app) = locked_router().await;
    for (method, path, status) in [
      ("POST", "/api/query", 403),
      ("POST", "/api/convert", 403),
      ("GET", "/api/convert/job", 403),
      ("GET", "/api/lance/example", 403),
      ("GET", "/api/unknown", 404),
      ("GET", "/api", 404),
    ] {
      let request = || Request::builder().method(method).uri(path);
      if status == 403 {
        let res = app
          .clone()
          .oneshot(request().body(Body::empty()).unwrap())
          .await
          .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{path}");
      }
      let req = request()
        .header("authorization", "Bearer test")
        .body(Body::empty())
        .unwrap();
      let res = app.clone().oneshot(req).await.unwrap();
      assert_eq!(res.status().as_u16(), status, "{path}");
      assert_eq!(res.headers()["content-type"], "application/json");
      let bytes = axum::body::to_bytes(res.into_body(), 4096).await.unwrap();
      let body: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
      assert!(body["message"].is_string());
    }
  }

  #[test]
  fn configured_display_hostname_is_used() {
    assert_eq!(
      resolve_display_hostname(Some(" example-host ")),
      "example-host"
    );
  }

  #[test]
  fn blank_display_hostname_falls_back_to_system_hostname() {
    let value = resolve_display_hostname(Some("  "));
    assert!(!value.is_empty());
  }
}

fn init_tracing() {
  tracing_subscriber::registry()
    .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")))
    .with(tracing_subscriber::fmt::layer())
    .init();
}

fn spawn_thumb_sweep(state: Arc<ThumbState>) {
  let interval = state.sweep_interval();
  tokio::spawn(async move {
    // First sweep deferred by the interval rather than running at boot —
    // a freshly-restarted server probably hasn't drifted over the cap
    // yet, and deferring keeps startup logs uncluttered.
    let mut ticker = tokio::time::interval_at(tokio::time::Instant::now() + interval, interval);
    // Don't try to "catch up" if a sweep ran long; just resume cadence.
    ticker.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
      ticker.tick().await;
      let s = state.clone();
      let res = tokio::task::spawn_blocking(move || s.sweep_once()).await;
      match res {
        Ok(Ok(stats)) if stats.files_deleted > 0 => tracing::info!(
          deleted = stats.files_deleted,
          freed = stats.bytes_freed,
          remaining_files = stats.files_remaining,
          remaining_bytes = stats.bytes_remaining,
          "thumb cache sweep",
        ),
        Ok(Ok(_)) => tracing::debug!("thumb cache sweep: nothing to do"),
        Ok(Err(e)) => tracing::warn!(error = %e, "thumb cache sweep failed"),
        Err(e) => tracing::warn!(error = %e, "thumb cache sweep panicked"),
      }
    }
  });
}

fn print_top_help() {
  println!("{}", cli_style::bold("Usage:"));
  println!("  omni-stream plugin <list|install|update|uninstall> [duckdb|lance]");
  println!(
    "  {}                 Start the HTTP server",
    cli_style::cyan("omni-stream"),
  );
  println!(
    "  {} {} Serve a local directory {}",
    cli_style::cyan("omni-stream serve"),
    cli_style::cyan("<location>"),
    cli_style::dim("(see `serve --help`)"),
  );
  println!(
    "  {} {}     Inspect / manage the config file {}",
    cli_style::cyan("omni-stream config"),
    cli_style::cyan("<op>"),
    cli_style::dim("(see `config --help`)"),
  );
  println!(
    "  {} {}      Manage the thumbnail cache {}",
    cli_style::cyan("omni-stream cache"),
    cli_style::cyan("<op>"),
    cli_style::dim("(see `cache --help`)"),
  );
  println!(
    "  {}              Print the current version",
    cli_style::cyan("-V, --version"),
  );
}

const SERVE_USAGE: &str = "usage: omni-stream serve <location> [-p PORT]";

fn print_serve_help() {
  println!(
    "{} {} {}",
    cli_style::bold("Usage: omni-stream serve"),
    cli_style::cyan("<location>"),
    cli_style::dim("[-p PORT]"),
  );
  println!();
  println!("  Serve one local directory, read-only, on http://127.0.0.1:28080.");
  println!();
  println!(
    "  {} {}  Listen on PORT instead of {}",
    cli_style::cyan("-p, --port"),
    cli_style::cyan("<PORT>"),
    cli_style::cyan("28080"),
  );
  println!();
  println!(
    "  Server, storage and auth settings use built-in defaults. OMNI_PLUGIN_DIR still applies."
  );
  println!("  Compatible video transcoding is disabled; use a config file to opt in.");
}

/// Parsed form of `omni-stream serve <location> [-p PORT]`. `port` stays
/// `None` when the flag is absent so the built-in default keeps living in one
/// place ([`config::ServerConfig::default`]) instead of being duplicated here.
struct ServeArgs {
  location: PathBuf,
  port: Option<u16>,
}

/// Flags may appear before or after the location, and `--port` accepts both
/// the separated (`--port 9000`) and joined (`--port=9000`) spellings. A
/// repeated flag takes the last value, matching getopt convention.
fn parse_serve_args(args: Vec<String>) -> anyhow::Result<ServeArgs> {
  let mut location: Option<PathBuf> = None;
  let mut port: Option<u16> = None;
  let mut it = args.into_iter();
  while let Some(arg) = it.next() {
    if let Some(raw) = arg.strip_prefix("--port=") {
      port = Some(parse_port(raw)?);
    } else if arg == "-p" || arg == "--port" {
      let raw = it
        .next()
        .with_context(|| format!("{arg} requires a port number; {SERVE_USAGE}"))?;
      port = Some(parse_port(&raw)?);
    } else if arg.starts_with('-') {
      bail!("unknown serve option: {arg}; {SERVE_USAGE}");
    } else if arg.is_empty() {
      bail!("serve location must not be empty");
    } else if location.is_some() {
      bail!("serve takes exactly one location; {SERVE_USAGE}");
    } else {
      location = Some(PathBuf::from(arg));
    }
  }
  let Some(location) = location else {
    bail!("{SERVE_USAGE}");
  };
  Ok(ServeArgs { location, port })
}

fn parse_port(raw: &str) -> anyhow::Result<u16> {
  match raw.parse::<u16>() {
    // Port 0 would make the OS pick an ephemeral port, but the startup banner
    // prints the *configured* address, so we'd hand the user a dead
    // `http://127.0.0.1:0` URL. Reject it rather than print a lie.
    Ok(0) | Err(_) => bail!("invalid port: {raw:?} (expected 1-65535)"),
    Ok(p) => Ok(p),
  }
}

fn print_config_help() {
  println!(
    "{} {}",
    cli_style::bold("Usage: omni-stream config"),
    cli_style::cyan("<list|init|check>"),
  );
  println!();
  println!(
    "  {}             List config-file candidates in priority order",
    cli_style::cyan("list"),
  );
  println!("                   and mark which one the loader will use.");
  println!(
    "  {}             Create a config file at one of the candidate",
    cli_style::cyan("init"),
  );
  println!("                   locations (interactive).");
  println!(
    "  {} {}     Parse + validate the active config, or PATH",
    cli_style::cyan("check"),
    cli_style::dim("[PATH]"),
  );
  println!("                   if given. Exits non-zero on any error.");
}

fn print_cache_help() {
  println!(
    "{} {}",
    cli_style::bold("Usage: omni-stream cache"),
    cli_style::cyan("<info|prune|clear>"),
  );
  println!();
  println!(
    "  {}     Print cache location, file count, total size, age range",
    cli_style::cyan("info"),
  );
  println!(
    "  {}    Run one sweep with the configured limits",
    cli_style::cyan("prune"),
  );
  println!(
    "           {}",
    cli_style::dim("(max_cache_bytes, max_age_days)"),
  );
  println!(
    "  {}    Remove the entire cache directory",
    cli_style::cyan("clear"),
  );
}

fn run_config_admin(args: Vec<String>) -> anyhow::Result<()> {
  let mut it = args.into_iter();
  let op = it.next().unwrap_or_default();
  match op.as_str() {
    "list" => cmd_config_list(),
    "init" => cmd_config_init(),
    "check" => cmd_config_check(it.next().map(PathBuf::from).as_deref()),
    "-h" | "--help" | "help" | "" => {
      print_config_help();
      Ok(())
    }
    other => {
      print_config_help();
      anyhow::bail!("unknown config subcommand: {other}");
    }
  }
}

fn cmd_config_list() -> anyhow::Result<()> {
  let candidates = Config::candidates();
  let active = Config::active_path();
  println!(
    "{}{}",
    cli_style::icon_check(),
    cli_style::bold("Config file lookup (in priority order):"),
  );
  println!();
  for (i, c) in candidates.iter().enumerate() {
    let exists = c.path.is_file();
    let is_active = active.as_ref() == Some(&c.path);
    let (icon, tag_text) = match (is_active, exists) {
      (true, true) => (cli_style::icon_active(), cli_style::green("[active]")),
      // Only reachable when OMNI_CONFIG explicitly points at a missing file;
      // we honour the env var verbatim so the user sees their typo.
      (true, false) => (
        cli_style::icon_warn(),
        cli_style::yellow("[active, missing]"),
      ),
      (false, true) => (cli_style::icon_ok(), cli_style::dim("[exists]")),
      (false, false) => ("  ", cli_style::dim("[missing]")),
    };
    println!(
      "  {} {} {} {}",
      cli_style::bold(&format!("{}.", i + 1)),
      icon,
      c.label,
      tag_text,
    );
    println!(
      "     {}{}",
      cli_style::icon_folder(),
      cli_style::cyan(&c.path.display().to_string()),
    );
  }
  println!();
  match active {
    Some(path) => {
      println!(
        "{} {}",
        cli_style::bold("Active path:"),
        cli_style::cyan(&path.display().to_string()),
      );
      if !path.is_file() {
        println!(
          "  {} {}",
          cli_style::icon_warn(),
          cli_style::yellow(
            "(OMNI_CONFIG points at a missing file — fix the path or unset the env var)"
          ),
        );
      }
    }
    None => {
      println!(
        "{} {}",
        cli_style::bold("Active path:"),
        cli_style::yellow("(none — no candidate exists on disk)"),
      );
      println!(
        "  {} {}",
        cli_style::icon_warn(),
        cli_style::dim(
          "server would start with defaults + env vars only; run `omni-stream config init` to create one"
        ),
      );
    }
  }
  Ok(())
}

fn cmd_config_init() -> anyhow::Result<()> {
  let candidates = Config::candidates();
  println!(
    "{}{}",
    cli_style::icon_init(),
    cli_style::bold("Choose where to create the config file:"),
  );
  println!();
  for (i, c) in candidates.iter().enumerate() {
    println!(
      "  {} {}{}",
      cli_style::bold(&format!("{}.", i + 1)),
      cli_style::icon_folder(),
      cli_style::cyan(&c.path.display().to_string()),
    );
    println!("     {}", cli_style::dim(&format!("({})", c.label)));
  }
  let custom_idx = candidates.len() + 1;
  println!(
    "  {} {}",
    cli_style::bold(&format!("{custom_idx}.")),
    cli_style::bold("custom path…"),
  );
  println!();
  print!(
    "{} {}",
    cli_style::bold("Selection"),
    cli_style::dim("[1]:"),
  );
  print!(" ");
  io::stdout().flush().context("flush stdout")?;

  let mut input = String::new();
  io::stdin()
    .lock()
    .read_line(&mut input)
    .context("read selection")?;
  let trimmed = input.trim();
  let idx: usize = if trimmed.is_empty() {
    1
  } else {
    trimmed
      .parse()
      .with_context(|| format!("invalid selection: {trimmed:?}"))?
  };
  if idx == 0 || idx > custom_idx {
    anyhow::bail!("selection out of range: {idx}");
  }

  let target = if idx == custom_idx {
    print!("{} ", cli_style::bold("Enter target path:"));
    io::stdout().flush().context("flush stdout")?;
    let mut p = String::new();
    io::stdin()
      .lock()
      .read_line(&mut p)
      .context("read custom path")?;
    let p = p.trim();
    if p.is_empty() {
      anyhow::bail!("empty path");
    }
    PathBuf::from(p)
  } else {
    candidates[idx - 1].path.clone()
  };

  if target.exists() {
    print!(
      "{} {} {} {} ",
      cli_style::icon_warn(),
      cli_style::yellow("File exists at"),
      cli_style::cyan(&target.display().to_string()),
      cli_style::yellow("— overwrite? [y/N]:"),
    );
    io::stdout().flush().context("flush stdout")?;
    let mut ans = String::new();
    io::stdin()
      .lock()
      .read_line(&mut ans)
      .context("read overwrite confirmation")?;
    let ans = ans.trim().to_ascii_lowercase();
    if ans != "y" && ans != "yes" {
      println!("{}", cli_style::dim("aborted (file unchanged)"));
      return Ok(());
    }
  }

  if let Some(parent) = target.parent()
    && !parent.as_os_str().is_empty()
  {
    std::fs::create_dir_all(parent)
      .with_context(|| format!("create parent directory {}", parent.display()))?;
  }
  let template = Config::example_template();
  std::fs::write(&target, template).with_context(|| format!("write {}", target.display()))?;
  println!(
    "{} {} {} {} {}",
    cli_style::icon_ok(),
    cli_style::green("Wrote"),
    cli_style::cyan(&template.len().to_string()),
    cli_style::green("bytes to"),
    cli_style::cyan(&target.display().to_string()),
  );
  println!(
    "{}",
    cli_style::dim(
      "Create ./data in the directory where you start omni-stream, or set root_path to an existing directory."
    ),
  );
  Ok(())
}

fn cmd_config_check(path: Option<&Path>) -> anyhow::Result<()> {
  let target = match path {
    Some(p) => p.to_path_buf(),
    None => match Config::active_path() {
      Some(p) => p,
      None => {
        eprintln!(
          "{} {}",
          cli_style::icon_fail(),
          cli_style::red("no config file found in any candidate location"),
        );
        eprintln!(
          "  {}",
          cli_style::dim_stderr("(run `omni-stream config list` to see candidates)"),
        );
        std::process::exit(1);
      }
    },
  };
  match Config::check(&target) {
    Ok(cfg) => {
      println!(
        "{} {} {} {}",
        cli_style::icon_ok(),
        cli_style::green("OK:"),
        cli_style::cyan(&target.display().to_string()),
        cli_style::dim("parses and validates."),
      );
      println!(
        "  {} {}",
        cli_style::dim("storages:"),
        cli_style::cyan(&cfg.storages.len().to_string()),
      );
      if let Some(active) = cfg.active_storage() {
        println!(
          "  {} {} {}",
          cli_style::dim("active storage:"),
          cli_style::cyan(&active.name),
          cli_style::dim(&format!("(type={:?})", active.r#type)),
        );
      }
      Ok(())
    }
    Err(e) => {
      eprintln!(
        "{} {} {}",
        cli_style::icon_fail(),
        cli_style::red("FAIL:"),
        cli_style::cyan_stderr(&target.display().to_string()),
      );
      for (i, cause) in e.chain().enumerate() {
        eprintln!(
          "  {} {}",
          cli_style::dim_stderr(&format!("{i}:")),
          cli_style::red(&cause.to_string()),
        );
      }
      std::process::exit(1);
    }
  }
}

fn run_cache_admin(args: Vec<String>, cfg: &Config) -> anyhow::Result<()> {
  let op = args.first().map(String::as_str).unwrap_or("");
  match op {
    "info" => cmd_cache_info(cfg),
    "prune" => cmd_cache_prune(cfg),
    "clear" => cmd_cache_clear(cfg),
    "-h" | "--help" | "help" | "" => {
      print_cache_help();
      Ok(())
    }
    other => {
      print_cache_help();
      anyhow::bail!("unknown cache subcommand: {other}");
    }
  }
}

fn cmd_cache_info(cfg: &Config) -> anyhow::Result<()> {
  let root = crate::thumbs::resolve_cache_root_for(cfg.thumbnails.cache_path.as_deref())?;
  let inv = crate::thumbs::inventory_cache(&root)?;
  println!(
    "{}{}",
    cli_style::icon_info(),
    cli_style::bold("cache info"),
  );
  println!(
    "  {} {}",
    cli_style::dim("cache root:"),
    cli_style::cyan(&root.display().to_string()),
  );
  println!(
    "  {} {}",
    cli_style::dim("files:     "),
    cli_style::cyan(&inv.files.to_string()),
  );
  println!(
    "  {} {} {} {}",
    cli_style::dim("total:     "),
    cli_style::cyan(&human_bytes(inv.bytes)),
    cli_style::dim("/"),
    cli_style::dim(&format!(
      "{} cap",
      human_bytes(cfg.thumbnails.max_cache_bytes)
    )),
  );
  println!(
    "  {} {} {}",
    cli_style::dim("age cap:   "),
    cli_style::cyan(&format!("{} days", cfg.thumbnails.max_age_days)),
    if cfg.thumbnails.max_age_days == 0 {
      cli_style::dim("(disabled)")
    } else {
      String::new()
    },
  );
  println!(
    "  {} {}",
    cli_style::dim("oldest:    "),
    cli_style::cyan(&fmt_age(inv.oldest)),
  );
  println!(
    "  {} {}",
    cli_style::dim("newest:    "),
    cli_style::cyan(&fmt_age(inv.newest)),
  );
  Ok(())
}

fn cmd_cache_prune(cfg: &Config) -> anyhow::Result<()> {
  let root = crate::thumbs::resolve_cache_root_for(cfg.thumbnails.cache_path.as_deref())?;
  let max_age = Duration::from_secs(u64::from(cfg.thumbnails.max_age_days) * 86_400);
  let stats = crate::thumbs::sweep_cache(&root, cfg.thumbnails.max_cache_bytes, max_age)?;
  println!(
    "{}{}",
    cli_style::icon_prune(),
    cli_style::bold("cache prune"),
  );
  println!(
    "  {} {}",
    cli_style::dim("cache root:"),
    cli_style::cyan(&root.display().to_string()),
  );
  let deleted_color = if stats.files_deleted > 0 {
    cli_style::yellow as fn(&str) -> String
  } else {
    cli_style::dim as fn(&str) -> String
  };
  println!(
    "  {} {} {} {} {}",
    cli_style::dim("deleted:   "),
    deleted_color(&stats.files_deleted.to_string()),
    cli_style::dim("files,"),
    deleted_color(&human_bytes(stats.bytes_freed)),
    cli_style::dim("freed"),
  );
  println!(
    "  {} {} {} {}",
    cli_style::dim("remaining: "),
    cli_style::cyan(&stats.files_remaining.to_string()),
    cli_style::dim("files,"),
    cli_style::cyan(&human_bytes(stats.bytes_remaining)),
  );
  Ok(())
}

fn cmd_cache_clear(cfg: &Config) -> anyhow::Result<()> {
  let root = crate::thumbs::resolve_cache_root_for(cfg.thumbnails.cache_path.as_deref())?;
  // Belt-and-braces guard against a config typo nuking $HOME or `/`.
  if !is_safe_to_remove(&root) {
    anyhow::bail!(
      "refusing to clear cache root that resolves to {} — set thumbnails.cache_path explicitly",
      root.display(),
    );
  }
  println!(
    "{}{}",
    cli_style::icon_clear(),
    cli_style::bold("cache clear"),
  );
  if !root.exists() {
    println!(
      "  {} {}",
      cli_style::dim("cache root does not exist:"),
      cli_style::cyan(&root.display().to_string()),
    );
    return Ok(());
  }
  std::fs::remove_dir_all(&root).with_context(|| format!("remove {}", root.display()))?;
  println!(
    "{} {} {}",
    cli_style::icon_ok(),
    cli_style::green("removed:"),
    cli_style::cyan(&root.display().to_string()),
  );
  Ok(())
}

fn is_safe_to_remove(p: &Path) -> bool {
  // Reject root (`/`), empty paths, and `$HOME` / `$HOME/`. Anything else
  // is the operator's responsibility.
  if p.as_os_str().is_empty() {
    return false;
  }
  if p == Path::new("/") {
    return false;
  }
  if let Some(home) = std::env::var_os("HOME") {
    let home = Path::new(&home);
    if p == home {
      return false;
    }
  }
  true
}

fn human_bytes(b: u64) -> String {
  const UNITS: &[&str] = &["B", "KiB", "MiB", "GiB", "TiB"];
  let mut v = b as f64;
  let mut i = 0;
  while v >= 1024.0 && i < UNITS.len() - 1 {
    v /= 1024.0;
    i += 1;
  }
  if i == 0 {
    format!("{b} {}", UNITS[0])
  } else if v >= 100.0 {
    format!("{v:.0} {}", UNITS[i])
  } else if v >= 10.0 {
    format!("{v:.1} {}", UNITS[i])
  } else {
    format!("{v:.2} {}", UNITS[i])
  }
}

fn fmt_age(mtime: Option<SystemTime>) -> String {
  let Some(m) = mtime else { return "—".into() };
  match SystemTime::now().duration_since(m) {
    Ok(d) => {
      let secs = d.as_secs();
      let days = secs / 86_400;
      let hours = (secs % 86_400) / 3_600;
      let mins = (secs % 3_600) / 60;
      if days > 0 {
        format!("{days}d {hours}h ago")
      } else if hours > 0 {
        format!("{hours}h {mins}m ago")
      } else {
        format!("{mins}m ago")
      }
    }
    Err(_) => "in the future".into(),
  }
}

async fn shutdown_signal() {
  let ctrl_c = async {
    tokio::signal::ctrl_c()
      .await
      .expect("install ctrl-c handler");
  };

  #[cfg(unix)]
  let terminate = async {
    tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
      .expect("install SIGTERM handler")
      .recv()
      .await;
  };

  #[cfg(not(unix))]
  let terminate = std::future::pending::<()>();

  tokio::select! {
      _ = ctrl_c => {},
      _ = terminate => {},
  }
}

#[cfg(test)]
mod cli_tests {
  use super::*;

  fn serve(args: &[&str]) -> anyhow::Result<ServeArgs> {
    parse_serve_args(args.iter().map(|s| (*s).to_string()).collect())
  }

  #[test]
  fn serve_requires_exactly_one_location() {
    let parsed = serve(&["./data"]).expect("location");
    assert_eq!(parsed.location, PathBuf::from("./data"));
    assert_eq!(parsed.port, None);
    assert!(serve(&[]).is_err());
    assert!(serve(&[""]).is_err());
    assert!(serve(&["./one", "./two"]).is_err());
  }

  #[test]
  fn serve_accepts_port_flag_in_any_position() {
    for args in [
      ["./data", "-p", "9000"],
      ["./data", "--port", "9000"],
      ["-p", "9000", "./data"],
    ] {
      let parsed = serve(&args).expect("port flag");
      assert_eq!(parsed.location, PathBuf::from("./data"));
      assert_eq!(parsed.port, Some(9000));
    }
    let joined = serve(&["--port=9000", "./data"]).expect("joined form");
    assert_eq!(joined.port, Some(9000));
    // Last flag wins, getopt-style.
    assert_eq!(
      serve(&["./data", "-p", "9000", "-p", "9100"])
        .expect("repeated flag")
        .port,
      Some(9100),
    );
  }

  #[test]
  fn serve_rejects_bad_ports_and_unknown_flags() {
    assert!(serve(&["./data", "-p"]).is_err());
    assert!(serve(&["./data", "-p", "0"]).is_err());
    assert!(serve(&["./data", "-p", "70000"]).is_err());
    assert!(serve(&["./data", "-p", "http"]).is_err());
    assert!(serve(&["./data", "-p", ""]).is_err());
    assert!(serve(&["./data", "--verbose"]).is_err());
    // A port with no location is still a usage error.
    assert!(serve(&["-p", "9000"]).is_err());
  }
}
