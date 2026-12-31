# OmniStream

单二进制存储流式代理，内嵌静态 SPA。优先保证高并发下的内存可控性。

## 后端约束

- HTTP 层通过 `dyn StorageBackend` 访问存储。变更[存储契约](docs/storage_trait_design.md)时检查所有后端和测试替身。
- 文件代理与下载必须异步流式传输并保留 `Range` 语义。预览、解码需要缓冲时，读取过程中就要限制字节数。
- 不阻塞 Tokio 工作线程。同步文件操作或计算密集型任务可用 `spawn_blocking` 隔离。
- 校验外部路径，防止路径遍历。保留数据集读取范围检查、请求鉴权和各存储的写权限检查。
- 存储和 HTTP 层通过 `AppError` 传播请求错误，流内保留 I/O 错误。生产代码禁用 `unwrap()` 和 `expect()`。
- API 请求使用 `tracing::instrument`，避免记录令牌和凭据。
- 保持[配置文件查找和字段覆盖语义](docs/configuration_module_design.md)。新增或修改配置项时同步更新配置示例和相关文档。

## 验证与维护

- 新功能补充单元测试，修复缺陷补充回归测试。构建与测试命令见[开发指南](docs/development_guide.md)。
- 修改 Rust 后运行 `cargo clippy`，建议使用 `cargo clippy --all-targets -- -D warnings`。提交 Rust 变更前运行 `cargo fmt`。
- 修改前端时遵循[前端约定](frontend/AGENTS.md)。
- 新文档默认用中文。已有双语文档（如 `README.md` 和 `README-zh.md`）须在同一提交中同步章节、命令与术语。
- 不自动提交 AGENTS.md 中的 GitNexus 生成块。

## 教程素材

- 优先复用 `docs/examples/` 中的素材。新示例尽量用小型 SVG、JSONL 或 CSV。需要大数据时提供生成脚本，避免提交生成产物、大型 Parquet 文件、照片、视频或模型。
- 每个功能通常只保留一张能说明关键结果的截图，单张尽量控制在 100 KiB 以内。仅在界面有实质变化时更新，避免频繁替换二进制文件增加 Git 历史体积。
