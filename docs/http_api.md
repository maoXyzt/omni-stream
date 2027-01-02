# HTTP API 速查

先按[快速开始](../README-zh.md)启动服务。在另一个终端运行以下只读示例。第三条假设浏览目录中有 `hello.txt`。

```bash
curl 'http://127.0.0.1:28080/api/server'
curl 'http://127.0.0.1:28080/api/list'
curl 'http://127.0.0.1:28080/api/proxy/hello.txt'
```

通过 `storage` 指定存储名称，省略时使用默认存储。把路径中的 `{*key}` 换成相对路径，逐段进行 URL 编码。要求鉴权时附上 `Authorization: Bearer <token>`，参见[部署指南](deployment.md)。

`GET /docs` 打开文档目录（HTML），可复制当前实例的指南链接。`GET /docs/raw.md` 返回内嵌的[跨项目资源引用指南](raw.md)（`text/markdown; charset=utf-8`）。即使关闭公开读取，仍可公开访问这两个文档地址。存储信息和文件继续遵循读鉴权设置。

## 目录和预览

从 `/api/list` 的 `entries` 读取文件列表。进入子目录时传 `prefix`，例如 `/api/list?prefix=images/`。翻页时把上次返回的 `next_token` 原样作为 `page_token` 的值传回，并进行 URL 编码。同一存储和前缀下才可复用游标。

可选的 `skip_pages` 只接受 0 至 4294967295 的整数（含两端），不用时省略。超出范围会返回 HTTP 400。有效值中，101 及以上均按 100 处理，即每次请求最多跳过 100 页。要继续向后翻页，请将返回的 `next_token` 作为下一次请求的 `page_token`。

- `GET /api/server` / `GET /api/storages` —— 服务器信息与存储列表
  - `GET /api/server` 的 `thumbnail_sizes` 为升序去重的缩略图宽度数组（像素）。空数组表示服务已关闭，旧版本可能没有该字段。
- `GET /api/list` —— 浏览目录
- `GET /api/stat/{*key}` —— 获取文件元信息
- `GET /api/proxy/{*key}` —— 支持 `Range` 的文件流式读取
- `GET /api/transcode/{*key}` —— 可选的用户主动触发 H.264/AAC 兼容流
- `GET /api/thumb/{*key}` —— 按需生成 WebP 缩略图
- `GET /api/lance/{*key}` —— [Lance 摘要、选列和翻页](lance_preview.md)
- `GET /api/safetensors/{*key}` —— [权重文件头](safetensors_preview.md)
- `GET /raw/{storage}` / `GET /raw/{storage}/{*path}` —— 可导航文件挂载。跨项目引用文件见[资源 URL 构造与接入示例](raw.md)

## 文件操作和 SQL

- `PUT /api/files/{*key}` —— 请求体为文件内容，上限 16 MiB。覆盖已有文件需显式传 `?overwrite=true`。
- `DELETE /api/files/{*key}` —— 删除指定文件。
- `POST /api/move` —— JSON 字段为 `from`、`to`，可选 `storage`、`overwrite`。
- `POST /api/query` —— DuckDB 只读查询。
- `POST /api/convert` —— 用 `key` 指定源文件，返回 202 和 `job_id`。用 `GET /api/convert/{job_id}` 轮询进度。
  - JSONL / NDJSON 默认抽样推断字段。若失败响应包含 `retry_full_scan: true`，可用同一 `key` 和 `storage` 重新提交并添加 `"full_scan": true`。这会扫描所有记录来推断类型，可能额外读取一次源文件。覆盖已有输出仍需显式传入 `"overwrite": true`。CSV / TSV 不接受全量 JSON 推断。

文件写入、SQL 查询和格式转换的启用条件不同，见[编辑指南](edit_features_guide.md)。

## 常见错误

| 触发 | HTTP | 错误或处理建议 |
| --- | --- | --- |
| 需要鉴权的请求缺少令牌或令牌错误 | 401 | （middleware，不走 AppError） |
| 文件不存在 | 404 | `NotFound` |
| 凭据无 GetObject 权限 / S3 AccessDenied | 403 | `ObjectReadForbidden`（`code = OBJECT_READ_FORBIDDEN`） |
| Lance 预览超出预算或写入请求体过大 | 413 | 缩小页长、减少所选列或缩小文件 |
| 越界 / 非法 Range | 416 | `InvalidRange` |
| 路径含 `..` 等越权片段 / 把目录当文件请求 | 400 | `InvalidPath` / `Unsupported` |
| SQL 执行报错 / 被只读校验拒绝（duckdb） | 400 | `Query` / `QueryRejected` |
| convert 目标已存在且未带 `overwrite=true`（duckdb） | 409 | `Conflict` |
| 视频转码器达到并发上限 | 429 | `Busy` |
| SQL 查询超时（duckdb，`query_timeout_secs`） | 408 | `QueryTimeout` |
| storage 配置存在但启动初始化失败 | 503 | `StorageInvalid` |
| 其它 IO / SDK / 网络错误 | 500 | `Io` / `Backend` |

大多数错误体是 `{"error": "...", "message": "..."}` JSON。对象读取被拒绝时使用结构化的 `ObjectReadForbidden`：`{"error": "...", "code": "OBJECT_READ_FORBIDDEN", "message": "...", "hint": "..."}`。
