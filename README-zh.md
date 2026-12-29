# OmniStream

[![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/maoXyzt/omni-stream)

**中文** · [English](README.md)

**单二进制的流式文件浏览与预览服务**——把任意本地目录或 S3 兼容对象存储
（MinIO / OSS / Ceph / R2 等）一键暴露为可浏览、可预览的 HTTP 服务。后端基于
`axum + tokio + aws-sdk-s3`，通过 `StorageBackend` trait 统一抽象多种存储
后端；内嵌 React SPA 前端，启动后浏览器打开 `http://<host>:<port>/` 就能浏览
目录、按需加载缩略图、就地预览文件。预览支持：

- **图片** —— png / jpg / gif / webp / avif / bmp / svg / ico
- **视频** —— mp4 / webm / mov / mkv / m4v / ogv，按 `Range` 流式拖拽；可选用户主动触发的 FFmpeg 兼容播放，处理浏览器不支持的编码
- **文本 / 代码** —— 按扩展名做语法高亮：json / yaml / toml / md /
  rs / ts / py / go / sql / shell / proto 等
- **表格数据** —— Parquet（hyparquet 纯 JS 解码，可切换内嵌 **DuckDB SQL 查询 tab**）/ CSV / TSV；
  另支持 Rows View 卡片渲染（详见 [docs/parquet_rows_view_user_guide.md](docs/parquet_rows_view_user_guide.md)）
- **3D 模型** —— glb / gltf / obj / ply / stl / pcd / fbx，支持轨道旋转、网格和坐标轴
  （FBX 外部纹理需嵌入文件；GLTF sidecar 从同一存储加载）
- **NumPy 数组** —— npy / npz 元数据，以及抽样 `(N, 3)` / `(N, 6)` 点云渲染
- **Lance 数据集** —— 可浏览数据集目录、预览当前快照，或打开单个 Lance v2 数据文件查看物理行。用法与限制见 [Lance 数据集与数据文件预览](docs/lance_preview.md)。
- **Safetensors 权重** —— 只读取 Header 展示 Tensor key / shape / dtype，并估算元素数量和存储体积；预览不会下载大块权重数据
- **其它格式** —— 通用 fallback：图标 + 元信息 + 浏览器内置 viewer

> 预览 S3 / S3-兼容存储上的文件时，所配 access key 必须有 **`s3:GetObject`**
> （文件预览 / 下载 / HEAD）和 **`s3:ListBucket`**（目录浏览 / 缩略图列表）
> 权限——少一项对应操作就 403。如果省略 `s3.bucket` 走多 bucket 模式
> （见下文），还需要 **`s3:ListAllMyBuckets`** 才能在根目录列出所有 bucket。
> 写操作（`/api/convert` 转 Parquet）还需要 **`s3:PutObject`** 权限。
> 本地文件系统后端无此要求，但只能访问 `local.root_path` 配置的根目录。

---

## 1. 安装

| 方式 | 用途 | 命令 |
| --- | --- | --- |
| uvx（推荐） | 一次性运行预编译 wheel，无需 Rust 工具链 | `uvx omni-stream --help` |
| pip | 持久安装 Python wheel | `pip install omni-stream` |
| [cargo-binstall](https://github.com/cargo-bins/cargo-binstall) | 预编译二进制 | `cargo binstall omni-stream` |
| Cargo | 从源码编译（需要 Rust 1.91+） | `cargo install omni-stream` |
| GitHub Releases | 手动下载二进制 | [最新版本](https://github.com/maoXyzt/omni-stream/releases/latest) |

如使用 `uv`，请参阅[官方文档](https://docs.astral.sh/uv/)。

> 源码构建、前后端开发和发版说明见
> [docs/development_guide.md](docs/development_guide.md) 与
> [docs/how_to_release.md](docs/how_to_release.md)。

### 可选插件

**从内置引擎的旧版 wheel 升级时**，在支持的平台上执行 `pip install --upgrade 'omni-stream[full]'` 或 `uvx --from 'omni-stream[full]' omni-stream` 即可保留两项能力。直接执行 `pip install --upgrade omni-stream` 只安装核心包。原有 SQL 配置仍然生效。

基础 wheel 只包含服务端。SQL 查询与格式转换需要 DuckDB，数据集预览需要 Lance，`full` 同时安装两者。插件 wheel 支持 Linux x86_64（glibc 2.28+）和 macOS arm64。GitHub Release 压缩包将可用插件和主程序放在同一目录。

```bash
uvx --from 'omni-stream[duckdb]' omni-stream
uvx --from 'omni-stream[lance]' omni-stream
pip install 'omni-stream[full]'
omni-stream plugin list
omni-stream plugin install duckdb
omni-stream plugin update duckdb
omni-stream plugin uninstall duckdb
```

选择一种安装方式即可。插件管理命令依赖 `uv`，仅管理用户插件目录。通过 pip 安装的插件请用 `pip uninstall omni-stream-plugin-duckdb` 或 `pip uninstall omni-stream-plugin-lance` 卸载。变更后重启服务。

服务启动时优先查找主程序同目录，再查找用户插件目录。设置绝对路径 `OMNI_PLUGIN_DIR` 后只查找该目录。请只使用可信目录，插件以服务用户身份运行，并按需接收存储凭据。每次请求启动独立进程，服务不会自动安装插件。

省略 `sql.enabled` 和 `lance.enabled` 时使用已安装插件。设为 `false` 可禁用，设为 `true` 时插件缺失会在启动时发出警告。SQL 还需开启鉴权。

## 2. 配置

如果设置了 `$OMNI_CONFIG`，OmniStream 会固定使用该路径，即使文件不存在也不会
回退。未设置时，按以下顺序使用第一个存在的配置文件：

1. `$XDG_CONFIG_HOME/omni-stream/config.toml`
2. `directories::ProjectDirs` 平台默认（macOS：`~/Library/Application Support/omni-stream/`；Linux：`~/.config/omni-stream/`）
3. `./config.toml`（当前目录）

仓库根目录有 `config.example.toml` 可作模板。最小可用配置：

```toml
[server]
host = "127.0.0.1"
port = 28080

[[storages]]
name = "local-data"
type = "local"
active = true
local = { root_path = "/var/lib/omni-stream" }
```

或 S3 / S3-兼容（MinIO / OSS）：

```toml
[[storages]]
name = "production-s3"
type = "s3"
active = true
[storages.s3]
endpoint = "http://minio.local:9000"
bucket = "data"
credentials = { type = "static", access_key = "...", secret_key = "..." }
```

复用用户 AWS profile 作为验证凭据时:

```toml
[[storages]]
name = "profile-s3"
type = "s3"
[storages.s3]
bucket = "my-bucket"
region = "ap-southeast-1"
credentials = { type = "aws_profile", profile_name = "sh01b" }
```

文件操作和 SQL 查询均从 AWS 共享配置与凭据文件（通常为 `~/.aws/config`
和 `~/.aws/credentials`）加载指定 profile。不同存储可以选择不同 profile。

SQL 查询还要求 DuckDB 当前使用的 `config` 凭据链能在 AWS config 文件
（`AWS_CONFIG_FILE`，默认 `~/.aws/config`）中找到对应的 `[profile <name>]` 段，
例如 `[profile sh01b]` 中配置 `region = ap-southeast-1`。
仅在 credentials 文件中定义 profile 可以用于文件操作，但不足以支持 SQL 查询。
默认 profile 在 config 文件中使用 `[default]` 段。

Rust AWS SDK 支持文件操作使用 SSO 和 `credential_process` profile，
但当前 SQL 凭据链不支持这两种来源。带 `role_arn` 的 profile 由 DuckDB 的
`config` 凭据链处理，无需额外添加 `sts` 链条目。
详见[配置模块设计](docs/configuration_module_design.md)。

local 后端可选 `follow_symlinks`（默认 `true`；`false` 时符号链接作为条目出现但读取返回 Forbidden，且该 storage 完全拒绝 DuckDB/SQL 功能）：

```toml
[[storages]]
name = "local-data"
type = "local"
active = true
local = { root_path = "/var/lib/omni-stream", follow_symlinks = false }  # 默认 true
```

本地存储默认隐藏名称以 `.` 开头的文件和目录。通过文件 API 访问 `.env` 或
`.git/config` 等路径时会返回 HTTP 404。要显示和访问这些条目，
在 `[storages.local]` 下设置 `hide_dot_entries = false`，或将其加到上方的
内联 `local` 表中。
升级时，请将 `hide_dot_directories` 改名为 `hide_dot_entries` 并保留原值。
如果配置中只有旧键，服务会采用默认值 `true`。

这条规则检查请求路径中的名称。启用 `follow_symlinks = true` 时，如果存在符号链接
`notes.txt -> .env`，请求 `notes.txt` 就能读取 `.env`。指向点号目录的链接同理。
DuckDB 查询和转换沿用现有访问规则。

本地存储保留 `.omni-convert-` 前缀（不区分大小写）用于转换暂存。
即使设置了 `hide_dot_entries = false`，文件 API 也会隐藏这些条目，并拒绝通过符号链接访问。

每个 DuckDB 任务默认直接在系统临时目录下创建独立的私有目录。
如需更改位置，请将 `[sql]` 下的 `temp_directory` 设为服务账号可写的本地目录。

> 显式 `s3.region` 优先；未配置时，`aws_profile` 凭据会继承所选 profile 的 region。
> profile 未提供 region 时默认 `us-east-1`，对 MinIO / LocalStack / AWS us-east-1 桶都
> 够用，可以省略。**只在两种情况下需要显式配置**：(1) 目标 AWS 桶的区域与
> 继承或默认的区域不同——SigV4 必须用桶实际所在的 region，否则 AWS 返回
> `AuthorizationHeaderMalformed`；(2) 网关对 region 有严格校验（大部分网
> 关都不校验）。
> `s3.force_path_style` 默认 `true`（MinIO 等自托管网关必须用 true）；部分
> AOSS/OSS 等虚拟主机风格的网关需设为 `false`。

`s3.bucket` 是可选字段。**省略它（或显式写成 `"*"`）会进入多 bucket 模式**：
访问该 storage 的根目录时后端发起 `ListBuckets`，凭据可见的每个 bucket 都
会作为一个顶层目录展示，点进去再按常规 prefix 列表浏览。需要凭据具备
`s3:ListAllMyBuckets` 权限，配置如：

```toml
[[storages]]
name = "all-prod-s3"
type = "s3"
[storages.s3]
endpoint = "http://minio.local:9000"
credentials = { type = "static", access_key = "...", secret_key = "..." }
```

> 多个 `[[storages]]` 表项可同时存在；启动时挑 `active = true` 的那一个，没配 active 就用第一个。
> 前端页面上也可以切换。

**环境变量覆盖**（前缀 `OMNI_`，分隔符 `_`）：

| 变量 | 作用 |
| --- | --- |
| `OMNI_SERVER_HOST` | 覆盖 `server.host` |
| `OMNI_SERVER_PORT` | 覆盖 `server.port` |
| `OMNI_SERVER_HOSTNAME` | 覆盖 `server.hostname`（前端展示名称；未配置时使用系统 hostname） |
| `OMNI_AUTH_ENABLED` | 覆盖 `auth.enabled`（`true` / `false`） |
| `OMNI_AUTH_TOKEN` | 覆盖 `auth.token`（建议把 secret 放这里而不是配置文件） |
| `OMNI_AUTH_PUBLIC_READ` | 覆盖 `auth.public_read`（`true` / `false`） |
| `OMNI_TRANSCODING_ENABLED` | 覆盖 `transcoding.enabled`（`true` / `false`） |
| `OMNI_CONFIG` | 强制使用某个绝对路径的 `config.toml` |
| `RUST_LOG` | tracing 过滤，例如 `info,tower_http=debug,aws=info` |

### 鉴权（可选）

默认状态下 API 是完全开放的——只适合局域网信任环境。如果要开启 Bearer token 鉴权，在配置文件中添加：

```toml
[auth]
enabled = true
token = "any-long-random-string"
```

或者只用环境变量（不把 secret 放进配置文件）：

```bash
OMNI_AUTH_ENABLED=true OMNI_AUTH_TOKEN=$(openssl rand -hex 32) ./omni-stream
```

启用后，**默认行为是读写分离**（`public_read = true`，默认值）：

- **浏览 / 预览 / 下载**（`/api/list`、`/api/stat`、`/api/proxy`、`/api/transcode`、`/api/thumb`、`/raw`）保持开放，无需 token。
- **写操作**（`/api/convert` 转 Parquet）始终需要 `Authorization: Bearer <token>`。
- **SQL 查询**（`/api/query`）归入读组，默认也无需 token；但端点本身只在 `auth.enabled = true` 时才激活（不支持完全开放 API）。
- 前端：写操作收到 `401` 时会弹出 token 输入框，存到 `localStorage` 后自动重试；
  工具栏另有 **Auth Token** 按钮，可在发起写操作前提前输入 token。

如需**全锁定**（读操作也要 token），在配置中加 `public_read = false`：

```toml
[auth]
enabled = true
token = "any-long-random-string"
public_read = false   # 每个 API 请求都要带 token
```

> **注意**：`/raw` 文件挂载依赖 Bearer header 鉴权。浏览器导航和自动加载的子资源
> 无法附加该 header；程序发起的 fetch / XHR 只有显式设置 `Authorization` 才能附加。
> 因此浏览器直接打开的 `/raw` 仪表盘在 `public_read = false`（全锁定）模式下实际
> 不可用。默认的 `public_read = true` 模式下 `/raw` 正常工作。

嵌入的前端 SPA（`/`、`/assets/*`）始终开放。TLS 自行用 nginx / caddy 等反代解决。

### 缩略图（可选）

默认关闭；开启后网格视图将用 WebP 缩略图代替原图预览，可大幅减少流量：

```toml
[thumbnails]
enabled = true
# cache_path = "~/.cache/omni-stream/thumbs"  # 默认；可自定义缓存目录
# quality = 70        # WebP 质量 1-100，默认 70
# max_cache_bytes = 1073741824  # 默认 1 GiB
```

完整选项见 `config.example.toml` 的 `[thumbnails]` 段。

### 视频兼容播放

浏览器无法解码 MP4 或 MOV 容器中的所有编码。原生播放失败时，前端仍会给出清晰的
下载操作。设置 `[transcoding] enabled = true` 后，OmniStream 会探测带 `libx264`
和 `aac` 编码器的 FFmpeg，并提供用户主动触发的兼容播放。该能力默认关闭，因为
转码会消耗 CPU 和临时磁盘空间。探测失败时服务仍会启动并记录 warning，视频错误提示
也会说明服务端兼容播放当前不可用。

```toml
[transcoding]
enabled = true # 显式开启；默认关闭
# ffmpeg_path = "ffmpeg"
# max_concurrent = 1
# timeout_secs = 1800
# max_source_bytes = 2147483648  # 默认 2 GiB
# max_width = 1920
# max_height = 1080
# max_video_bitrate_kbps = 4000
```

服务端通过 `StorageBackend` 读取原始流，管道输入 FFmpeg，再从 stdout 流式返回
H.264/AAC fragmented MP4。它不会创建或保留转码成品文件，也不会把完整视频缓冲
到内存。若输入文件的元数据必须随机读取，FFmpeg 可能在系统临时目录使用临时输入
seek cache；FFmpeg 退出时会删除它。
超过 `max_source_bytes`（或无法确认长度）的输入会在 FFmpeg 启动前被拒绝；请按系统
临时磁盘容量设置该上限。

转码不会自动启动：只有原生解码失败且用户点击 **Try compatible playback** 后才运行。
设置 `transcoding.enabled = false` 可关闭该能力（默认已关闭）。默认全局只允许一个进程，超出的请求
立即返回 HTTP 429；每个进程都有超时限制并只使用一个编码线程，浏览器断开时也会
停止。实时输出不支持拖动定位。编码会消耗 CPU，只应暴露在资源合适的主机或可信访问
控制之后。鉴权关闭或 `auth.public_read = true` 时，读组端点（包括转码）对匿名用户开放；
面向公网部署前，建议先在反向代理增加鉴权或限流，再开启该能力。

全部选项见 `config.example.toml` 的 `[transcoding]` 段。

### SQL 查询与格式转换

安装 DuckDB 插件并设置 `auth.enabled = true` 后，可在 `[sql]` 段调整 DuckDB 行为。

```toml
[sql]
# enabled = true            # 插件缺失时警告
# memory_limit = "512MB"    # 默认；每个查询连接的 DuckDB 内存上限
# threads = 1               # 默认；每个查询连接的 DuckDB 线程数；调大可提升吞吐但增加峰值内存
# query_timeout_secs = 300    # 默认（5 分钟）；交互式 SELECT 超时返回 408
# convert_timeout_secs = 1800 # 默认（30 分钟）；后台 JSONL/CSV→Parquet 转换超时
# max_rows = 10000            # 默认；结果超出此数时截断（truncated = true）
```

前置条件与具体用法（Parquet SQL tab、格式转换按钮）详见 [docs/edit_features_guide.md](docs/edit_features_guide.md)。

### 配置文件 CLI

不想手动复制 `config.example.toml` 的话，二进制自带三个 `config` 子命令：

```bash
# 按优先级列出所有候选位置，并标出当前命中的那一份
omni-stream config list

# 把内嵌的 config.example.toml 写到候选位置之一（交互式选择，含「自定义路径」选项）
omni-stream config init

# 解析 + 校验。缺字段 / 类型错 / storages 为空都会指出来。
# 不带路径就检查当前命中那份；也可以显式传一个文件路径。
omni-stream config check
omni-stream config check ./my-config.toml
```

`config init` 写出的模板就是仓库里的 `config.example.toml`，已嵌入二进制，
不依赖外部文件。

## 3. 启动

走 `cargo install` 装的话，`omni-stream` 已经在 `$PATH` 里，直接：

```bash
# 零配置 serve 一个本地目录
omni-stream serve ./data

# 同上，但监听指定端口
omni-stream serve ./data -p 9000

# 用 §2 查找顺序里命中的 config.toml
omni-stream

# 或显式指定一份
OMNI_CONFIG=/etc/omni-stream/config.toml omni-stream

# 或显式指定端口
OMNI_SERVER_PORT=8081 omni-stream

# 调试时打开请求日志
RUST_LOG=info,tower_http=debug omni-stream
```

`omni-stream serve <location>` 监听 `127.0.0.1:28080`，使用只读本地后端和内置
默认值，不读取 `config.toml` 或 `OMNI_*` 配置变量。唯一可覆盖的是端口
（`-p` / `--port <PORT>`）。该零配置命令不会启用视频兼容转码；需要 FFmpeg
兼容播放时，请使用配置文件并设置 `[transcoding] enabled = true`。需要非回环地址、鉴权或其他存储后端时，继续使用原有的
`omni-stream` 启动方式。

GitHub Releases 下载的 tarball 解压后没自动入 `$PATH`，要么 `./omni-stream` 当前目录跑，要么自己挪到 `/usr/local/bin/` 之类的目录。

启动后浏览器打开 `http://<host>:<port>/` 即是嵌入的前端 SPA。`Ctrl-C` /
SIGTERM 触发优雅关停（`axum::serve` + `with_graceful_shutdown`）。

## 4. HTTP API

内嵌 SPA 使用以下接口，也可以直接用 `curl` 或其他客户端调用：

- `GET /api/server` / `GET /api/storages` —— 服务器信息与存储列表
- `GET /api/list?prefix=&page_token=&skip_pages=` —— 浏览目录
- `GET /api/stat/{*key}` —— 获取文件元信息
- `GET /api/proxy/{*key}` —— 支持 `Range` 的文件流式读取
- `GET /api/transcode/{*key}` —— 可选的用户主动触发 H.264/AAC 兼容流
- `GET /api/thumb/{*key}` —— 按需生成 WebP 缩略图
- `POST /api/query` —— DuckDB 只读 SQL（需要 DuckDB 插件）
- `POST /api/convert` —— JSONL / NDJSON / TSV / CSV → Parquet 转换
- `GET /raw/{storage}` / `GET /raw/{storage}/{*path}` —— 可导航文件挂载
- 嵌入式 SPA fallback —— 非 API 路径回落到 `index.html`

接口前置条件与 SQL / 转换完整用法见 [docs/edit_features_guide.md](docs/edit_features_guide.md)。

## 5. HTTP 错误码语义

| 触发 | HTTP | AppError |
| --- | --- | --- |
| 鉴权开启但未带 / token 错误 | 401 | （middleware，不走 AppError） |
| 文件不存在 | 404 | `NotFound` |
| 凭据无 GetObject 权限 / S3 AccessDenied | 403 | `ObjectReadForbidden`（`code = OBJECT_READ_FORBIDDEN`） |
| 越界 / 非法 Range | 416 | `InvalidRange` |
| 路径含 `..` 等越权片段 / 把目录当文件请求 | 400 | `InvalidPath` / `Unsupported` |
| SQL 执行报错 / 被只读校验拒绝（duckdb） | 400 | `Query` / `QueryRejected` |
| convert 目标已存在且未带 `overwrite=true`（duckdb） | 409 | `Conflict` |
| 视频转码器达到并发上限 | 429 | `Busy` |
| SQL 查询超时（duckdb，`query_timeout_secs`） | 408 | `QueryTimeout` |
| storage 配置存在但启动初始化失败 | 503 | `StorageInvalid` |
| 其它 IO / SDK / 网络错误 | 500 | `Io` / `Backend` |

大多数错误体是 `{"error": "...", "message": "..."}` JSON。对象读取被拒绝时使用结构化的 `ObjectReadForbidden`：`{"error": "...", "code": "OBJECT_READ_FORBIDDEN", "message": "...", "hint": "..."}`。
