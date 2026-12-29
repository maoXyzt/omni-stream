# OmniStream 配置加载与校验

完整字段和默认值见 [config.example.toml](../config.example.toml)。`omni-stream config init` 使用编译时嵌入的同一份模板。

## 启动时选择哪个文件

运行 `omni-stream config list` 查看候选路径和命中的文件。[配置加载器](../src/config.rs) 只选一份 TOML。

如果设置了非空的 `OMNI_CONFIG`，就使用指定路径。即使文件不存在，也不会改读其他文件，以免路径拼错时悄悄切换存储。

未指定路径时，按顺序选择第一个存在的文件，跳过重复路径。

1. `$XDG_CONFIG_HOME/omni-stream/config.toml`。若未设置或为空，则尝试 `$HOME/.config/omni-stream/config.toml`。
2. `directories::ProjectDirs` 返回的平台配置目录下的 `config.toml`。
3. 当前工作目录的 `./config.toml`。

## 字段覆盖和校验

启动时，环境变量覆盖文件中的对应字段，例如 `OMNI_SERVER_PORT` 覆盖 `server.port`。缺省字段使用各自的默认值。没有可读入的配置文件时，仅靠环境变量和默认值仍需通过校验，缺少存储定义会导致启动失败。

`omni-stream config check ./config.toml` 单独校验指定文件，文件必须存在，也不会合并环境变量。检查通过仍可能因运行时覆盖或后端初始化失败而无法启动。

## 存储选择与权限

- 默认使用首个标记为 `active = true` 的存储，否则使用第一项。请求可以用 `storage` 参数选择其他存储。[后端注册表](storage_trait_design.md) 负责区分默认和非默认存储的初始化失败。
- 存储默认只读。任何存储开启 `writeable = true` 都要求 `auth.enabled = true`。公开读取不授予写权限。
- 日志和存储列表不得暴露令牌、访问密钥或密钥内容。

## S3 与 DuckDB 的凭据差异

S3 凭据统一通过 `credentials` 配置：静态密钥使用 `type = "static"`；
本地 AWS profile 使用 `credentials = { type = "aws_profile", profile_name = "sh01b" }`。
每个存储独立选择 profile，文件操作和 SQL 共用同一凭据来源。
区域优先级为：显式 `s3.region` > 所选 profile 的 region > `us-east-1`。
SQL 查询通过 `storage` 参数选择 `[[storages]].name`，后端会将该存储配置的
`credentials.profile_name` 传给 DuckDB，由 DuckDB 解析实际凭据，用户无需在 SQL 中指定 profile。
当前 DuckDB 使用 `CHAIN 'config'`，要求 AWS config 文件（`AWS_CONFIG_FILE`，
默认 `~/.aws/config`）中存在对应的 `[profile <name>]` 段（例如配置 `region`）；
默认 profile 使用 `[default]` 段。仅在 credentials 文件
（`AWS_SHARED_CREDENTIALS_FILE`，默认 `~/.aws/credentials`）中定义同名 profile
可以用于文件操作，但不足以支持 SQL 查询，后者会报 `no profile ... found in config file`。

文件操作使用的 Rust AWS SDK 支持 SSO 和 `credential_process` profile，
但当前 SQL 凭据链未启用 `sso` / `process` provider，不支持这两种凭据来源。
带 `role_arn` 的 profile 由 DuckDB 的 `config` 链自动选择 STS provider，
无需添加 `sts` 链条目；单独的 `sts` 链条目要求提供 `ASSUME_ROLE_ARN`，
不能通过简单改成 `CHAIN 'config;sts'` 来补齐 SSO / process 支持。
