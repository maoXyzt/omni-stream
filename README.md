# OmniStream

[中文](README-zh.md) · **English** · [Downloads](https://github.com/maoXyzt/omni-stream/releases/latest) · [DeepWiki](https://deepwiki.com/maoXyzt/omni-stream)

Browse local directories and S3-compatible storage in your browser. OmniStream includes a web interface where you can switch between storage locations, find files, and preview images, videos, code, datasets, and 3D models.

## Quick start

Have [uv](https://docs.astral.sh/uv/) installed? Open a terminal in a directory you're comfortable sharing and run this command. The dot (`.`) means the current directory.

```bash
uvx omni-stream serve .
```

Open **[http://127.0.0.1:28080/](http://127.0.0.1:28080/)** and click a filename to preview it on the right. Keep the terminal open. Press `Ctrl+C` to stop the server.

- This mode is read-only, listens on the loopback interface, and needs no config file. Avoid directories containing private files.
- To use another directory or port, try `uvx omni-stream serve ./data -p 9000`. Make sure the folder exists, then open [port 9000](http://127.0.0.1:9000/).
- If you installed `omni-stream`, omit `uvx`. If you downloaded an archive, run `./omni-stream serve /path/to/data` from the extracted directory, replacing the path with your own.

![File browser with an interactive 3D terrain preview](docs/images/terrain.png)

## What can I preview?

| Task | What to do |
| --- | --- |
| Browse images and videos | Switch to grid view. Video supports range requests and optional FFmpeg playback. |
| Read text and code | Click a JSON, Markdown, or source file for syntax highlighting. [HTML preview](docs/html_preview.md) switches between source and rendered content. |
| Inspect tables and datasets | Open Parquet, CSV, or TSV files as tables. Click **Browse as cards** to [customize the layout of each row](docs/parquet_rows_view_user_guide.md). |
| Analyze data | Install the relevant plugin to [select Lance columns](docs/lance_preview.md), or enable authentication and [use DuckDB to query Parquet and convert CSV or JSONL](docs/edit_features_guide.md). |
| Explore models and point clouds | Rotate and zoom GLB, GLTF, OBJ, PLY, STL, PCD, and FBX files, or inspect NPY / NPZ arrays and sampled point clouds. |
| Inspect model weights | [Safetensors preview](docs/safetensors_preview.md) reads only the header to show tensor names, shapes, types, and sizes. |

[File browser screenshot](docs/images/files.png) · [Card editor screenshot](docs/images/rows.png)

## Choose an installation method

| Use case | Command or download |
| --- | --- |
| Run once without a permanent install | `uvx omni-stream serve .` |
| Install in a Python environment (Python 3.8+) | `python -m pip install omni-stream` |
| Run without Python | [Download the archive for your platform](https://github.com/maoXyzt/omni-stream/releases/latest) and keep any plugins next to the extracted executable |
| Already using [cargo-binstall](https://github.com/cargo-bins/cargo-binstall) | `cargo binstall omni-stream` |
| Compile the core server with Rust 1.91+ | `cargo install omni-stream` |

Prebuilt packages target Linux x86_64 (GNU / musl) and Apple silicon Macs. There is no native Windows prebuilt package. Plugin wheels support Linux x86_64 (glibc 2.28+) and macOS arm64.

**Need SQL or Lance?** Check `omni-stream --help` first. If it lists `plugin`, use the commands below. For v0.17.0, see the [versioned instructions](https://github.com/maoXyzt/omni-stream/blob/v0.17.0/README.md). That version bundles features at build time.

| Feature | Command for plugin-based builds |
| --- | --- |
| Preview Lance without a permanent install | `uvx --from 'omni-stream[lance]' omni-stream serve .` |
| Install DuckDB | `python -m pip install 'omni-stream[duckdb]'` |
| Install both plugins or upgrade from a bundled build | `python -m pip install --upgrade 'omni-stream[full]'` |

Restart the server after installation. SQL also requires authentication. See [plugin installation, updates, and troubleshooting](docs/plugins.md).

## Switch to a persistent configuration

`serve` uses built-in defaults and ignores storage and authentication settings in `config.toml`. For multiple directories, object storage, or access control, run `omni-stream` without `serve`.

### Local directory

The examples below assume you installed the CLI. Create a `data` directory and put a sample file in it. Next to `data`, save the following as `config.toml`.

```toml
[[storages]]
name = "local"
type = "local"
local = { root_path = "./data" }
```

Run these commands from the same working directory on macOS or Linux. `config check` validates the file. The second command starts OmniStream with that exact file.

```bash
omni-stream config check ./config.toml
OMNI_CONFIG="$PWD/config.toml" omni-stream
```

Open the [local page](http://127.0.0.1:28080/) again. You should see the `local` storage and your sample file. For a commented [configuration template](config.example.toml), run `omni-stream config init`.

Local storage reserves the `.omni-convert-` prefix for conversion staging, regardless of case. The file API hides these entries and blocks access through symlinks even with `hide_dot_entries = false`.

DuckDB creates a private directory for each task under the system temporary directory. To change the parent directory, edit `[sql]` and set `temp_directory` to a local path writable by the service account.

### Add S3 or MinIO

If you have a `default` AWS profile, append this block to the same file. Replace the bucket and region, restart the service, and choose `archive` in the upper left.

```toml
[[storages]]
name = "archive"
type = "s3"
[storages.s3]
bucket = "my-bucket"
region = "us-east-1"
credentials = { type = "aws_profile", profile_name = "default" }
```

For MinIO or another compatible service, follow the [configuration guide](docs/configuration.md) to set the `endpoint` and credentials. It also covers multiple buckets, environment variables, thumbnails, and video transcoding.

### Restrict access

The default server requires no token. Turning on `auth.enabled` alone leaves browsing, downloads, and enabled SQL queries public. To protect reads, add the following section, **replace the placeholder with a random token you keep private**, and restart. Edit an existing `[auth]` section in place.

```toml
[auth]
enabled = true
public_read = false
token = "REPLACE_WITH_A_RANDOM_TOKEN"
```

Enter the same token when the browser prompts you. Before allowing remote access, follow the [deployment and permissions guide](docs/deployment.md) to verify that anonymous requests return `401`.

## FAQ

| Question | What to check |
| --- | --- |
| Command missing or page won't load? | Try `uvx omni-stream --version`, keep the server running, and open the address in the terminal. If the port is busy, try `serve . -p 9000`. |
| Config changes have no effect? | Omit `serve`, check the active file with `omni-stream config list`, and restart. |
| Missing files? | Check the selected storage and working directory. Dot-prefixed entries are hidden by default. For S3 `403` errors, check `s3:ListBucket` and `s3:GetObject`. |
| Can't edit a file? | File changes require authentication and `writeable = true` on that storage. See the [editing guide](docs/edit_features_guide.md). |
| Missing SQL or Lance previews? | On plugin-based builds, check plugin paths with `omni-stream plugin list`, then open `/api/server` and inspect `sql_enabled` and `lance_enabled`. |
| A video downloads but won't play? | The browser may lack the codec. Configure FFmpeg to offer **Try compatible playback**. |

## Further reading

[HTTP API and errors](docs/http_api.md) · [Development](docs/development_guide.md) · [Architecture](docs/design.md) · [Release process](docs/how_to_release.md) (guides in Chinese)

Available under [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
