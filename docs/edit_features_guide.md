# 文件编辑、格式转换和 SQL 查询

## 1. 选择需要的权限

先按[配置指南](configuration.md)启动服务。临时命令 `serve` 只用于浏览。以下示例假设已按[部署指南](deployment.md)启用鉴权并设置令牌。

| 操作 | 所需设置 | 令牌 |
| --- | --- | --- |
| 新建、保存、删除、重命名文件 | 目标存储 `writeable = true`，不需要 DuckDB | 始终需要 |
| CSV 等格式转换为 Parquet | [DuckDB 插件](plugins.md)已启用，后端账号可写入目标路径 | 始终需要 |
| 只读 SQL 查询 | DuckDB 插件已启用，后端账号可读取数据 | `public_read = false` 时需要 |

### 普通文件操作

在需要编辑的 `[[storages]]` 中添加 `writeable = true`。保留配置中的 `[auth]` 段和令牌，重启后选择该存储。

```toml
[[storages]]
name = "drafts"
type = "local"
writeable = true
local = { root_path = "./data" }
```

先在测试目录中新建文本文件，修改后保存。右键点击文件可选择 **Rename** 或 **Delete**。这些操作直接修改存储内容。文件写入请求体上限为 16 MiB，目录不提供上述重命名和删除操作。

如果看不到编辑入口，先通过 `GET /api/storages` 核对目标存储的 `writeable`，再检查服务账号的文件系统或 S3 权限。未启用鉴权却设置 `writeable = true` 时，服务会拒绝启动。

### DuckDB 功能

升级到 DuckDB 2.0.1 后，旧版扩展缓存不能复用。首次在 S3 上查询或转换时，服务需要下载匹配新版本的 `httpfs` 扩展。使用 AWS profile 时还需要 `aws` 扩展。离线部署请提前用服务账号为相同平台和引擎版本安装所需扩展。

安装 DuckDB 插件并开启鉴权后，省略 `[sql]` 下的 `enabled` 即自动使用插件。

重启后查看启动日志中的 `on-demand plugin capabilities`。例如，仅启用 DuckDB 时会看到以下信息。

```text
INFO omni_stream: on-demand plugin capabilities sql_enabled=true lance_enabled=false
```

也可以查看 `GET /api/server` 返回的 `sql_enabled`。若为 `false`，请检查 DuckDB 插件是否已安装、鉴权是否已开启，以及是否设置了 `[sql] enabled = false`。显式设置 `enabled = true` 时，缺少插件或未开启鉴权会触发启动警告。

未启用 DuckDB 时，前端隐藏格式转换和 SQL 查询入口。通过鉴权后请求未启用的功能，API 会返回 HTTP 403 和 JSON 错误信息。

转换功能不检查普通文件 API 的 `writeable` 开关。若要同时关闭转换和查询，请设置：

```toml
[sql]
enabled = false
```

每个 DuckDB 任务使用独立的临时子目录，任务结束或取消后清理。查询结果最多 16 MiB 或一百万个单元格。128 位整数以十进制字符串返回，几何数据只显示字节数。嵌套值显示为 `<nested value omitted>`，需要查看时可选择具体字段或使用 `CAST(column_name AS VARCHAR)`。

## 2. 格式转换

### 2.1 JSONL / NDJSON / TSV / CSV → Parquet 一键转换

在文件预览页浏览 `.jsonl`、`.ndjson`、`.tsv` 或 `.csv` 文件时，工具栏会出现对应的转换按钮。点击后，服务端通过 DuckDB 插件将该文件就地转换为 Parquet，写入**同一目录、同一文件名（后缀改为 `.parquet`）**。

**支持的格式：**

- `.jsonl` / `.ndjson`：DuckDB `read_json_auto`（按行读 JSON）
- `.tsv` / `.csv`：DuckDB `read_csv_auto`（自动识别 tab / 逗号分隔符及列类型）

**按钮文案**随文件格式变化：**"JSONL → Parquet"** / **"TSV → Parquet"** / **"CSV → Parquet"**，转换进行中显示 "Converting…"。

**示例：**

```
logs/2024/events.jsonl     →  logs/2024/events.parquet
data/stream.ndjson         →  data/stream.parquet
export/report.tsv          →  export/report.parquet
data/users.csv             →  data/users.parquet
```

**操作流程：**

1. 在文件浏览器中打开一个 `.jsonl` / `.ndjson` / `.tsv` / `.csv` 文件进入预览。
2. 工具栏右侧出现对应格式的转换按钮（仅当 `sql_enabled` 条件满足时可见）。
3. 点击按钮：
   - 按钮变为转圈 Spinner，期间禁止重复点击。
   - 转换成功后，页面右下角弹出成功提示，包含输出路径、写入行数和耗时，同时文件列表自动刷新，`.parquet` 文件立即出现。
   - 若目标 `.parquet` **已存在**，弹出覆盖确认框（显示源路径 → 输出路径的箭头预览）；确认后以 `overwrite=true` 重试。
   - 若存储只读或 S3 凭据无写权限，弹出可读的错误提示（如 "The storage may be read-only or your credentials lack write access"）。

**后面的记录多了字段，或字段类型变了？** 先照常点 **JSONL → Parquet**。如果后面的记录与抽样推断的结构不符（例如 `meta` 从数字变成对象），在失败弹窗点 **Retry with full scan**。转换会先读取所有记录来推断字段和类型，再写入 Parquet。打开结果，检查新增字段和记录数。

