use std::env;
use std::fmt;
use std::path::{Path, PathBuf};

use anyhow::{Context, anyhow, bail};
use config::{Config as ConfigBuilder, Environment, File, FileFormat};
use directories::ProjectDirs;
use serde::{Deserialize, Deserializer};

const APP_QUALIFIER: &str = "";
const APP_ORG: &str = "";
const APP_NAME: &str = "omni-stream";
const CONFIG_FILE: &str = "config.toml";
const ENV_PREFIX: &str = "OMNI";

// Embedded at compile time so `omni-stream config init` works on a host where
// the binary is the only artifact present. The file is also listed in
// `[package.include]` so the path resolves both in-tree and from a published
// crates.io tarball.
const EXAMPLE_CONFIG: &str = include_str!("../config.example.toml");

/// One entry in the config-file lookup order. Listing these (via
/// [`Config::candidates`]) lets the CLI report where the loader looks and
/// which one actually wins.
#[derive(Debug, Clone)]
pub struct ConfigCandidate {
  /// Human-readable origin (env var name or platform default).
  pub label: &'static str,
  /// Fully resolved on-disk path.
  pub path: PathBuf,
}

/// Read an env var, returning `None` when unset *or* set to the empty string.
/// Empty values usually come from shells (`VAR=` on the command line), and
/// every consumer here would treat an empty path as garbage — better to
/// collapse the two cases at the boundary.
fn env_nonempty(key: &str) -> Option<String> {
  env::var(key).ok().filter(|s| !s.is_empty())
}

/// Pure resolver behind [`Config::active_path`] — extracted so unit tests can
/// exercise the precedence rules without touching process env / filesystem.
///
/// `omni_config_set` mirrors `OMNI_CONFIG` being present in the process env.
/// `exists` is the existence check (real impl uses `Path::is_file`).
fn pick_active(
  candidates: &[ConfigCandidate],
  omni_config_set: bool,
  exists: impl Fn(&Path) -> bool,
) -> Option<PathBuf> {
  if omni_config_set {
    // OMNI_CONFIG is by construction the first candidate when present. Return
    // it as-is, even if the file is missing — see Config::active_path docs.
    return candidates.first().map(|c| c.path.clone());
  }
  candidates
    .iter()
    .find(|c| exists(&c.path))
    .map(|c| c.path.clone())
}

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
  #[serde(default)]
  pub server: ServerConfig,
  #[serde(default)]
  pub storages: Vec<StorageConfig>,
  #[serde(default)]
  pub auth: AuthConfig,
  #[serde(default)]
  pub thumbnails: ThumbConfig,
  #[serde(default)]
  pub transcoding: TranscodeConfig,
  #[serde(default)]
  pub sql: SqlConfig,
  #[serde(default)]
  pub lance: LanceConfig,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ServerConfig {
  #[serde(default = "default_host")]
  pub host: String,
  #[serde(default = "default_port")]
  pub port: u16,
  /// Optional hostname shown by the frontend. When omitted or blank, the
  /// process hostname is used at startup.
  #[serde(default)]
  pub hostname: Option<String>,
}

impl Default for ServerConfig {
  fn default() -> Self {
    Self {
      host: default_host(),
      port: default_port(),
      hostname: None,
    }
  }
}

fn default_host() -> String {
  "127.0.0.1".to_string()
}

fn default_port() -> u16 {
  28080
}

#[cfg_attr(feature = "lance", derive(serde::Serialize))]
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum StorageType {
  S3,
  Local,
}

#[cfg_attr(feature = "lance", derive(serde::Serialize))]
#[derive(Debug, Clone, Deserialize)]
pub struct StorageConfig {
  pub name: String,
  pub r#type: StorageType,
  #[serde(default)]
  pub active: bool,
  /// Allow create / edit / delete / rename through the write API
  /// (`PUT/DELETE /api/files`, `POST /api/move`) for this storage. Default
  /// false: every storage is read-only unless explicitly opted in.
  /// `Config::validate()` requires `auth.enabled = true` whenever any storage
  /// sets this — writes must sit behind the bearer-token gate.
  #[serde(default)]
  pub writeable: bool,
  #[serde(default)]
  pub s3: Option<S3Config>,
  #[serde(default)]
  pub local: Option<LocalConfig>,
}

/// Explicit credential sources are scoped to a single storage.
#[cfg_attr(feature = "lance", derive(serde::Serialize))]
#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub enum S3Credentials {
  AwsProfile {
    profile_name: String,
  },
  Static {
    access_key: String,
    secret_key: String,
  },
}

impl fmt::Debug for S3Credentials {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    match self {
      Self::AwsProfile { profile_name } => f
        .debug_struct("AwsProfile")
        .field("profile_name", profile_name)
        .finish(),
      Self::Static {
        access_key,
        secret_key,
      } => f
        .debug_struct("Static")
        .field("access_key", &mask_secret(Some(access_key)))
        .field("secret_key", &mask_secret(Some(secret_key)))
        .finish(),
    }
  }
}

#[cfg_attr(feature = "lance", derive(serde::Serialize))]
#[derive(Clone, Deserialize)]
pub struct S3Config {
  #[serde(default)]
  pub endpoint: Option<String>,
  /// Optional bucket pin. When set, the storage operates against this single
  /// bucket exactly as before. When omitted (or set to the `"*"` sentinel),
  /// the storage enters multi-bucket mode: the root listing performs
  /// `ListBuckets` and each bucket appears as a top-level directory. See
  /// [`S3Config::fixed_bucket`] for the canonical "is this multi-bucket?"
  /// check.
  #[serde(default)]
  pub bucket: Option<String>,
  #[serde(default)]
  pub access_key: Option<String>,
  #[serde(default)]
  pub secret_key: Option<String>,
  /// Omit to retain the AWS default credential chain / legacy static keys.
  #[serde(default)]
  pub credentials: Option<S3Credentials>,
  #[serde(default)]
  pub region: Option<String>,
  // Path-style addressing (`https://endpoint/bucket/key`). Disable for
  // gateways that require virtual-host style (`https://bucket.endpoint/key`),
  // e.g. some AOSS / OSS internal endpoints.
  #[serde(default = "default_force_path_style")]
  pub force_path_style: bool,
}

fn default_force_path_style() -> bool {
  true
}

impl S3Config {
  /// Resolve new static credentials or the backward-compatible top-level keys.
  pub fn static_credentials(&self) -> (Option<&str>, Option<&str>) {
    match &self.credentials {
      Some(S3Credentials::Static {
        access_key,
        secret_key,
      }) => (Some(access_key), Some(secret_key)),
      Some(S3Credentials::AwsProfile { .. }) => (None, None),
      None => (self.access_key.as_deref(), self.secret_key.as_deref()),
    }
  }

  /// Reject blank explicit credentials without including their values in errors.
  /// Legacy fields retain their existing validation behavior.
  pub fn validate_credentials(&self) -> anyhow::Result<()> {
    match &self.credentials {
      Some(S3Credentials::AwsProfile { profile_name }) if profile_name.trim().is_empty() => {
        bail!("s3.credentials.profile_name must not be empty");
      }
      Some(S3Credentials::Static {
        access_key,
        secret_key,
      }) => {
        if access_key.trim().is_empty() {
          bail!("s3.credentials.access_key must not be empty");
        }
        if secret_key.trim().is_empty() {
          bail!("s3.credentials.secret_key must not be empty");
        }
      }
      _ => {}
    }
    Ok(())
  }

