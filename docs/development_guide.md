# OmniStream 开发指南

面向需要从源码构建、或参与前后端开发的同学。仅安装与使用请看仓库根目录的 [中文入门指南](../README-zh.md)；发版流程见 [how_to_release.md](how_to_release.md)。

## 1. 环境要求

- **Rust 1.94.1+**（Cargo edition `2024`；MSRV 跟随依赖逐步抬升，详见 `Cargo.toml` 的 `rust-version`）
- **Node v24.19.0**（`frontend/.node-version` 已声明，使用 `start.sh` 构建或启动前端时必须安装并初始化 `fnm`）
- **pnpm 10.34.11**（`frontend/package.json` 的 `packageManager` 字段锁定，corepack 或 `npm i -g pnpm@10` 都行）

构建 Lance 插件需要 Protocol Buffers 编译器（`protoc`），构建 DuckDB 插件需要 C++ 编译器。`./start.sh run` 会同时构建这两个插件。仅构建核心服务可按第 3.2 节手动执行。

更新依赖时，用最低支持的 Rust 版本验证 `cargo check --locked` 和 `cargo test --locked --features duckdb,lance`。DuckDB 的 Rust 包版本与数据库引擎版本编码不同，升级前检查内嵌引擎版本、扩展兼容性和插件测试。当前固定 Rust 包 `duckdb = 1.20001.0`，对应 DuckDB 2.0.1。

## 2. 首次准备

```bash
git clone https://github.com/maoXyzt/omni-stream.git
cd omni-stream/frontend && pnpm install && cd ..
mkdir -p data                        # 示例配置从当前工作目录读取 ./data
cp config.example.toml config.toml   # 按需编辑
export OMNI_CONFIG="$PWD/config.toml"  # 在当前终端使用刚复制的配置
```

## 3. 构建

推荐使用仓库根目录的 `start.sh`（会自动执行 `fnm use` 切换 Node 版本）。

### 3.1 `start.sh` 子命令

| 命令 | 作用 |
|------|------|
| `./start.sh` \| `./start.sh run` | 构建当前前端与含 DuckDB 和 Lance 插件的 release 后端，然后启动后端 |
| `./start.sh build` | 等同 `build --all` |
| `./start.sh build --all` \| `-a` | 前端 `pnpm build` + 含 DuckDB 和 Lance 插件的后端 release 构建 |
| `./start.sh build --frontend` \| `-f` | 仅前端静态产物 |
| `./start.sh build --backend` \| `-b` | 仅含 DuckDB 和 Lance 插件的后端 release 二进制 |
| `./start.sh -h` | 打印完整帮助 |

脚本导出两个环境变量（均可在运行前覆盖）：

- `OMNI_BACKEND_URL=http://127.0.0.1:28080` — Vite dev server 反代目标，与后端默认监听地址一致
- `CARGO_TARGET_DIR=/tmp/cargo_build_target` — 把编译产物移出仓库目录以减少磁盘占用

> **注意**：`start.sh` 默认把 release 二进制写到 `/tmp/cargo_build_target/release/omni-stream`。手动运行 Cargo 且未设置 `CARGO_TARGET_DIR` 时，产物才位于 `./target/release/`。

### 3.2 手动命令（debug 构建 / CI）

```bash
# 仅前端
cd frontend && pnpm build && cd ..

# 后端 debug 构建
cargo build --bin omni-stream

# 后端 release 构建
cargo build --release --bin omni-stream

# 跑测试
cargo test
```

## 4. 按需插件

核心默认不构建引擎。`start.sh` 会同时构建两个插件。服务先查找同目录可执行文件，再查找用户数据目录中的 `omni-stream/plugins/bin`。`OMNI_PLUGIN_DIR` 可指定唯一的可信目录。运行 `omni-stream plugin list` 查看实际路径。安装与升级后请重启服务。

