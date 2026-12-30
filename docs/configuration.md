# 配置本地目录和对象存储

只想在本机临时浏览目录？在该目录运行 `uvx omni-stream serve .` 即可。以下示例使用已安装的 `omni-stream`，不加 `serve`。

## 第一次使用配置文件

在终端进入工作目录，准备一个只放示例文件的目录，然后生成模板。

```bash
mkdir -p data
omni-stream config init
```

按提示选择保存位置。若选择了自定义路径，请先把下面的示例路径替换为刚创建的文件的绝对路径，在当前终端中执行。使用默认位置可跳过这一步。

```bash
export OMNI_CONFIG="/absolute/path/to/config.toml"
```

在同一终端确认当前使用的配置文件：

```bash
omni-stream config list
```

打开标有 `[active]` 的文件，确认 `root_path` 指向想浏览的目录。模板的 `./data` 相对于**启动进程时的工作目录**。长期运行请改为已存在的绝对路径。模板中 S3 示例默认注释。

```bash
omni-stream config check
omni-stream
```

打开 [本机页面](http://127.0.0.1:28080/)，应能看到 `local-data`。使用自定义路径时，在新终端中需要重新设置 `OMNI_CONFIG`。

`config check` 只检查文件本身，不合并环境变量或测试远端连接。若令牌只在环境变量里提供，单独校验启用了鉴权的文件会提示缺少令牌。

## 配置文件查找顺序

`OMNI_CONFIG` 非空时只使用指定路径。否则按顺序查找第一份存在的文件，不合并多份 TOML。

1. `$XDG_CONFIG_HOME/omni-stream/config.toml`。未设置或为空时尝试 `$HOME/.config/omni-stream/config.toml`。
2. 系统配置目录中的 `config.toml`，用 `omni-stream config list` 确认实际路径。
3. 当前工作目录的 `./config.toml`。

## 本地存储

本地目录默认跟随符号链接。如需禁止跟随，可按下例设置。此时符号链接仍会出现在列表中，但读取返回 403，且该存储无法使用 DuckDB。

```toml
[[storages]]
name = "local-data"
type = "local"
active = true
local = { root_path = "./data", follow_symlinks = false }  # 默认 true
```

本地存储默认隐藏名称以 `.` 开头的文件和目录。通过文件 API 访问 `.env` 或
`.git/config` 等路径时会返回 HTTP 404。要显示和访问这些条目，
在 `[storages.local]` 下设置 `hide_dot_entries = false`，或将其加到上方的
内联 `local` 表中。

这条规则检查请求路径中的名称。启用 `follow_symlinks = true` 时，如果存在符号链接
`notes.txt -> .env`，请求 `notes.txt` 就能读取 `.env`。指向点号目录的链接同理。
DuckDB 查询和转换沿用现有访问规则。

本地存储保留 `.omni-convert-` 前缀（不区分大小写）用于转换暂存。即使允许显示点文件，文件 API 也会隐藏这些条目，并拒绝通过符号链接访问。

在 Unix 系统上，上传、移动和转换会在目标目录中共用一个持久保留的 `.omni-convert-lock` 文件。服务账号需要能读取该文件，无需列出目标目录。多个实例共用存储时，所有实例都应使用相同的加锁规则。服务运行期间请勿删除或替换该文件。

## S3、MinIO 和多存储

可以只保留一个 S3 存储，也可以在本地配置末尾追加下面的块。每个存储使用不同的 `name`。把示例地址、桶名和凭据换成自己的值，不要提交真实密钥。

| 操作 | 所需的 S3 权限 |
| --- | --- |
| 列出桶内目录 | `s3:ListBucket` |
| 预览、下载或获取对象元数据 | `s3:GetObject` |
| 多桶模式下列出所有桶 | `s3:ListAllMyBuckets` |
| 新建文件（`overwrite=false`）或写入转换结果 | `s3:PutObject`、`s3:GetObject`、`s3:ListBucket` |
| 直接覆盖上传（`overwrite=true`，不含转换） | `s3:PutObject` |
| 删除对象 | `s3:DeleteObject` |

新建文件和格式转换前，服务会先检查目标对象是否存在。转换即使允许覆盖也会检查。对于 Amazon S3 通用存储桶，检查对象需要 `s3:GetObject`。若缺少 `s3:ListBucket`，目标不存在时 [HeadObject](https://docs.aws.amazon.com/AmazonS3/latest/API/API_HeadObject.html) 会返回 403 而非 404，服务会停止写入。

### MinIO 或兼容服务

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

### 使用 AWS profile

```toml
[[storages]]
name = "profile-s3"
type = "s3"
[storages.s3]
bucket = "my-bucket"
region = "ap-southeast-1"
credentials = { type = "aws_profile", profile_name = "default" }
```

文件操作支持 SSO 和 `credential_process`，SQL 查询的凭据链有限制。若能浏览但不能查询，请检查 [DuckDB 的 profile 要求](configuration_module_design.md)。

区域优先使用显式的 `s3.region`，其次是 profile 的区域，缺省为 `us-east-1`。AWS 桶的签名区域必须与实际区域一致。若出现 `AuthorizationHeaderMalformed`，先核对区域。虚拟主机风格的网关可能还需要 `force_path_style = false`。

### 多桶模式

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

多个存储并存时，优先使用首个 `active = true` 的存储，否则默认使用第一项。可在左上角切换。

## 环境变量

这些值在配置文件模式启动时生效，覆盖文件里的对应字段。临时的 `serve` 模式不读取存储和鉴权配置。

| 变量 | 作用 |
| --- | --- |
| `OMNI_SERVER_HOST` | 覆盖 `server.host` |
| `OMNI_SERVER_PORT` | 覆盖 `server.port` |
| `OMNI_SERVER_HOSTNAME` | 覆盖 `server.hostname`（前端展示名称；未配置时使用系统 hostname） |
| `OMNI_AUTH_ENABLED` | 覆盖 `auth.enabled`（`true` / `false`） |
| `OMNI_AUTH_TOKEN` | 覆盖 `auth.token`（请勿提交真实令牌） |
| `OMNI_AUTH_PUBLIC_READ` | 覆盖 `auth.public_read`（`true` / `false`） |
| `OMNI_TRANSCODING_ENABLED` | 覆盖 `transcoding.enabled`（`true` / `false`） |
| `OMNI_CONFIG` | 指定要加载的 `config.toml` |
| `RUST_LOG` | tracing 过滤，例如 `info,tower_http=debug,aws=info` |

需要限制读取时，请开启鉴权并将 `OMNI_AUTH_PUBLIC_READ` 设置为 `false`，再按[部署指南](deployment.md)验证匿名请求返回 401。
插件目录设置见[插件指南](plugins.md)。

## 可选功能

### 缩略图（可选）

默认关闭；开启后网格视图将用 WebP 缩略图代替原图预览，可大幅减少流量：

```toml
[thumbnails]
enabled = true
# cache_path = "~/.cache/omni-stream/thumbs"  # 默认；可自定义缓存目录
# quality = 70        # WebP 质量 1-100，默认 70
# max_cache_bytes = 1073741824  # 默认 1 GiB
```

完整选项见 [config.example.toml](../config.example.toml) 的 `[thumbnails]` 段。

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

全部选项见 [config.example.toml](../config.example.toml) 的 `[transcoding]` 段。

### SQL 查询与格式转换

安装 DuckDB 插件并设置 `auth.enabled = true` 后，可在 `[sql]` 段调整 DuckDB 行为。

```toml
[sql]
# enabled = true            # 插件缺失时警告
# temp_directory = "/var/tmp/omnistream"  # 任务私有目录的父目录，默认使用系统临时目录
# memory_limit = "512MB"    # 默认；每个查询连接的 DuckDB 内存上限
# threads = 1               # 默认；每个查询连接的 DuckDB 线程数；调大可提升吞吐但增加峰值内存
# query_timeout_secs = 300    # 默认（5 分钟）；交互式 SELECT 超时返回 408
# convert_timeout_secs = 1800 # 默认（30 分钟）；后台 JSONL/CSV→Parquet 转换超时
# max_rows = 10000            # 默认；结果超出此数时截断（truncated = true）
```

前置条件与具体用法（Parquet SQL tab、格式转换按钮）详见 [文件编辑与查询指南](edit_features_guide.md)。