  /// Returns the configured bucket name when this storage pins to a single
  /// bucket, or `None` when it should operate in multi-bucket mode.
  ///
  /// Multi-bucket triggers when the field is absent, empty / whitespace, or
  /// equal to the `"*"` sentinel. Callers use this both to decide which API
  /// to call (ListBuckets vs. ListObjects) and to drive UI hints — the
  /// storage card renders "(all buckets)" when this returns `None`.
  pub fn fixed_bucket(&self) -> Option<&str> {
    let raw = self.bucket.as_deref()?.trim();
    if raw.is_empty() || raw == "*" {
      None
    } else {
      Some(raw)
    }
  }
}

impl Default for S3Config {
  fn default() -> Self {
    Self {
      endpoint: None,
      bucket: None,
      access_key: None,
      secret_key: None,
      credentials: None,
      region: None,
      force_path_style: default_force_path_style(),
    }
  }
}

// Manual Debug implementation: never leak access_key / secret_key into logs.
impl fmt::Debug for S3Config {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    f.debug_struct("S3Config")
      .field("endpoint", &self.endpoint)
      .field(
        "bucket",
        &self.bucket.as_deref().unwrap_or("<multi-bucket>"),
      )
      .field("access_key", &mask_secret(self.access_key.as_deref()))
      .field("secret_key", &mask_secret(self.secret_key.as_deref()))
      .field("credentials", &self.credentials)
      .field("region", &self.region)
      .field("force_path_style", &self.force_path_style)
      .finish()
  }
}

fn mask_secret(s: Option<&str>) -> &'static str {
  match s {
    Some(_) => "***REDACTED***",
    None => "<unset>",
  }
}

#[cfg_attr(feature = "lance", derive(serde::Serialize))]
#[derive(Debug, Clone, Deserialize)]
pub struct LocalConfig {
  #[serde(deserialize_with = "deser_path_expand_tilde")]
  pub root_path: PathBuf,
  // Follow symlinks when serving / listing under `root_path`. When false,
  // symlinks are surfaced as their own entries (size = link length, no
  // traversal) and reading them returns Forbidden.
  #[serde(default = "default_follow_symlinks")]
  pub follow_symlinks: bool,
  /// Hide dot-prefixed entries from listings and reject file API requests with
  /// a dot-prefixed path component. With `follow_symlinks = true`, requesting
  /// `notes.txt` can still read `.env` through a `notes.txt -> .env` symlink.
  #[serde(default = "default_hide_dot_entries")]
  pub hide_dot_entries: bool,
}

fn default_follow_symlinks() -> bool {
  true
}

fn default_hide_dot_entries() -> bool {
  true
}

fn expand_tilde(s: &str) -> PathBuf {
  if let Some(rest) = s.strip_prefix('~')
    && (rest.is_empty() || rest.starts_with('/'))
    && let Some(home) = env::var_os("HOME")
  {
    let mut p = PathBuf::from(home);
    let trimmed = rest.strip_prefix('/').unwrap_or(rest);
    if !trimmed.is_empty() {
      p.push(trimmed);
    }
    return p;
  }
  PathBuf::from(s)
}

fn deser_path_expand_tilde<'de, D: Deserializer<'de>>(d: D) -> Result<PathBuf, D::Error> {
  let s = String::deserialize(d)?;
  Ok(expand_tilde(&s))
}

/// On-demand JPEG thumbnail cache. Disabled by default — when off, the grid
/// view falls back to `/api/proxy` (full-resolution originals).
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct ThumbConfig {
  pub enabled: bool,
  /// Cache root; tilde expanded. Default: `~/.cache/omni-stream/thumbs`.
  /// Absent when None and resolved at startup against `$XDG_CACHE_HOME` /
  /// `directories::ProjectDirs`, so a single path string in TOML is enough.
  pub cache_path: Option<String>,
  /// JPEG quality 1-100. Copyparty uses Q=40-60 for max compression; Q=70 is
  /// a safer default that keeps photo thumbnails artifact-free at ~15 KB.
  pub quality: u8,
  pub max_source_bytes: u64,
  /// Allowed thumbnail widths in pixels. Requests outside this set snap to
  /// the nearest larger value (clamped to the max). Bounding the set keeps
  /// the cache enumerable and prevents attackers triggering arbitrary widths.
  pub sizes: Vec<u32>,
  pub default_size: u32,

  /// Soft cap on total cache size. Background sweep deletes oldest entries
  /// (by mtime, refreshed on cache hit) until the total drops below this.
  pub max_cache_bytes: u64,
  /// Hard age cap: entries older than this are deleted regardless of cap.
  /// Zero disables the age check.
  pub max_age_days: u32,
  /// How often the background sweep runs. Floored to 60s at runtime.
  pub sweep_interval_secs: u64,
}

impl Default for ThumbConfig {
  fn default() -> Self {
    Self {
      enabled: false,
      cache_path: None,
      quality: 70,
      max_source_bytes: 50 * 1024 * 1024,
      sizes: vec![160, 320, 640],
      default_size: 320,
      max_cache_bytes: 1024 * 1024 * 1024, // 1 GiB
      max_age_days: 90,
      sweep_interval_secs: 3600,
    }
  }
}

/// User-triggered video compatibility stream. Disabled by default because
/// transcoding consumes bounded but significant CPU and temporary disk.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct TranscodeConfig {
  pub enabled: bool,
  pub ffmpeg_path: String,
  /// Global process cap. Requests above the limit fail immediately instead
  /// of queueing and tying up HTTP connections.
  pub max_concurrent: usize,
  pub timeout_secs: u64,
  /// Reject larger or unknown-size sources before starting FFmpeg so its
  /// seek cache cannot consume unbounded temporary disk.
  pub max_source_bytes: u64,
  pub max_width: u32,
  pub max_height: u32,
  pub max_video_bitrate_kbps: u32,
}

impl Default for TranscodeConfig {
  fn default() -> Self {
    Self {
      enabled: false,
      ffmpeg_path: "ffmpeg".to_string(),
      max_concurrent: 1,
      timeout_secs: 1800,
      max_source_bytes: 2 * 1024 * 1024 * 1024,
      max_width: 1920,
      max_height: 1080,
      max_video_bitrate_kbps: 4000,
    }
  }
}

/// None means use the build default without requesting a missing feature.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct LanceConfig {
  pub enabled: Option<bool>,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Features {
  pub sql: bool,
  pub lance: bool,
}

impl Features {
  pub const BUILT: Self = Self {
    sql: cfg!(feature = "duckdb"),
    lance: cfg!(feature = "lance"),
  };
}