插件通过标准输入输出处理单次请求。主进程在传入配置前校验插件类型和协议版本，负责鉴权、查询校验和并发控制。DuckDB 查询和转换共享两个名额，Lance 有四个名额。任务超时或取消时终止对应子进程。SQL 结果最多 16 MiB 或一百万个单元格。Lance 预览沿用原有解码预算。

**启用后新增的能力：**
- `POST /api/query` — Parquet 预览内嵌 SQL tab 的后端（DuckDB 执行只读查询；COPY 及写语句被拒）
- `POST /api/convert` — JSONL / NDJSON / TSV / CSV → Parquet 一键转换

查询和转换要求 DuckDB 插件可用、`auth.enabled = true` 且未关闭 `sql.enabled`。文件编辑有独立的权限检查，见[编辑指南](edit_features_guide.md)。

### 本地启用 DuckDB

```bash
# 后端 release 构建（含 duckdb）
cargo build --release --features duckdb --bins

# 运行刚构建的服务
target/release/omni-stream
```

首次构建会从源码编译 libduckdb C++（约 5–10 分钟），后续增量编译无额外开销。`httpfs` 扩展在运行时按需安装并缓存到 `~/.duckdb`，需要网络访问。

## 5. 开发模式（前后端分跑）

需要改前端并使用 HMR 时，开两个终端：

```bash
# 终端 A：构建当前前端与含 DuckDB 和 Lance 插件的 release 后端，然后启动后端
./start.sh run

# 终端 B：Vite dev server（默认端口 5173），/api/* 反代到后端
./start.sh run --frontend   # 或 -f
```

浏览器打开 `http://127.0.0.1:5173/`。如果后端不在默认端口，覆盖环境变量：

```bash
export OMNI_BACKEND_URL=http://127.0.0.1:8080
./start.sh run -f
```

Vite 的 proxy 规则在 `frontend/vite.config.ts` 中定义（`/api` → `OMNI_BACKEND_URL`）。

## 6. 测试与检查

### 后端

```bash
# 运行所有测试（不含 duckdb 相关）
cargo test

# 含 SQL/convert 套件（需 duckdb feature）
cargo test --features duckdb

# Clippy（CI 采用的严格模式）
cargo clippy --all-targets --features duckdb -- -D warnings

# 格式化（commit 前必须通过）
cargo fmt
```

> CI 的 lint job 还会执行 `cargo check --locked`（不带 duckdb）来守护 crates.io 默认构建不报错。

S3 profile 隔离测试使用临时生成的虚构凭据文件，并在独立子进程中覆盖 AWS
环境变量，不需要真实 AWS 账号。SDK 测试通过模拟 HTTP 检查实际签名请求，随常规测试运行。
DuckDB 测试执行实际的凭据加载与 SQL 初始化；需要已缓存的 `httpfs` / `aws`
扩展，或允许首次下载扩展，因此默认忽略，合并凭据配置相关改动前需显式运行：

```bash
cargo test --features duckdb storage::s3::profile_tests -- --include-ignored
```

### 前端

```bash
cd frontend

pnpm lint           # ESLint
pnpm test           # Vitest（单次运行）
pnpm test:watch     # Vitest 监听模式
pnpm build          # tsc -b（类型检查）+ vite build
```

前端没有单独的 `type-check` script；`pnpm build` 里的 `tsc -b` 即承担类型检查。

## 7. HTTP API 速览

调用示例、分页参数和错误码见 [HTTP API 速查](http_api.md)。鉴权分组见[部署与权限指南](deployment.md)。

在 `src/main.rs` 注册新路由时，检查它所在的路由组。只读 SQL 归读组，文件写入和格式转换归写组。静态页面保持开放，供尚未通过鉴权的用户输入令牌。

## 8. 项目结构

