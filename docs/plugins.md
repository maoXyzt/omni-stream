# 安装与管理可选插件

普通文件浏览、图片、视频、Parquet 表格和文本预览可直接使用核心服务。**Lance** 插件用于数据集和单文件预览，**DuckDB** 插件用于 SQL 查询及格式转换。

先运行 `omni-stream --help`。以下步骤适用于有 `plugin` 子命令的版本。v0.17.0 使用编译时内置引擎，Linux GNU x86_64 和 macOS arm64 发布包带有两种引擎，Linux musl 包不带。可通过 `/api/server` 检查实际能力。

## 选择一种安装方式

插件 wheel 支持 Linux x86_64（glibc 2.28+）和 macOS arm64。仅安装核心包不会自动安装插件。

### 临时使用 uvx

在包含数据集的目录中启动预览。临时环境中的插件仅供该次命令使用。

```bash
uvx --from 'omni-stream[lance]' omni-stream serve .
```

使用 DuckDB 前，请先按[部署指南](deployment.md)准备启用鉴权的配置，然后运行 `uvx --from 'omni-stream[duckdb]' omni-stream`。

### 使用 pip 安装或升级

在同一 Python 环境安装服务和插件。以下命令适用于从内置引擎版升级、希望保留两项功能的用户。

```bash
python -m pip install --upgrade 'omni-stream[full]'
omni-stream plugin list
```

只需一个插件时将 `full` 改成 `duckdb` 或 `lance`。用原来的安装方式管理插件，例如 `python -m pip uninstall omni-stream-plugin-lance`。

### 通过命令行管理用户插件

已安装核心程序和 `uv` 时，可以按需安装与主程序版本匹配的插件。以下以 DuckDB 为例，安装 Lance 时将 `duckdb` 替换为 `lance`。

```bash
omni-stream plugin install duckdb
omni-stream plugin list
```

更新时运行 `omni-stream plugin update duckdb`，移除时运行 `omni-stream plugin uninstall duckdb`。这些操作只管理用户插件目录。

### 使用 GitHub Release

将压缩包中的主程序和插件保留在同一目录，运行 `./omni-stream plugin list`。升级时一同替换同一发行版的程序和插件。

## 安装后仍看不到功能

1. **检查路径。** 运行 `omni-stream plugin list`。默认先查主程序同目录，再查用户插件目录。设置 `OMNI_PLUGIN_DIR` 后只搜索该绝对路径。插件以服务账号运行，并按需接收存储凭据，请只使用可信目录。
2. **检查开关。** 省略 `sql.enabled` 或 `lance.enabled` 时自动使用已安装插件。设为 `false` 禁用，设为 `true` 但缺少插件时会记录警告。SQL 还要求 `auth.enabled = true` 和非空令牌，`serve` 模式无法启用 SQL。
3. **重启并验证。** 启动时检查日志中的 `sql_enabled` 和 `lance_enabled`，或请求 `GET /api/server`。服务按需启动独立进程，不会自动安装插件。
4. **确认文件类型。** 在 Parquet 预览中找 **SQL** 标签，在 Lance 目录中点击 **Browse as cards**。更多限制见[编辑与转换](edit_features_guide.md)和 [Lance 预览](lance_preview.md)。