/// Settings for the DuckDB-backed `/api/query` endpoint. Only effective when
/// the binary is built with `--features duckdb` AND `auth.enabled = true` —
/// the endpoint executes arbitrary (read-mostly) SQL, so it never runs on an
/// open API. Parsed unconditionally (no cfg gate) so the same config file
/// loads under both feature variants.
#[derive(Debug, Clone, Deserialize)]
#[serde(default)]
pub struct SqlConfig {
  /// Kill-switch independent of the compile-time feature. Default true:
  /// shipping a duckdb-enabled binary means you want the endpoint;
  /// `auth.enabled` is the real gate. None distinguishes the default from an explicit request.
  pub enabled: Option<bool>,
  /// DuckDB `memory_limit`, passed verbatim (e.g. "512MB", "2GB").
  pub memory_limit: String,
  /// DuckDB `threads` per query connection.
  pub threads: u16,
  /// Wall-clock timeout for interactive SQL queries; on expiry the query is
  /// interrupted and 408 returned. Does NOT apply to conversions — use
  /// `convert_timeout_secs` for those.
  pub query_timeout_secs: u64,
  /// Wall-clock timeout for a JSONL/CSV→Parquet conversion. Conversions of
  /// multi-GiB files can take many minutes; this is independent of the much
  /// shorter `query_timeout_secs` (interactive SELECTs). On expiry the
  /// background conversion is interrupted and the job marked failed.
  /// Default: 1800 (30 minutes).
  pub convert_timeout_secs: u64,
  /// DuckDB `threads` for the conversion connection only. Intentionally lower
  /// than `threads` (the query-connection setting) because each conversion
  /// thread holds one non-spillable Parquet row-group write buffer (~64 MiB
  /// with `ROW_GROUP_SIZE_BYTES '64MB'`). Keeping this at 1 ensures the peak
  /// footprint stays well within the default `memory_limit` of 512 MB even for
  /// files of several hundred megabytes. Increase on hosts with more RAM.
  pub convert_threads: u16,
  /// Row cap on results; responses set `truncated = true` beyond it.
  pub max_rows: u32,
  /// DuckDB scratch / spill directory. Large queries and conversions write
  /// intermediate data here when they exceed `memory_limit`. Defaults to
  /// `<system temp>/omni-stream-sql` when absent. Tilde-expanded; always
  /// host-local — never a storage root or S3 path.
  pub temp_directory: Option<String>,
}

impl Default for SqlConfig {
  fn default() -> Self {
    Self {
      enabled: None,
      memory_limit: "512MB".to_string(),
      threads: 1,
      query_timeout_secs: 300,
      convert_timeout_secs: 1800,
      convert_threads: 1,
      max_rows: 10_000,
      temp_directory: None,
    }
  }
}

/// Optional bearer-token gate. When `enabled = false` (default), the API is
/// open to anyone who can reach the listening port. When `enabled = true`,
/// `public_read` decides the granularity: by default reads stay public and
/// only write/privileged endpoints (SQL queries, conversions) require the
/// token; set `public_read = false` to lock down reads too.
#[derive(Clone, Deserialize)]
pub struct AuthConfig {
  #[serde(default)]
  pub enabled: bool,
  #[serde(default)]
  pub token: Option<String>,
  /// With the gate on, keep read/browse endpoints (list / stat / proxy /
  /// thumb / raw) public and require the token only for writes. Default
  /// `true`: enabling auth protects writes without locking down browsing.
  /// `false` requires the token for every request. No effect when
  /// `enabled = false`.
  #[serde(default = "default_public_read")]
  pub public_read: bool,
}

fn default_public_read() -> bool {
  true
}

impl Default for AuthConfig {
  fn default() -> Self {
    Self {
      enabled: false,
      token: None,
      public_read: default_public_read(),
    }
  }
}

// Manual Debug: token is a secret; never let it surface via tracing or panic dumps.
impl fmt::Debug for AuthConfig {
  fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
    f.debug_struct("AuthConfig")
      .field("enabled", &self.enabled)
      .field("public_read", &self.public_read)
      .field("token", &mask_secret(self.token.as_deref()))
      .finish()
  }
}

impl Config {
  pub fn enabled_features(&self, built: Features) -> Features {
    Features {
      sql: built.sql && self.auth.enabled && self.sql.enabled.unwrap_or(true),
      lance: built.lance && self.lance.enabled.unwrap_or(true),
    }
  }

  pub fn feature_warning(&self, built: Features) -> Option<String> {
    // Match the DuckDB and Full wheel targets in the release matrix.
    let has_wheels = cfg!(any(
      all(
        target_os = "linux",
        target_arch = "x86_64",
        target_env = "gnu"
      ),
      all(target_os = "macos", target_arch = "aarch64"),
    ));
    self.feature_warning_for_platform(built, has_wheels)
  }

  fn feature_warning_for_platform(&self, built: Features, has_wheels: bool) -> Option<String> {
    let sql = self.sql.enabled == Some(true);
    let missing_sql = sql && !built.sql;
    let missing_lance = self.lance.enabled == Some(true) && !built.lance;
    let auth_hint = "SQL requires auth.enabled = true and a non-empty auth.token.";
    let needs_auth = sql && !self.auth.enabled;
    let (disabled, settings) = match (missing_sql, missing_lance) {
      (true, true) => ("SQL and Lance preview", "sql.enabled and lance.enabled"),
      (true, false) => ("SQL", "sql.enabled"),
      (false, true) => ("Lance preview", "lance.enabled"),
      (false, false) => return needs_auth.then(|| format!("SQL disabled. {auth_hint}")),
    };
    let (package, features) = if missing_lance || (built.lance && self.lance.enabled != Some(false))
    {
      ("omni-stream-full", "duckdb,lance")
    } else {
      ("omni-stream-duckdb", "duckdb")
    };
    let guidance = if has_wheels {
      format!(
        "To switch builds, stop this server and run `uvx {package}` with the same config. \
         Alternatively, run `pip install -U {package}` then start `{package}`, \
         or rebuild with `--features {features}`."
      )
    } else {
      format!(
        "No {package} wheel is published for this target. \
         Run {package} on Linux x86_64 (glibc 2.28+) or macOS arm64 with the same config."
      )
    };
    let mut message = format!(
      "{disabled} unavailable in this build (`{}`). The server will continue. \
       {guidance} To silence this warning, set {settings} to false.",
      env!("CARGO_BIN_NAME"),
    );
    if needs_auth {
      message.push(' ');
      message.push_str(auth_hint);
    }
    Some(message)
  }

  /// Warn once at startup per storage, including legacy fields ignored by the
  /// new credentials configuration. Never include credential values in logs.
  fn warn_deprecated_credentials(&self) {
    for storage in &self.storages {
      if let Some(s3) = &storage.s3
        && (s3.access_key.is_some() || s3.secret_key.is_some())
      {
        tracing::warn!(
          storage = %storage.name,
          "deprecated S3 configuration: top-level s3.access_key / s3.secret_key; migrate to s3.credentials. When credentials is set, legacy keys are ignored."
        );
      }
    }
  }

  /// Build the minimal, zero-config setup used by `omni-stream serve <path>`.
  /// `port` overrides the listen port; `None` keeps the built-in default.
  pub fn for_local_root(root_path: PathBuf, port: Option<u16>) -> anyhow::Result<Self> {
    let cfg = Self {
      server: ServerConfig {
        port: port.unwrap_or_else(default_port),
        ..ServerConfig::default()
      },
      storages: vec![StorageConfig {
        name: "local".to_string(),
        r#type: StorageType::Local,
        active: true,
        writeable: false,
        s3: None,
        local: Some(LocalConfig {
          root_path,
          follow_symlinks: default_follow_symlinks(),
          hide_dot_entries: default_hide_dot_entries(),
        }),
      }],
      auth: AuthConfig::default(),
      thumbnails: ThumbConfig::default(),
      transcoding: TranscodeConfig::default(),
      sql: SqlConfig::default(),
      lance: LanceConfig::default(),
    };
    cfg
      .validate()
      .context("validate local serve configuration")?;
    Ok(cfg)
  }