```text
omni-stream/
├── start.sh                  # 本地 build / run 入口脚本
├── Cargo.toml                # features（duckdb、lance）、依赖、MSRV
├── config.example.toml       # 配置文件模板
├── pyproject.toml            # maturin 打包（PyPI binary wheel）
├── .github/
│   └── workflows/
│       ├── build.yml         # 检查、构建与发布
│       └── retry-macos.yml   # 发版时处理 macOS 运行器分配失败
├── src/
│   ├── main.rs               # 入口：CLI 分发、Config::load、路由注册、AppState
│   ├── plugins/              # 插件发现、管理、进程通信与协议
│   ├── duckdb_plugin.rs      # SQL 执行进程入口
│   ├── lance_plugin.rs       # Lance 预览进程入口
│   ├── config.rs             # Config / StorageConfig / S3Config / LocalConfig
│   │                         #   ThumbConfig / TranscodeConfig / SqlConfig / LanceConfig / AuthConfig
│   ├── error.rs              # AppError + IntoResponse
│   ├── handlers.rs           # HTTP 处理器（list/stat/proxy/transcode/thumb/server/storages/raw）
│   │                         #   + AppState（持有 registry、thumb/transcode state、sql_enabled、public_read）
│   ├── auth.rs               # Bearer-token 鉴权中间件
│   ├── thumbs.rs             # 缩略图生成与 LRU 缓存（含 cache CLI 子命令底层逻辑）
│   ├── transcode.rs          # FFmpeg 探测、限流、输入/输出流与进程生命周期
│   ├── cli_style.rs          # CLI 输出着色封装（nu_ansi_term）
│   ├── storage/
│   │   ├── mod.rs            # StorageBackend trait + FileMeta / FileEntry / ListResult 等
│   │   ├── factory.rs        # create_registry：从 Config 构建后端注册表
│   │   ├── s3.rs             # S3Backend（aws-sdk-s3，path-style 自动启用）
│   │   └── local.rs          # LocalFsBackend（safe_join 路径越权防护、Range 解析）
│   └── sql/                  # ← SQL 校验与任务管理，exec.rs 仅编入插件
│       ├── mod.rs            # SqlState / SqlTarget / query_handler（POST /api/query）
│       ├── convert.rs        # convert_handler（POST /api/convert）JSONL/NDJSON/TSV/CSV → Parquet
│       ├── exec.rs           # 查询执行与结果序列化（run_query）
│       ├── session.rs        # DuckDB 会话沙箱（allowed_directories / S3 凭证注入）
│       └── validate.rs       # SQL 词法白名单校验（粗筛，非安全边界）
├── frontend/
│   ├── .node-version         # v24.19.0（fnm 自动切换）
│   ├── vite.config.ts        # proxy /api → OMNI_BACKEND_URL，outDir=dist
│   └── src/
│       ├── main.tsx          # 挂载 <App>
│       ├── App.tsx           # QueryClientProvider + BrowserRouter + 路由表
│       │                     # 路由：/ → StorageRedirect
│       │                     #       /s/:storage/* → FileList（主文件浏览）
│       │                     #       /r/:storage/* → RowsPage（卡片视图）
│       │                     # （SQL 已内嵌在 Parquet 预览的 SQL tab，无独立路由）
│       ├── api/
│       │   ├── client.ts     # axios 实例、Bearer token 注入、ApiError 封装
│       │   ├── storage.ts    # listStorages / getServerInfo / listFiles / statFile
│       │   │                 #   proxyUrl / transcodeUrl / thumbUrl / rawUrl
│       │   ├── query.ts      # executeQuery → POST /api/query（DuckDB SQL）
│       │   └── convert.ts    # convertToParquet → POST /api/convert
│       ├── hooks/            # 自定义 hooks（useStorages / useServerInfo / useListFiles
│       │                     #   useFileStat / useViewMode / useSortDir / useTreeExpanded
│       │                     #   useRowsViewConfig 等，多数持久化到 localStorage）
│       ├── components/
│       │   ├── FileList.tsx  # 主文件浏览页（列表/网格视图，URL ?view= 同步）
│       │   │                 #   More actions 菜单含 Auth token 选项（auth 开启但尚无 token 时显示）
│       │   ├── RowsPage.tsx  # Rows view 卡片页
│       │   ├── PreviewModal.tsx  # 全屏预览弹窗，按类型分发预览器
│       │   ├── PathBreadcrumb.tsx
│       │   ├── PathNavigator.tsx # Go-to-path 跳转（含 s3:// URI 解析）
│       │   ├── Sidebar.tsx       # 目录树侧栏
│       │   ├── FileGrid.tsx / FileTile.tsx
│       │   ├── StorageSwitcher.tsx / TokenPrompt.tsx
│       │   ├── EntryContextMenu.tsx / ViewToggle.tsx 等
│       │   │                 #   Copy URL / Open in new tab 走 /raw，Download 走 /api/proxy
│       │   ├── preview/      # 各类文件预览器
│       │   │   ├── registry.ts   # 预览类型注册表（扩展名 → 预览器）
│       │   │   ├── TextPreview.tsx    # 文本（Range 分块加载，语法高亮）；CSV/TSV 转换按钮
│       │   │   ├── ParquetPreview.tsx # Parquet（hyparquet 纯 JS）；含 SQL tab 切换
│       │   │   ├── ParquetSqlTab.tsx  # 内嵌 DuckDB SQL 编辑器 tab（sql_enabled 时出现）
│       │   │   ├── DataTable.tsx      # 查询/预览共享结果表格
│       │   │   ├── CsvPreview.tsx
│       │   │   ├── ImagePreview.tsx / VideoPreview.tsx / AudioPreview.tsx / PdfPreview.tsx
│       │   │   ├── GenericPreview.tsx # 兜底（下载 + 元信息）
│       │   │   └── RowsView.tsx 及相关 widget（卡片视图渲染引擎）
│       │   └── ui/           # shadcn/ui 基础组件（button/dialog/tooltip/toast 等）
│       ├── lib/              # 纯逻辑工具（无 React 依赖，多数含 .test.ts）
│       │   ├── highlight.ts  # highlight.js 按需加载（语言延迟 import）
│       │   ├── parquet.ts    # hyparquet 按需加载
│       │   ├── csv-parser.ts # RFC 4180 CSV/TSV 流式解析
│       │   ├── text-chunks.ts # Range 分块文本读取（CHUNK_BYTES = 1 MiB）
│       │   ├── rows-*.ts     # Rows view 引擎（schema/selector/eval/paths/applicability）
│       │   ├── path.ts / route-path.ts / resolve-uri.ts / storage-display.ts
│       │   └── utils.ts / format.ts / sort.ts / thumbnail.ts 等
│       └── types/
│           └── storage.ts    # 所有共享类型（FileEntry / StorageDescriptor / ServerInfo
│                             #   ConvertResult / QueryResult 等）
└── docs/
    ├── design.md                       # 项目架构与 trait 设计
    ├── development_guide.md            # 本文档
    ├── configuration_module_design.md  # 配置模块设计
    ├── edit_features_guide.md          # 文件编辑、SQL 和格式转换
    ├── how_to_release.md               # 发版流程
    ├── storage_trait_design.md         # StorageBackend trait 设计
    ├── parquet_rows_view_spec.md       # Rows view 技术规格
    └── parquet_rows_view_user_guide.md # Rows view 用户指南（配置写作手册）
```

