# OmniStream 编辑功能指南

本文介绍如何启用 DuckDB 插件进行格式转换和 SQL 查询。普通文件编辑需单独配置存储的 `writeable = true` 并开启鉴权，无需 DuckDB。

---

## 1. 前置条件：三重门

格式转换和 SQL 查询需要同时满足以下条件。

| 条件 | 说明 |
|------|------|
| **DuckDB 插件** | 执行 `omni-stream plugin install duckdb` 后重启，或用 `uvx --from 'omni-stream[duckdb]' omni-stream`。 |
| **`auth.enabled = true`** | API 必须开启 Bearer Token 鉴权。写入功能绝不在无鉴权的开放 API 上激活。 |
| **`[sql] enabled = true`** | 省略时自动使用已安装插件。显式开启但缺少插件时，启动日志会提示安装方法。 |

只要三项同时成立，前端就会显示格式转换和 SQL 查询入口；否则控件不可见。通过鉴权后请求未启用的功能，API 会返回 HTTP 403 和 JSON 错误信息。

**查询结果与临时文件**　每个 DuckDB 任务使用独立的临时子目录，由服务端在任务结束或取消后清理。查询结果最多 16 MiB 或一百万个单元格。列表、结构体等嵌套值显示为 `<nested value omitted>`，需要查看内容时可在 SQL 中选择具体字段或用 `CAST(column_name AS VARCHAR)` 转成文本。

**关于鉴权粒度**：开启 `auth.enabled = true` 后，**默认行为是读写分离**（`public_read = true`）——浏览/预览保持开放，**`/api/convert` 写操作始终需要 token**。`/api/query` SQL 查询同属读组（`public_read = true` 时默认无需 token），但端点本身需要 `auth.enabled = true` 才激活。如果工具栏的 **Auth Token** 按钮变为可用（有鉴权但尚未输入 token），可点击提前输入 token，便于后续写操作。

### 最简配置示例

```toml
[auth]
enabled = true
token = "your-long-random-token"   # 也可用环境变量 OMNI_AUTH_TOKEN

[sql]
# enabled = true   # 省略时自动使用已安装的 DuckDB 插件
```

重启后查看启动日志中的 `on-demand plugin capabilities`。例如，仅启用 DuckDB 时会看到以下信息。

```text
INFO omni_stream: on-demand plugin capabilities sql_enabled=true lance_enabled=false
```

也可以查看 `GET /api/server` 返回的 `sql_enabled`。若为 `false`，请检查 DuckDB 插件是否已安装、鉴权是否已开启，以及是否设置了 `[sql] enabled = false`。显式设置 `enabled = true` 时，缺少插件或未开启鉴权会触发启动警告。

---

## 2. 当前可用的写入功能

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

**支持的存储类型：** 本地文件系统（Local）和 S3 兼容存储（含 MinIO / Ceph 等）均支持。

本地转换会先写入目标目录下的独立临时目录，成功后再发布文件。插件超时或崩溃时，服务端会清理临时目录并保留原文件。默认禁止覆盖时，服务端优先使用禁止覆盖的原子重命名，也可通过硬链接发布。若文件系统两者都不支持（如部分 exFAT 卷），服务端会在支持目录锁的文件系统上独占创建目标文件并分块复制。若无法加锁，服务端会在创建目标文件前拒绝复制。此时需要额外容纳一份输出文件的空间，复制期间文件可能尚不完整，请等任务显示 `done` 后再读取。转换期间若其他任务已创建同名文件，服务端会保留该文件并报告冲突。目录锁只协调遵守同一加锁规则的写入者，请避免其他程序在转换时替换同名文件。

**异步任务模型：** 点击转换按钮后，`POST /api/convert` 立即返回 `202 Accepted`（含 `job_id`），服务端在后台独立运行转换；前端弹出进度弹窗，每 1.5 秒轮询 `GET /api/convert/{job_id}` 获取状态（`running` / `done` / `failed`）。转换完成后弹窗消失，文件列表自动刷新；失败则弹出可读错误提示（summary、hint、DuckDB 原始错误）。

**超时设置：** 转换有专用超时 `[sql].convert_timeout_secs`（默认 **1800 秒 / 30 分钟**），与交互式 SELECT 的 `query_timeout_secs`（默认 **300 秒**）独立。可按需调整：

```toml
[sql]
query_timeout_secs = 300    # 交互式 SQL 查询超时（按需调整）
convert_timeout_secs = 3600 # 超大文件转换可延长至 1 小时
```

---

## 3. SQL 查询（内嵌在 Parquet 预览，只读）

三重门满足后，打开任意 **Parquet 文件**，预览界面会出现 **SQL** 标签页（`?tab=sql`）。这是由 `POST /api/query` 驱动的内嵌 DuckDB SQL 编辑器。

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

**严格只读**：`/api/query` 仅接受 SELECT / WITH / DESCRIBE / SHOW / SUMMARIZE / EXPLAIN / PIVOT
等只读语句。`COPY` 及所有写语句均被拒绝（返回 400）。**如需写入 Parquet，请使用 §2.1 的转换按钮**（`/api/convert`），而非 SQL 编辑器。

配置上无需额外设置——开启三重门即同时激活 SQL 查询与格式转换两项功能。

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

## 5. 从源码构建（含 DuckDB 特性）

如需自行构建服务和 DuckDB 插件，执行以下命令。

```bash
# 仅后端（含 duckdb feature）
cargo build --release --features duckdb --bins

# 含前端静态资源的完整产物（先构建前端，再构建后端）
cd frontend && pnpm build && cd ..
cargo build --release --features duckdb --bins
```

构建时 DuckDB 会以源码方式编译（首次较慢，约数分钟），后续增量构建无额外开销。