  pub fn load() -> anyhow::Result<Self> {
    let path_opt = Self::active_path();
    let shown = path_opt
      .as_ref()
      .map(|p| p.display().to_string())
      .unwrap_or_else(|| "<none>".to_string());

    let mut builder = ConfigBuilder::builder();
    if let Some(path) = path_opt.as_ref() {
      // When `active_path()` returns Some it's already either a verified-
      // existing file (the common case) or an explicit `OMNI_CONFIG` value
      // we promised to honour as-given. Mark it required iff it exists, so
      // an OMNI_CONFIG typo surfaces at validate() time as "no storages"
      // rather than a crash deep in the loader.
      let path_str = path.to_string_lossy().into_owned();
      let exists = path.is_file();
      builder = builder.add_source(
        File::with_name(&path_str)
          .format(FileFormat::Toml)
          .required(exists),
      );
    }

    let raw = builder
      .add_source(
        Environment::with_prefix(ENV_PREFIX)
          .separator("_")
          .try_parsing(true),
      )
      .build()
      .with_context(|| format!("load config (file={shown})"))?;

    let cfg: Config = raw
      .try_deserialize()
      .with_context(|| format!("deserialize config: {shown}"))?;

    cfg
      .validate()
      .with_context(|| format!("validate config: {shown}"))?;

    cfg.warn_deprecated_credentials();

    // Logged at info post-validate (not pre-build) so a successful line means
    // "this is the file actually serving traffic" — load failures surface via
    // the anyhow error chain, which already names the path.
    match path_opt.as_ref() {
      Some(p) => tracing::info!(path = %p.display(), "loaded omni-stream config"),
      // Unreachable in practice — validate() bails on "no storages configured"
      // before we get here — but kept defensive in case a future env-only
      // config (e.g. via OMNI_STORAGES_*) becomes viable.
      None => {
        tracing::warn!("started without a config file — running on env vars + defaults only",)
      }
    }
    Ok(cfg)
  }

  /// The path the loader will actually read at startup, or `None` if no
  /// config file is reachable.
  ///
  /// Resolution rules:
  /// - If `OMNI_CONFIG` is set, that path wins **regardless of whether the
  ///   file exists**. The env var is an explicit user instruction; falling
  ///   through silently would mask a typo (e.g. `OMNI_CONFIG=/etc/oms.tml`
  ///   accidentally loading a different file).
  /// - Otherwise, walk the conventional candidate chain (XDG, ProjectDirs,
  ///   cwd) and return the first path that exists on disk. Skipping missing
  ///   intermediate candidates is what users expect — a missing
  ///   `~/.config/omni-stream/config.toml` should not prevent `./config.toml`
  ///   from being picked up.
  /// - If nothing exists and no env override is set, returns `None`. The
  ///   loader then falls back to env-vars + defaults only (which usually
  ///   fails `validate()` on "no storages configured").
  pub fn active_path() -> Option<PathBuf> {
    pick_active(
      &Self::candidates(),
      env_nonempty("OMNI_CONFIG").is_some(),
      |p| p.is_file(),
    )
  }

  /// All paths the CLI considers, in priority order. Deduplicated by resolved
  /// path so platforms where the XDG default coincides with ProjectDirs don't
  /// list the same location twice.
  pub fn candidates() -> Vec<ConfigCandidate> {
    let mut out: Vec<ConfigCandidate> = Vec::new();
    fn push(out: &mut Vec<ConfigCandidate>, label: &'static str, path: PathBuf) {
      if !out.iter().any(|c| c.path == path) {
        out.push(ConfigCandidate { label, path });
      }
    }

    if let Some(p) = env_nonempty("OMNI_CONFIG") {
      push(&mut out, "$OMNI_CONFIG", PathBuf::from(p));
    }
    match env_nonempty("XDG_CONFIG_HOME") {
      Some(xdg) => push(
        &mut out,
        "$XDG_CONFIG_HOME/omni-stream/config.toml",
        PathBuf::from(xdg).join(APP_NAME).join(CONFIG_FILE),
      ),
      None => {
        if let Some(home) = env_nonempty("HOME") {
          push(
            &mut out,
            "~/.config/omni-stream/config.toml",
            PathBuf::from(home)
              .join(".config")
              .join(APP_NAME)
              .join(CONFIG_FILE),
          );
        }
      }
    }
    if let Some(dirs) = ProjectDirs::from(APP_QUALIFIER, APP_ORG, APP_NAME) {
      push(
        &mut out,
        "ProjectDirs (platform default)",
        dirs.config_dir().join(CONFIG_FILE),
      );
    }
    push(&mut out, "./config.toml", PathBuf::from(CONFIG_FILE));

    out
  }

  /// Parse + validate a specific config file. Skips env-var layering on
  /// purpose: `config check` is "does this file alone make sense", not "would
  /// the running server start". Bails when the path doesn't exist so the user
  /// gets a clear error instead of a silently-applied empty config.
  pub fn check(path: &Path) -> anyhow::Result<Self> {
    if !path.is_file() {
      bail!("config file not found: {}", path.display());
    }
    let path_str = path.to_string_lossy().into_owned();
    let raw = ConfigBuilder::builder()
      .add_source(
        File::with_name(&path_str)
          .format(FileFormat::Toml)
          .required(true),
      )
      .build()
      .with_context(|| format!("load config (file={})", path.display()))?;
    let cfg: Config = raw
      .try_deserialize()
      .with_context(|| format!("deserialize config: {}", path.display()))?;
    cfg
      .validate()
      .with_context(|| format!("validate config: {}", path.display()))?;
    Ok(cfg)
  }

