# OmniStream 前端

## 部署与组件

- 使用 pnpm 管理依赖、脚本和锁文件。Vite 构建的静态 SPA 由 Rust 嵌入，生产环境不能依赖 SSR 或 Node.js 服务。
- 沿用 React、严格模式 TypeScript 和 React Router。基础组件按需放入 `src/components/ui/`，业务组件放入 `src/components/`。
- 复用 shadcn/ui、Tailwind、`cn()` 和 lucide-react，避免引入大型 UI 库。

## 请求与缓存

- API 使用同源相对路径，复用 [Axios 客户端](src/api/client.ts) 和 Bearer 鉴权。禁止把访问令牌写入 URL。
- 媒体预览保留浏览器原生 `Range` 请求，避免为播放而下载完整文件。
- 用 TypeScript 定义响应类型。服务端状态交给 TanStack Query，避免用本地状态复制查询状态。
- 查询键包含所有影响结果的参数。仅在同一存储、同一目录翻页时复用旧列表，见 [useListFiles](src/hooks/use-storage.ts)。
- 需要取消请求时把查询的 `signal` 传给请求函数。自行管理的流或 Worker 在切换资源或卸载时取消任务或丢弃过期结果。

## 加载与反馈

- 首次加载用 `isPending`，仅在依赖数据的区域展示接近实际布局的 `Skeleton`。错误就近提示并提供重试，空结果单独展示。
- 后台刷新用 `isFetching`，保留已有内容并轻量提示。翻页、加载更多期间禁用对应按钮。
- 提交期间禁用对应按钮并显示 `Loader2`。同一区域只显示一个加载指示器，其他区域保持可交互。
- 行级操作只标记受影响的行。采用乐观更新时，失败必须回滚并提示用户。

## 功能说明

- 新增面向用户的功能时，同步补充简短介绍或操作教程，说明入口、典型用法和预期结果。独立教程应从相关用户指南链接。