全量推断可能读取文件两遍，在 S3 上会增加耗时和流量。它不会跳过损坏的 JSON 行，也不会自动确认覆盖。API 客户端收到 `retry_full_scan: true` 时，可在新的 `POST /api/convert` 请求中传入 `full_scan: true`，仅支持 JSONL 和 NDJSON。

**支持的存储类型：** 本地文件系统（Local）和 S3 兼容存储（含 MinIO / Ceph 等）均支持。

**本地转换与并发写入**

- 转换先写入目标目录下的独立临时目录，成功后再发布文件。插件超时或崩溃时，服务端会清理临时目录并保留原文件。
- 默认禁止覆盖。服务端优先使用禁止覆盖的原子重命名，也可通过硬链接发布。若其他任务已创建同名文件，服务端会保留该文件并报告冲突。
- 两种方式都不可用时（如部分 exFAT 卷），服务端会独占创建目标文件并分块复制。若无法加锁，服务端会在创建目标文件前拒绝复制。复制需要额外容纳一份输出文件的空间。复制期间文件可能尚不完整，请等任务显示 `done` 后再读取。
- 目标目录中的 `.omni-convert-lock` 只协调遵守同一加锁规则的写入者。服务运行期间请勿删除或替换锁文件，也请避免其他程序替换正在写入的目标文件。

**失败后重试**　若复制和清理都失败，目标路径可能留下不完整的文件，直接重试会遇到同名冲突。先暂停对该路径的写入，核对失败任务的输出路径、日志和文件内容。只有确认是本次失败留下的残缺文件后，才将其移走或删除，再以默认的禁止覆盖模式重试。无法确认归属时请保留文件，避免误删其他任务的结果。

**保留名称**　文件 API 会隐藏路径中任何以 `.omni-convert-` 开头的文件或目录（不区分大小写）。如果自己的文件或目录恰好使用了这个前缀，请在本地文件系统中改名。不要改动服务创建的锁文件或暂存目录。

**异步任务模型：** 点击转换按钮后，`POST /api/convert` 立即返回 `202 Accepted`（含 `job_id`），服务端在后台独立运行转换；前端弹出进度弹窗，每 1.5 秒轮询 `GET /api/convert/{job_id}` 获取状态（`running` / `done` / `failed`）。转换完成后弹窗消失，文件列表自动刷新；失败则弹出可读错误提示（summary、hint、DuckDB 原始错误）。

**超时设置：** 转换有专用超时 `[sql].convert_timeout_secs`（默认 **1800 秒 / 30 分钟**），与交互式 SELECT 的 `query_timeout_secs`（默认 **300 秒**）独立。可按需调整：

```toml
[sql]
query_timeout_secs = 300    # 交互式 SQL 查询超时（按需调整）
convert_timeout_secs = 3600 # 超大文件转换可延长至 1 小时
```

---

## 3. SQL 查询（内嵌在 Parquet 预览，只读）

启用 DuckDB 功能后，打开任意 **Parquet 文件**，预览界面会出现 **SQL** 标签页（`?tab=sql`）。这是由 `POST /api/query` 驱动的内嵌 DuckDB SQL 编辑器。

**用法：**

1. 在文件浏览器中打开一个 `.parquet` 文件。
2. 点击预览顶部的 **SQL** tab（仅当 `sql_enabled` 满足时可见）。
3. 编辑器自动预填 `SELECT * FROM '<当前文件>' LIMIT 100`（路径按 storage 类型构造为 DuckDB URI）。
4. 修改 SQL 后按 **Cmd/Ctrl+Enter**（或点击 Run 按钮）执行。
5. 草稿按 `storage:fileKey` 存入 sessionStorage，切 tab 不会丢失。

**可查询当前 storage 内的任意文件**（不限于当前打开的文件），例如：

```sql
SELECT * FROM 's3://my-bucket/data/other.parquet' LIMIT 10
```

新查询建议用 `list_transform([1, 2], lambda x: x + 1)`。插件仍支持旧草稿中的 `x -> x + 1` 写法。

**严格只读**：`/api/query` 仅接受 SELECT / WITH / DESCRIBE / SHOW / SUMMARIZE / EXPLAIN / PIVOT
等只读语句。`COPY` 及所有写语句均被拒绝（返回 400）。**如需写入 Parquet，请使用 §2.1 的转换按钮**（`/api/convert`），而非 SQL 编辑器。

---

## 4. 本地 FS 的特殊注意事项

本地存储若设置了 `follow_symlinks = false`，**不支持**任何 DuckDB 功能（包括 SQL 查询和 Convert to Parquet）。原因是 DuckDB 的目录沙箱内部会跟踪符号链接，无法在这种模式下保证安全隔离。此类存储会在 API 返回 `400 Unsupported` 并附带说明。

```toml
[[storages]]
name = "local-data"
type = "local"
local = { root_path = "/data", follow_symlinks = true }  # DuckDB 功能要求此项为 true（默认值）
```

---

## 5. 从源码构建

见[开发指南](development_guide.md)。先构建前端，再运行 `cargo build --release --features duckdb --bins`，将生成的 DuckDB 插件与主程序放在同一目录。