  /// The starter template `config init` writes. Compile-time embedded.
  pub fn example_template() -> &'static str {
    EXAMPLE_CONFIG
  }

  fn validate(&self) -> anyhow::Result<()> {
    if self.server.port == 0 {
      bail!("server.port must be greater than 0");
    }
    if self.sql.convert_timeout_secs == 0 {
      bail!("sql.convert_timeout_secs must be greater than 0");
    }
    if self.transcoding.ffmpeg_path.trim().is_empty() {
      bail!("transcoding.ffmpeg_path must not be empty");
    }
    if self.transcoding.max_concurrent == 0 {
      bail!("transcoding.max_concurrent must be greater than 0");
    }
    if self.transcoding.timeout_secs == 0 {
      bail!("transcoding.timeout_secs must be greater than 0");
    }
    if self.transcoding.max_source_bytes == 0 {
      bail!("transcoding.max_source_bytes must be greater than 0");
    }
    if self.transcoding.max_width == 0 || self.transcoding.max_height == 0 {
      bail!("transcoding.max_width and max_height must be greater than 0");
    }
    if self.transcoding.max_video_bitrate_kbps == 0 {
      bail!("transcoding.max_video_bitrate_kbps must be greater than 0");
    }
    if self.storages.is_empty() {
      bail!("no storages configured; define at least one [[storages]] entry");
    }
    for s in &self.storages {
      match s.r#type {
        StorageType::S3 => {
          let s3 = s.s3.as_ref().ok_or_else(|| {
            anyhow!(
              "storage '{}' has type=s3 but is missing the s3 sub-table",
              s.name
            )
          })?;
          s3.validate_credentials()
            .with_context(|| format!("storage '{}'", s.name))?;
          // bucket is now optional: omitted / "" / "*" all mean "multi-bucket
          // mode" (root listing performs ListBuckets). When a literal name is
          // supplied it must be a single S3 bucket — reject anything that
          // looks like a bucket/prefix path so the operator gets a clear
          // error instead of silently failing on every list.
          if let Some(raw) = s3.bucket.as_deref()
            && raw.contains('/')
          {
            bail!(
              "storage '{}': s3.bucket must be a bare bucket name (no '/'); got '{}'",
              s.name,
              raw,
            );
          }
        }
        StorageType::Local => {
          let local = s.local.as_ref().ok_or_else(|| {
            anyhow!(
              "storage '{}' has type=local but is missing the local sub-table",
              s.name
            )
          })?;
          if local.root_path.as_os_str().is_empty() {
            bail!("storage '{}': local.root_path is required", s.name);
          }
        }
      }
    }
    if self.auth.enabled {
      let token_empty = self
        .auth
        .token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none();
      if token_empty {
        bail!("auth.enabled = true but auth.token is missing or empty");
      }
    }
    // Writes must sit behind the bearer-token gate: a writeable storage with
    // auth disabled would let anyone who can reach the port mutate files.
    if self.storages.iter().any(|s| s.writeable) && !self.auth.enabled {
      bail!(
        "a storage sets writeable = true but auth.enabled = false; \
         file writes must sit behind the bearer-token gate (set auth.enabled = true)"
      );
    }
    Ok(())
  }

  /// Return the entry with `active = true`, falling back to the first defined storage.
  /// `validate()` guarantees at least one storage exists, but we still return Option
  /// so callers handle the empty case explicitly without unwrap.
  pub fn active_storage(&self) -> Option<&StorageConfig> {
    self
      .storages
      .iter()
      .find(|s| s.active)
      .or_else(|| self.storages.first())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  fn parse(raw: &str) -> Config {
    let cfg: Config = toml::from_str(raw).expect("parse toml");
    cfg.validate().expect("validate");
    cfg
  }

  #[test]
  fn parses_example_file() {
    let raw = std::fs::read_to_string("config.example.toml").expect("read example");
    let cfg = parse(&raw);
    // port is commented out in the template → falls back to the code default
    assert_eq!(cfg.server.port, 28080);
    assert!(!cfg.storages.is_empty());
    let active = cfg.active_storage().expect("active");
    assert_eq!(active.r#type, StorageType::S3);
    let local = cfg
      .storages
      .iter()
      .find_map(|storage| storage.local.as_ref())
      .expect("example local storage");
    assert!(local.hide_dot_entries);
  }

  #[test]
  fn local_storage_can_show_dot_entries() {
    let local: LocalConfig =
      toml::from_str("root_path = '/tmp'\nhide_dot_entries = false").expect("parse local");
    assert!(!local.hide_dot_entries);
  }

  #[test]
  fn picks_active_when_present() {
    let raw = r#"
[[storages]]
name = "first"
type = "local"
active = false
local = { root_path = "/tmp" }

[[storages]]
name = "second"
type = "local"
active = true
local = { root_path = "/var" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.active_storage().unwrap().name, "second");
  }

  #[test]
  fn falls_back_to_first_when_no_active() {
    let raw = r#"
[[storages]]
name = "first"
type = "local"
local = { root_path = "/tmp" }

[[storages]]
name = "second"
type = "local"
local = { root_path = "/var" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.active_storage().unwrap().name, "first");
  }

  #[test]
  fn server_defaults_when_omitted() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.server.host, "127.0.0.1");
    assert_eq!(cfg.server.port, 28080);
    assert_eq!(cfg.server.hostname, None);
  }

  #[test]
  fn server_hostname_is_optional_and_configurable() {
    let raw = r#"
[server]
hostname = "  edge-node-1  "

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.server.hostname.as_deref(), Some("  edge-node-1  "));
  }

  #[test]
  fn local_serve_config_uses_defaults() {
    let root = PathBuf::from("./data");
    let cfg = Config::for_local_root(root.clone(), None).expect("local config");
    let storage = cfg.active_storage().expect("active storage");

    assert_eq!(cfg.server.host, "127.0.0.1");
    assert_eq!(cfg.server.port, 28080);
    assert!(!cfg.auth.enabled);
    assert!(!cfg.thumbnails.enabled);
    assert!(!cfg.transcoding.enabled);
    assert_eq!(cfg.storages.len(), 1);
    assert_eq!(storage.name, "local");
    assert_eq!(storage.r#type, StorageType::Local);
    assert!(storage.active);
    assert!(!storage.writeable);
    let local = storage.local.as_ref().expect("local settings");
    assert_eq!(local.root_path, root);
    assert!(local.follow_symlinks);
    assert!(local.hide_dot_entries);
    assert!(Config::for_local_root(PathBuf::new(), None).is_err());
  }

  #[test]
  fn local_serve_config_honours_port_override() {
    let cfg = Config::for_local_root(PathBuf::from("./data"), Some(9000)).expect("local config");
    assert_eq!(cfg.server.port, 9000);
    // Only the port is overridable — the host stays loopback-only.
    assert_eq!(cfg.server.host, "127.0.0.1");
    assert!(Config::for_local_root(PathBuf::from("./data"), Some(0)).is_err());
  }

  #[test]
  fn rejects_s3_without_subtable() {
    let raw = r#"
[[storages]]
name = "broken"
type = "s3"
active = true
"#;
    let cfg: Config = toml::from_str(raw).expect("syntactic parse");
    assert!(cfg.validate().is_err());
  }

  #[test]
  fn rejects_empty_storages() {
    let raw = r#"
[server]
port = 9000
"#;
    let cfg: Config = toml::from_str(raw).expect("syntactic parse");
    assert!(cfg.validate().is_err());
  }

  #[test]
  fn auth_disabled_by_default() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(!cfg.auth.enabled);
    assert!(cfg.auth.token.is_none());
  }

  #[test]
  fn feature_defaults_and_explicit_disables_are_quiet() {
    let full = Features {
      sql: true,
      lance: true,
    };
    let mut cfg: Config = toml::from_str("[sql]\n[lance]").unwrap();
    cfg.auth.enabled = true;
    assert!(cfg.feature_warning(Features::default()).is_none());
    assert!(cfg.enabled_features(full).sql);
    assert!(cfg.enabled_features(full).lance);
    cfg.sql.enabled = Some(false);
    cfg.lance.enabled = Some(false);
    assert!(cfg.feature_warning(Features::default()).is_none());
    assert!(!cfg.enabled_features(full).sql);
    assert!(!cfg.enabled_features(full).lance);
  }

  #[test]
  fn feature_warnings_recommend_a_working_command() {
    let mut cfg: Config = toml::from_str("[sql]\nenabled=true").unwrap();
    let lite = Features::default();
    let duckdb = Features {
      sql: true,
      lance: false,
    };
    let full = Features {
      sql: true,
      lance: true,
    };
    let warning = cfg.feature_warning_for_platform(lite, true).unwrap();
    assert!(warning.contains("run `uvx omni-stream-duckdb`"));
    assert!(warning.contains("pip install -U omni-stream-duckdb"));
    assert!(warning.contains("start `omni-stream-duckdb`"));
    assert!(warning.contains("auth.token"));
    assert!(!cfg.enabled_features(duckdb).sql);
    assert!(
      cfg
        .feature_warning(duckdb)
        .unwrap()
        .contains("auth.enabled")
    );
    cfg.auth.enabled = true;
    assert!(cfg.feature_warning(duckdb).is_none());
    cfg.lance.enabled = Some(true);
    for built in [lite, duckdb] {
      let warning = cfg.feature_warning_for_platform(built, true).unwrap();
      assert!(warning.contains("lance.enabled"));
      assert!(warning.contains("run `uvx omni-stream-full`"));
      assert!(warning.contains("pip install -U omni-stream-full"));
      assert!(warning.contains("--features duckdb,lance"));
      assert!(!warning.contains("auth.token"));
    }
    assert!(cfg.feature_warning(full).is_none());
  }

  #[test]
  fn unsupported_targets_recommend_other_platforms_without_local_install_commands() {
    for (section, package) in [("sql", "omni-stream-duckdb"), ("lance", "omni-stream-full")] {
      let cfg: Config = toml::from_str(&format!("[{section}]\nenabled=true")).unwrap();
      let warning = cfg
        .feature_warning_for_platform(Features::default(), false)
        .unwrap();
      assert!(warning.contains(&format!("No {package} wheel")));
      assert!(warning.contains("Linux x86_64 (glibc 2.28+) or macOS arm64"));
      assert!(warning.contains(&format!("{section}.enabled to false")));
      assert_eq!(warning.contains("auth.token"), section == "sql");
      assert!(!warning.contains("uvx") && !warning.contains("pip install"));
    }
  }

  #[test]
  fn sql_defaults_when_omitted() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.sql.enabled, None);
    assert_eq!(cfg.sql.memory_limit, "512MB");
    assert_eq!(cfg.sql.threads, 1);
    assert_eq!(cfg.sql.query_timeout_secs, 300);
    assert_eq!(cfg.sql.max_rows, 10_000);
  }

  #[test]
  fn transcoding_defaults_disabled_and_bounded() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(!cfg.transcoding.enabled);
    assert_eq!(cfg.transcoding.ffmpeg_path, "ffmpeg");
    assert_eq!(cfg.transcoding.max_concurrent, 1);
    assert_eq!(cfg.transcoding.timeout_secs, 1800);
    assert_eq!(cfg.transcoding.max_source_bytes, 2 * 1024 * 1024 * 1024);
    assert_eq!(cfg.transcoding.max_width, 1920);
    assert_eq!(cfg.transcoding.max_height, 1080);
    assert_eq!(cfg.transcoding.max_video_bitrate_kbps, 4000);
  }

  #[test]
  fn transcoding_partial_override_keeps_safe_defaults() {
    let raw = r#"
[transcoding]
enabled = true
max_concurrent = 2

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(cfg.transcoding.enabled);
    assert_eq!(cfg.transcoding.max_concurrent, 2);
    assert_eq!(cfg.transcoding.timeout_secs, 1800);
    assert_eq!(cfg.transcoding.max_video_bitrate_kbps, 4000);
  }

  #[test]
  fn transcoding_rejects_unbounded_or_empty_settings() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);

    let mut invalid = cfg.clone();
    invalid.transcoding.ffmpeg_path = "  ".into();
    assert!(invalid.validate().is_err());

    let mut invalid = cfg.clone();
    invalid.transcoding.max_concurrent = 0;
    assert!(invalid.validate().is_err());

    let mut invalid = cfg.clone();
    invalid.transcoding.timeout_secs = 0;
    assert!(invalid.validate().is_err());

    let mut invalid = cfg.clone();
    invalid.transcoding.max_source_bytes = 0;
    assert!(invalid.validate().is_err());

    let mut invalid = cfg.clone();
    invalid.transcoding.max_width = 0;
    assert!(invalid.validate().is_err());

    let mut invalid = cfg.clone();
    invalid.transcoding.max_height = 0;
    assert!(invalid.validate().is_err());

    let mut invalid = cfg;
    invalid.transcoding.max_video_bitrate_kbps = 0;
    assert!(invalid.validate().is_err());
  }

  #[test]
  fn sql_partial_override_keeps_other_defaults() {
    let raw = r#"
[sql]
enabled = false
max_rows = 500

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert_eq!(cfg.sql.enabled, Some(false));
    assert_eq!(cfg.sql.max_rows, 500);
    assert_eq!(cfg.sql.memory_limit, "512MB");
  }

  #[test]
  fn auth_enabled_requires_non_empty_token() {
    let cases = [
      r#"
[auth]
enabled = true

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#,
      r#"
[auth]
enabled = true
token = "   "

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#,
    ];
    for raw in cases {
      let cfg: Config = toml::from_str(raw).expect("syntactic");
      assert!(cfg.validate().is_err(), "should reject: {raw}");
    }
  }

  #[test]
  fn auth_enabled_with_token_validates() {
    let raw = r#"
[auth]
enabled = true
token = "secret-token"

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(cfg.auth.enabled);
    assert_eq!(cfg.auth.token.as_deref(), Some("secret-token"));
    // public_read defaults to true: enabling auth protects writes but leaves
    // reads public unless the operator opts into a full lockdown.
    assert!(cfg.auth.public_read);
  }

  #[test]
  fn auth_public_read_defaults_true_even_when_disabled() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(cfg.auth.public_read);
  }

  #[test]
  fn writeable_storage_requires_auth_enabled() {
    // A writeable storage with auth off is a misconfiguration: writes would
    // be open to anyone reaching the port.
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
writeable = true
local = { root_path = "/tmp" }
"#;
    let cfg: Config = toml::from_str(raw).expect("syntactic parse");
    assert!(cfg.validate().is_err());
  }

  #[test]
  fn writeable_storage_validates_with_auth_enabled() {
    let raw = r#"
[auth]
enabled = true
token = "secret-token"

[[storages]]
name = "x"
type = "local"
active = true
writeable = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(cfg.storages[0].writeable);
  }

  #[test]
  fn writeable_defaults_false() {
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(!cfg.storages[0].writeable);
  }

  #[test]
  fn auth_public_read_false_locks_reads() {
    let raw = r#"
[auth]
enabled = true
token = "secret-token"
public_read = false

[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "/tmp" }
"#;
    let cfg = parse(raw);
    assert!(cfg.auth.enabled);
    assert!(!cfg.auth.public_read);
  }

  #[test]
  fn debug_masks_auth_token() {
    let auth = AuthConfig {
      enabled: true,
      token: Some("very-secret-bearer-value".into()),
      public_read: true,
    };
    let dbg = format!("{auth:?}");
    assert!(!dbg.contains("very-secret-bearer-value"), "leaked: {dbg}");
    assert!(dbg.contains("REDACTED"));
  }

  #[test]
  fn startup_warns_for_legacy_keys_even_when_ignored_without_logging_secrets() {
    use std::io::Write;
    use std::sync::{Arc, Mutex};

    #[derive(Clone)]
    struct LogBuffer(Arc<Mutex<Vec<u8>>>);
    impl Write for LogBuffer {
      fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
      }
      fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
      }
    }

    for (fields, warned) in [
      ("access_key = 'legacy-secret-ak'", true),
      ("secret_key = 'legacy-secret-sk'", true),
      (
        "access_key = 'legacy-secret-ak'\nsecret_key = 'legacy-secret-sk'",
        true,
      ),
      (
        "access_key = 'legacy-secret-ak'\ncredentials = { type = 'aws_profile', profile_name = 'dev' }",
        true,
      ),
      (
        "secret_key = 'legacy-secret-sk'\ncredentials = { type = 'static', access_key = 'modern-secret-ak', secret_key = 'modern-secret-sk' }",
        true,
      ),
      (
        "credentials = { type = 'static', access_key = 'modern-secret-ak', secret_key = 'modern-secret-sk' }",
        false,
      ),
      (
        "credentials = { type = 'aws_profile', profile_name = 'dev' }",
        false,
      ),
      ("", false),
    ] {
      let cfg: Config = toml::from_str(&format!(
        "[[storages]]\nname = 'test-s3'\ntype = 's3'\n[storages.s3]\n{fields}"
      ))
      .unwrap();
      cfg.validate().unwrap();
      let buffer = LogBuffer(Arc::new(Mutex::new(Vec::new())));
      let writer = buffer.clone();
      let subscriber = tracing_subscriber::fmt()
        .without_time()
        .with_ansi(false)
        .with_max_level(tracing::Level::WARN)
        .with_writer(move || writer.clone())
        .finish();
      tracing::subscriber::with_default(subscriber, || cfg.warn_deprecated_credentials());
      let logs = String::from_utf8(buffer.0.lock().unwrap().clone()).unwrap();
      assert_eq!(logs.contains("deprecated"), warned, "{fields}: {logs}");
      if warned {
        assert!(logs.contains("WARN"));
        assert!(logs.contains("test-s3"));
        assert!(logs.contains("s3.credentials"));
        assert_eq!(logs.lines().count(), 1);
      }
      for secret in [
        "legacy-secret-ak",
        "legacy-secret-sk",
        "modern-secret-ak",
        "modern-secret-sk",
      ] {
        assert!(!logs.contains(secret), "{logs}");
      }
    }
  }

  #[test]
  fn static_credentials_new_and_legacy_are_equivalent_and_redacted() {
    let modern: S3Config = toml::from_str(
      "credentials = { type = 'static', access_key = 'new-ak-secret', secret_key = 'new-sk-secret' }"
    ).unwrap();
    let legacy: S3Config =
      toml::from_str("access_key = 'new-ak-secret'\nsecret_key = 'new-sk-secret'").unwrap();
    modern.validate_credentials().unwrap();
    assert_eq!(modern.static_credentials(), legacy.static_credentials());
    let debug = format!("{modern:?}");
    assert!(!debug.contains("new-ak-secret"));
    assert!(!debug.contains("new-sk-secret"));
    assert!(debug.contains("REDACTED"));
    let conflict = S3Config {
      access_key: Some("legacy".into()),
      ..modern
    };
    conflict.validate_credentials().unwrap();
    assert_eq!(
      conflict.static_credentials(),
      (Some("new-ak-secret"), Some("new-sk-secret"))
    );
    assert!(
      toml::from_str::<S3Config>("credentials = { type = 'static', access_key = 'ak' }").is_err()
    );
  }

  #[test]
  fn aws_profile_credentials_parse_per_storage() {
    let cfg: Config = toml::from_str(
      r#"
      [[storages]]
      name = "one"
      type = "s3"
      s3.credentials = { type = "aws_profile", profile_name = "sh01b" }
      [[storages]]
      name = "two"
      type = "s3"
      s3.credentials = { type = "aws_profile", profile_name = "production" }
    "#,
    )
    .unwrap();
    cfg.validate().unwrap();
    for (storage, expected) in cfg.storages.iter().zip(["sh01b", "production"]) {
      let credentials = &storage.s3.as_ref().unwrap().credentials;
      assert!(
        matches!(credentials, Some(S3Credentials::AwsProfile { profile_name }) if profile_name == expected)
      );
    }
    let legacy: S3Config = toml::from_str(
      "access_key = 'ak'
secret_key = 'sk'",
    )
    .unwrap();
    assert!(legacy.credentials.is_none());
    legacy.validate_credentials().unwrap();
  }

  #[test]
  fn static_credentials_reject_blank_keys_without_exposing_values() {
    for (access_key, secret_key) in [
      ("", "sensitive-secret"),
      (" \t\n", "sensitive-secret"),
      ("sensitive-access", ""),
      ("sensitive-access", " \t\n"),
      ("", ""),
    ] {
      let cfg = S3Config {
        // Explicit invalid credentials must not fall back to legacy keys.
        access_key: Some("legacy-access".into()),
        secret_key: Some("legacy-secret".into()),
        credentials: Some(S3Credentials::Static {
          access_key: access_key.into(),
          secret_key: secret_key.into(),
        }),
        ..Default::default()
      };
      let error = cfg.validate_credentials().unwrap_err().to_string();
      assert!(error.contains("must not be empty"));
      for value in [
        "sensitive-secret",
        "sensitive-access",
        "legacy-access",
        "legacy-secret",
      ] {
        assert!(
          !error.contains(value),
          "credential leaked in validation error"
        );
      }
    }

    let cfg = S3Config {
      credentials: Some(S3Credentials::Static {
        access_key: " access ".into(),
        secret_key: " secret ".into(),
      }),
      ..Default::default()
    };
    cfg.validate_credentials().unwrap();
    assert_eq!(
      cfg.static_credentials(),
      (Some(" access "), Some(" secret "))
    );
  }

  #[test]
  fn aws_profile_credentials_reject_invalid_configuration() {
    for raw in [
      "credentials = { type = 'unknown', profile_name = 'dev' }",
      "credentials = { type = 'aws_profile' }",
      "credentials = { type = 'aws_profile', profile_name = 'dev', typo = true }",
    ] {
      assert!(toml::from_str::<S3Config>(raw).is_err(), "{raw}");
    }
    for profile in ["", "   "] {
      let cfg = S3Config {
        credentials: Some(S3Credentials::AwsProfile {
          profile_name: profile.into(),
        }),
        ..Default::default()
      };
      assert!(cfg.validate_credentials().is_err());
    }
    for (access_key, secret_key) in [
      (Some("ak".into()), None),
      (None, Some("sk".into())),
      (Some("ak".into()), Some("sk".into())),
    ] {
      let cfg = S3Config {
        access_key,
        secret_key,
        credentials: Some(S3Credentials::AwsProfile {
          profile_name: "dev".into(),
        }),
        ..Default::default()
      };
      cfg.validate_credentials().unwrap();
      assert_eq!(cfg.static_credentials(), (None, None));
    }
  }

  #[test]
  fn debug_masks_s3_secrets() {
    let s3 = S3Config {
      endpoint: Some("https://example.com".into()),
      bucket: Some("b".into()),
      access_key: Some("AKIDsecret".into()),
      secret_key: Some("supersecret".into()),
      credentials: None,
      region: Some("us-east-1".into()),
      force_path_style: true,
    };
    let dbg = format!("{s3:?}");
    assert!(!dbg.contains("AKIDsecret"), "access_key leaked: {dbg}");
    assert!(!dbg.contains("supersecret"), "secret_key leaked: {dbg}");
    assert!(dbg.contains("REDACTED"));
    assert!(dbg.contains("https://example.com"));
    assert!(dbg.contains("us-east-1"));
  }

  #[test]
  fn local_root_path_expands_tilde() {
    // SAFETY: tests run single-threaded enough for HOME mutation; if this
    // becomes flaky we can switch to a serial_test guard.
    unsafe {
      env::set_var("HOME", "/home/tester");
    }
    let raw = r#"
[[storages]]
name = "x"
type = "local"
active = true
local = { root_path = "~/data/foo" }
"#;
    let cfg: Config = toml::from_str(raw).expect("parse");
    let local = cfg.storages[0].local.as_ref().expect("local");
    assert_eq!(local.root_path, PathBuf::from("/home/tester/data/foo"));
  }

  #[test]
  fn local_root_path_bare_tilde_is_home() {
    unsafe {
      env::set_var("HOME", "/home/tester");
    }
    assert_eq!(expand_tilde("~"), PathBuf::from("/home/tester"));
  }

  #[test]
  fn local_root_path_no_tilde_passthrough() {
    assert_eq!(expand_tilde("/var/data"), PathBuf::from("/var/data"));
    // Leading "~user" is not expanded (we don't resolve other users).
    assert_eq!(expand_tilde("~other/data"), PathBuf::from("~other/data"));
  }

  #[test]
  fn check_validates_example_file() {
    let cfg = Config::check(Path::new("config.example.toml")).expect("check example");
    assert!(!cfg.storages.is_empty());
  }

  #[test]
  fn check_reports_missing_file() {
    let err =
      Config::check(Path::new("/nonexistent/omni-stream/config.toml")).expect_err("should fail");
    assert!(err.to_string().contains("config file not found"), "{err}");
  }

  #[test]
  fn embedded_example_matches_on_disk() {
    let on_disk = std::fs::read_to_string("config.example.toml").expect("read example");
    assert_eq!(Config::example_template(), on_disk);
  }

  #[test]
  fn pick_active_skips_missing_candidates_when_no_env_override() {
    let cands = vec![
      ConfigCandidate {
        label: "first",
        path: PathBuf::from("/missing/a"),
      },
      ConfigCandidate {
        label: "second",
        path: PathBuf::from("/exists/b"),
      },
      ConfigCandidate {
        label: "third",
        path: PathBuf::from("/exists/c"),
      },
    ];
    let exists = |p: &Path| p.starts_with("/exists");
    assert_eq!(
      pick_active(&cands, false, exists),
      Some(PathBuf::from("/exists/b")),
      "first existing candidate wins",
    );
  }

  #[test]
  fn pick_active_returns_none_when_nothing_exists() {
    let cands = vec![ConfigCandidate {
      label: "only",
      path: PathBuf::from("/m/a"),
    }];
    assert_eq!(pick_active(&cands, false, |_| false), None);
  }

  #[test]
  fn pick_active_honors_omni_config_even_when_missing() {
    let cands = vec![
      ConfigCandidate {
        label: "$OMNI_CONFIG",
        path: PathBuf::from("/missing-but-explicit"),
      },
      ConfigCandidate {
        label: "fallback",
        path: PathBuf::from("/exists/fallback"),
      },
    ];
    let exists = |p: &Path| p == Path::new("/exists/fallback");
    assert_eq!(
      pick_active(&cands, true, exists),
      Some(PathBuf::from("/missing-but-explicit")),
      "OMNI_CONFIG must not silently fall through — typos surface clearly",
    );
  }

  #[test]
  fn pick_active_empty_candidates_returns_none() {
    assert_eq!(pick_active(&[], false, |_| true), None);
    assert_eq!(pick_active(&[], true, |_| true), None);
  }

  #[test]
  fn candidates_always_include_cwd_fallback() {
    let cands = Config::candidates();
    assert!(!cands.is_empty(), "candidates must never be empty");
    assert!(
      cands.iter().any(|c| c.path == Path::new("config.toml")),
      "cwd fallback ./config.toml must be present: {cands:?}",
    );
  }

  #[test]
  fn storage_type_serializes_as_lowercase() {
    let raw = r#"
[[storages]]
name = "x"
type = "s3"
active = true
s3 = { bucket = "b" }
"#;
    let cfg: Config = toml::from_str(raw).expect("parse");
    assert_eq!(cfg.storages[0].r#type, StorageType::S3);
  }

  #[test]
  fn s3_fixed_bucket_treats_star_and_empty_as_none() {
    // None, "", whitespace-only, and the "*" sentinel all collapse to
    // multi-bucket mode. Trim first so " * " also counts as the sentinel —
    // copy-paste from docs shouldn't accidentally pin to a literal " * ".
    for raw in [None, Some(""), Some("   "), Some("*"), Some(" * ")] {
      let cfg = S3Config {
        bucket: raw.map(str::to_string),
        ..S3Config::default()
      };
      assert_eq!(
        cfg.fixed_bucket(),
        None,
        "expected multi-bucket for bucket={raw:?}"
      );
    }
  }

  #[test]
  fn s3_fixed_bucket_returns_value_when_set() {
    let cfg = S3Config {
      bucket: Some("my-bucket".into()),
      ..S3Config::default()
    };
    assert_eq!(cfg.fixed_bucket(), Some("my-bucket"));
    // Trim surrounding whitespace so a stray newline doesn't silently change
    // the bucket name the AWS SDK sees.
    let cfg = S3Config {
      bucket: Some("  my-bucket  ".into()),
      ..S3Config::default()
    };
    assert_eq!(cfg.fixed_bucket(), Some("my-bucket"));
  }

  #[test]
  fn validate_accepts_s3_without_bucket() {
    let raw = r#"
[[storages]]
name = "all"
type = "s3"
active = true
s3 = { endpoint = "http://localhost:9000" }
"#;
    let cfg = parse(raw);
    let s3 = cfg.storages[0].s3.as_ref().expect("s3");
    assert_eq!(s3.fixed_bucket(), None);
  }

  #[test]
  fn validate_accepts_s3_with_star_bucket() {
    let raw = r#"
[[storages]]
name = "all"
type = "s3"
active = true
s3 = { bucket = "*", endpoint = "http://localhost:9000" }
"#;
    let cfg = parse(raw);
    let s3 = cfg.storages[0].s3.as_ref().expect("s3");
    assert_eq!(s3.fixed_bucket(), None);
  }

  #[test]
  fn validate_rejects_bucket_with_slash() {
    // A '/' in the bucket name almost certainly means the operator pasted a
    // bucket/prefix path. Surface that as a config error rather than letting
    // every S3 call return a 400 from the gateway.
    let raw = r#"
[[storages]]
name = "broken"
type = "s3"
active = true
s3 = { bucket = "my-bucket/prefix" }
"#;
    let cfg: Config = toml::from_str(raw).expect("syntactic parse");
    assert!(cfg.validate().is_err());
  }
}
