# OmniStream

**中文** · [English](README.md) · [下载](https://github.com/maoXyzt/omni-stream/releases/latest) · [更新日志](CHANGELOG.md) · [DeepWiki](https://deepwiki.com/maoXyzt/omni-stream)

在浏览器中浏览本地目录和 S3 兼容存储，预览图片、视频、代码、数据集和 3D 模型。OmniStream 自带网页界面，可在同一个页面里切换存储、查找文件和查看内容。

## 快速开始

已安装 [uv](https://docs.astral.sh/uv/)？在终端进入一个适合分享的目录，运行以下命令。`.` 代表当前目录。

```bash
uvx omni-stream serve .
```

打开 **[http://127.0.0.1:28080/](http://127.0.0.1:28080/)**，点击文件名即可在右侧预览。保持终端运行，按 `Ctrl+C` 停止。

- 默认只读，仅监听本机回环地址，无需配置文件。请避免在含有私密文件的目录中启动。
- 换目录或端口可用 `uvx omni-stream serve ./data -p 9000`。请先确认目录存在，再打开 [端口 9000](http://127.0.0.1:9000/)。
- 已安装 `omni-stream` 的用户可以去掉 `uvx`。通过压缩包安装的用户在解压目录中运行 `./omni-stream serve /path/to/data`，将路径换成自己的目录。

![在文件列表旁预览可旋转的三维地形模型](docs/images/terrain.png)

[文件浏览器实用操作](docs/file_browser.md) · 复制路径、打开 S3 URI 和导出文件清单。

## 可以查看什么

| 任务 | 在界面中操作 |
| --- | --- |
| 浏览图片和视频 | 切换网格视图。视频支持按范围读取，可选用 FFmpeg 兼容播放。 |
| 阅读文本和代码 | 点击 JSON、Markdown 或源码文件查看高亮内容。[HTML 预览](docs/html_preview.md)支持在源码和页面间切换。 |
| 检查表格和数据集 | 打开 Parquet、CSV 或 TSV 查看表格。点击 **Browse as cards** [自定义每行的卡片布局](docs/parquet_rows_view_user_guide.md)。用[数据集示例](docs/examples/README.md)体验图片对比、抽样和多模态对话。 |
| 分析数据 | 安装对应插件后可[选择 Lance 列](docs/lance_preview.md)，或开启鉴权后用 [DuckDB 查询 Parquet、转换 CSV 和 JSONL](docs/edit_features_guide.md)。 |
| 查看模型和点云 | 旋转、缩放 GLB、GLTF、OBJ、PLY、STL、PCD、FBX，或查看 NPY / NPZ 数组和抽样点云。 |
| 检查模型权重 | [Safetensors 预览](docs/safetensors_preview.md)只读文件头，列出张量名称、形状、类型和大小。 |

[查看文件浏览截图](docs/images/files.png) · [查看卡片编辑器截图](docs/images/rows.png)

## 在其他项目中引用 OmniStream 资源

按「快速开始」启动服务后，打开[文档目录](http://127.0.0.1:28080/docs)，复制指南链接发给编程 agent。目录默认跟随浏览器语言，支持中英文切换并记住选择。指南正文为中文。如果 agent 在本机运行，可以直接发这句话：

> 请阅读 http://127.0.0.1:28080/docs/raw.md 并用 OmniStream 在本项目中展示图片。

远程部署时，请使用 agent 和浏览器都能访问的服务地址，保留反向代理前缀，例如 `https://files.example.org/omni/docs/raw.md`。示例中的代理前缀适用于指南和资源链接。文件浏览器本身需部署在站点根路径。

[跨项目资源引用指南](docs/raw.md)以图片为例，演示如何用 JavaScript 和 Python 构造 `/raw/{storage}/{key}` 地址，也介绍了视频、音频、HTML 报告和目录列表的用法。`/docs` 和 `/docs/raw.md` 公开可读，文件和目录仍受原有权限控制。

在文件浏览器中，点击搜索旁的书本图标即可打开文档目录。窄屏下请选择 **… → Documentation**。打开文件浏览器时，浏览器优先使用本地缓存，缓存缺失或过期才会在后台检查 GitHub Releases。检查成功后缓存 24 小时，失败后暂停自动检查 1 小时。有新版时在 **…** 上显示小圆点。也可选择 **Check for updates** 手动检查，跳过缓存。无法连接 GitHub 时，仍可正常浏览文件和阅读内嵌指南。

## 选择安装方式

| 使用场景 | 命令或下载方式 |
| --- | --- |
| 临时浏览，无需持久安装 | `uvx omni-stream serve .` |
| 安装到 Python 环境（Python 3.8+） | `python -m pip install omni-stream` |
| 不使用 Python | [下载对应平台的压缩包](https://github.com/maoXyzt/omni-stream/releases/latest)，解压后保留同目录中的插件 |
| 已安装 [cargo-binstall](https://github.com/cargo-bins/cargo-binstall) | `cargo binstall omni-stream` |
| 使用 Rust 1.94.1+ 编译核心服务 | `cargo install omni-stream` |

预编译版本覆盖 Linux x86_64（GNU / musl）和 Apple 芯片的 Mac。Windows 暂无原生预编译包。插件 wheel 支持 Linux x86_64（glibc 2.28+）和 macOS arm64。

**需要 SQL 或 Lance？** 按用途选择插件。

| 需要的功能 | 命令 |
| --- | --- |
| 临时预览 Lance | `uvx --from 'omni-stream[lance]' omni-stream serve .` |
| 安装 DuckDB | `python -m pip install 'omni-stream[duckdb]'` |
| 安装或更新两个插件 | `python -m pip install --upgrade 'omni-stream[full]'` |

安装后重启服务。SQL 还需开启鉴权。详见[插件安装、更新和排查](docs/plugins.md)。

## 从临时浏览切换到固定配置

`serve` 使用内置默认值，忽略 `config.toml` 中的存储和鉴权设置。需要多个目录、对象存储或访问控制时，直接运行 `omni-stream`，不加 `serve`。

### 本地目录

以下示例假设已经安装命令行程序。在工作目录中创建 `data` 文件夹，放入一个示例文件。把下面的内容保存为与 `data` 同级的 `config.toml`。

```toml
[[storages]]
name = "local"
type = "local"
local = { root_path = "./data" }
```

在同一目录下执行以下命令（macOS / Linux）。`config check` 校验文件，第二条命令明确指定要加载的配置。

```bash
omni-stream config check ./config.toml
OMNI_CONFIG="$PWD/config.toml" omni-stream
```

再次打开 [本机页面](http://127.0.0.1:28080/)，应当看到 `local` 存储和示例文件。也可用 `omni-stream config init` 生成带注释的[配置模板](config.example.toml)。

本地存储保留 `.omni-convert-` 前缀（不区分大小写）用于转换暂存。即使设置了 `hide_dot_entries = false`，文件 API 也会隐藏这些条目，并拒绝通过符号链接访问。

在 Unix 系统上，上传、移动和转换会在目标目录中共用一个持久保留的 `.omni-convert-lock` 文件。服务运行期间请勿删除或替换它。

DuckDB 默认在系统临时目录下为每个任务创建独立的私有目录。如需更改父目录，请将 `[sql]` 下的 `temp_directory` 设为服务账号可写的本地路径。

### 添加 S3 或 MinIO

如果已配置 AWS 的 `default` profile，可把下面的块追加到同一文件，换成实际桶名和区域。重启后在左上角切换到 `archive`。

```toml
[[storages]]
name = "archive"
type = "s3"
[storages.s3]
bucket = "my-bucket"
region = "us-east-1"
credentials = { type = "aws_profile", profile_name = "default" }
```

使用 MinIO 或其他兼容服务时，按[配置指南](docs/configuration.md)设置 `endpoint` 和凭据。该指南也涵盖多桶、环境变量、缩略图和视频转码。

### 限制访问

默认不要求令牌。仅启用 `auth.enabled` 时，浏览、下载和已启用的 SQL 查询仍然公开。需要保护读取时，把下面的段落加入配置，**将占位符换成私下保存的随机令牌**，再重启。已有 `[auth]` 段时直接修改该段。

```toml
[auth]
enabled = true
public_read = false
token = "REPLACE_WITH_A_RANDOM_TOKEN"
```

在浏览器提示时输入同一令牌。对其他机器开放前，请先按[部署与权限指南](docs/deployment.md)验证匿名请求会返回 `401`。

## 常见问题

| 问题 | 先检查这里 |
| --- | --- |
| 命令找不到或页面打不开 | 用 `uvx omni-stream --version` 检查安装，确认服务仍在运行，并打开终端打印的地址。端口被占用时用 `serve . -p 9000`。 |
| 修改配置后没变化 | 去掉 `serve`，用 `omni-stream config list` 检查实际命中的文件，再重启服务。 |
| 看不到文件 | 确认当前存储和启动目录。默认隐藏以点开头的条目。S3 返回 `403` 时检查 `s3:ListBucket` 和 `s3:GetObject`。 |
| 为什么不能编辑？ | 普通文件操作需要鉴权及该存储的 `writeable = true`。见[文件编辑指南](docs/edit_features_guide.md)。 |
| 缺少 SQL 或 Lance 预览 | 用 `omni-stream plugin list` 查看安装路径，再检查 `/api/server` 的 `sql_enabled` 和 `lance_enabled`。 |
| 视频能下载但无法播放 | 浏览器可能不支持该编码。配置 FFmpeg 后可选择 **Try compatible playback**。 |

## 更多资料

[HTTP API 与错误码](docs/http_api.md) · [开发指南](docs/development_guide.md) · [架构](docs/design.md) · [发布流程](docs/how_to_release.md)

可选择 [MIT](LICENSE-MIT) 或 [Apache-2.0](LICENSE-APACHE) 许可证。