## 9. 打包与发布概览

### CI 自动构建（`build.yml`）

PR 和 `main` 推送跳过纯 Markdown 或 `docs/` 改动。其余构建都执行前端 lint、Vitest 单元测试（`pnpm test`）、SPA 构建、Rust 格式检查、启用 `duckdb,lance` 的 Clippy 和测试，以及默认功能的 `cargo check --locked`。

| 触发方式 | Release 二进制 | PyPI wheel | Cargo 发布预检 |
|---|---|---|---|
| 普通 PR | Linux GNU | 跳过 | 跳过 |
| 涉及打包的 PR | Linux GNU | Linux GNU（3 个） | 执行 |
| 推送到 `main` | 三平台 | 涉及打包时构建三平台（7 个） | 执行 |
| 手动运行 `build` | 三平台 | 三平台（7 个） | 执行 |
| 推送 `v*` 标签 | 三平台 | 三平台（7 个） | 直接进入发布流程 |

Linux GNU 和 macOS ARM64 各构建主包、DuckDB 插件和 Lance 插件，Linux musl 只构建主包。Linux 由 `wheels` 构建、`verify-wheels` 验证离线安装和运行。完整构建时，macOS 的两个任务并行运行。`backend` 打包二进制，[`macos-wheels`](../.github/actions/macos-wheels/action.yml) 在另一台运行器上依次构建三个 wheel 并执行离线验证。无需打包 wheel 时只申请二进制构建所需的运行器。

