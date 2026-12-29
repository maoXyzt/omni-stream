# OmniStream 架构概览

OmniStream 把浏览器界面和存储代理打包进同一个二进制文件。浏览器通过同源 API 访问文件，存储凭据留在服务端。

## 从启动到文件下载

1. [配置加载器](configuration_module_design.md) 选择配置文件、合并环境变量并校验配置。启动时，[后端工厂](../src/storage/factory.rs) 为各存储建立注册表。
2. [Axum 路由](../src/main.rs) 提供内嵌的 SPA 和 API。[鉴权层](../src/auth.rs) 根据请求类型和公开读取策略检查 Bearer 令牌。
3. [请求处理器](../src/handlers.rs) 根据 `storage` 参数选择后端，省略时使用默认存储。写操作还要检查该存储的 `writeable` 设置。
4. 文件代理把 `Range` 交给后端处理，直接将返回的字节流接入 HTTP 响应。慢客户端可以按消费速度读取，服务端无需先把整个文件装入内存。

## 扩展入口

- 增加存储类型时，先核对[存储契约](storage_trait_design.md)中的分页、范围读取与可选写入能力。
- 增加预览格式时，先确定需要哪些字节以及读取上限。[Safetensors 预览决策](adr/0001-header-only-safetensors-preview.md)记录了只读文件头的取舍。
- 修改写操作时，结合[文件编辑指南](edit_features_guide.md)检查权限和覆盖冲突。
- 本地构建和调试见[开发指南](development_guide.md)及[前端 README](../frontend/README.md)。