`prepare` 检查整个 PR 或本次推送的所有改动。Cargo 清单、锁文件、Rust 工具链和构建配置、`pyproject.toml`、`packaging/`、插件入口和通信协议、主程序入口、`tests/`、许可证、`config.example.toml` 或工作流自身变更时执行打包检查。无法确定变更范围时也会执行。具体路径见 [build.yml](../.github/workflows/build.yml)。

需要在合并前验证所有平台时，在 **Actions → build → Run workflow** 选择目标分支。手动运行不会发布。发版工具推送到 `main` 的 `release:` 提交跳过重复构建，由对应标签触发发布。

### 本地打 PyPI Wheel

```bash
# 需要先 `pip install maturin`
# 在独立的临时工作副本中选择 core、duckdb 或 lance，会修改 pyproject.toml
python3 packaging/pypi/prepare.py duckdb
maturin build --release
```

产物为 `target/wheels/omni_stream*.whl`（平台原生 binary wheel，`bindings="bin"` 模式）。详细发版步骤见 [how_to_release.md](how_to_release.md)。

## 依赖安全检查

在仓库根目录执行以下命令。当前 CI 使用 cargo-audit 0.23.0 和 `frontend/package.json` 指定的 pnpm。

```bash
cargo audit --deny unsound --deny yanked
(cd frontend && pnpm audit --audit-level=low --registry=https://registry.npmjs.org)
uv run --no-project .github/tests/test_dependencies.py
```

- PR 或 main 推送修改依赖清单、锁文件、包管理配置或 CI 规则时会检查两个锁文件。只改业务源码时跳过。手动构建和发布标签始终检查。也可以在 **Actions → Dependency audit → Run workflow** 单独重新审计，无需编译项目。
- 每周一 04:17 UTC 重新检查默认分支。RustSec 漏洞、unsound 和 yanked 警告以及 npm 低危及以上漏洞会使检查失败。停止维护警告保留在日志中，需评估替代方案。npm 审计向公共注册表提交依赖信息。构建仍沿用原有安装源。
- Dependabot 每周检查 Cargo 和前端 pnpm 依赖，按生态合并次版本和补丁升级，每月检查 GitHub Actions。安全更新与常规升级分组提交，仍需评审和 CI。仓库管理员需开启 Dependabot alerts 和 Dependabot security updates。
- 第三方 Action 使用完整提交哈希。升级时核对所属仓库和对应发布版本，同步更新注释。Rust 工具链应与 `Cargo.toml` 和 wheel 构建版本一致。更新 cargo-audit 时同时核对 Linux 压缩包的 SHA-256。

收到告警时，用 `cargo tree --locked --all-features -i 包名` 或在 frontend 下执行 `pnpm why 包名` 确认依赖路径。优先升级引入问题的直接依赖，提交更新后的锁文件，再运行审计和对应测试。
