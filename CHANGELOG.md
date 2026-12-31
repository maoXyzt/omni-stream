# 更新日志

这里记录用户可见的变化。v0.18.0 及更早版本见 [GitHub Releases](https://github.com/maoXyzt/omni-stream/releases)。

## [Unreleased]

## [0.20.0] - 2026-12-31

### 新增

- 在 **Views** 中保存卡片布局、图片配置和规则，跨文件复用或在指定目录自动应用。每个图片字段都可以单独指定存储和根目录。([#97](https://github.com/maoXyzt/omni-stream/pull/97)、[#99](https://github.com/maoXyzt/omni-stream/pull/99))
- 支持并排、滑块、切换和叠加对比图片。可同步缩放和平移、调整蒙版颜色和透明度，并在切换记录时锁定视野。([#100](https://github.com/maoXyzt/omni-stream/pull/100)、[#102](https://github.com/maoXyzt/omni-stream/pull/102))
- 可以按抽样顺序浏览记录，通过链接分享抽样顺序和当前位置，还能批量检查图片路径是否可访问。([#103](https://github.com/maoXyzt/omni-stream/pull/103))
- 卡片支持查看嵌套字段和多模态对话。可用[示例数据](https://github.com/maoXyzt/omni-stream/tree/v0.20.0/docs/examples)练习图片对比、抽样和对话浏览。([#104](https://github.com/maoXyzt/omni-stream/pull/104)、[#105](https://github.com/maoXyzt/omni-stream/pull/105))

### 改进

- 大图查看器优先加载当前图片，快速翻页时减少中间请求。图片加载失败时可查看原因、检查路径或修正根目录。([#101](https://github.com/maoXyzt/omni-stream/pull/101))

### 升级提示

- 原有视图和分享链接仍可使用。新链接会包含实际视图配置，分享前请检查存储路径和规则是否含敏感信息。接收者仍需具备读取权限。
- 手动诊断或批量检查本站图片会发起 HEAD 请求，可能触发存储读取或缩略图生成。检查通过仅表示可访问，不能保证图片可解码。

## [0.19.0] - 2026-12-30

### 新增

- 数据集卡片可以从不同存储加载图片，支持本地绝对路径，并可通过链接分享图片配置。([#92](https://github.com/maoXyzt/omni-stream/pull/92))
- 可以调整卡片布局和字段顺序、分享布局，并查看单行原始 JSON。([#93](https://github.com/maoXyzt/omni-stream/pull/93))
- 数据集图片查看器支持跨行浏览，分享链接可以直接定位到某条记录或其中一张图片。([#94](https://github.com/maoXyzt/omni-stream/pull/94))
- 新增中英文文档目录 `/docs`。从文件浏览器打开目录，即可复制 `/docs/raw.md` 指南链接，供其他项目引用图片、音视频和 HTML 报告。([#95](https://github.com/maoXyzt/omni-stream/pull/95))

### 改进

- 数据集卡片按需加载可视区域附近的图片，限制并发请求。图片加载失败或超过 60 秒未完成时，可以单张重试，或用 **Retry failed** 只重试当前页的失败项。([#96](https://github.com/maoXyzt/omni-stream/pull/96))

### 修复

- 修复 S3 目录翻页时的游标问题。分页栏现在会明确显示是否还有下一页。([#91](https://github.com/maoXyzt/omni-stream/pull/91))

### 升级提示

- 启用缩略图后，卡片在缩略图加载失败时不再自动下载原图。需要查看原图时，点击 **Open original**。([#96](https://github.com/maoXyzt/omni-stream/pull/96))
- 文件浏览器会向 GitHub 查询最新稳定版，发现新版时在「…」菜单显示小圆点。成功结果在浏览器中缓存 24 小时，失败后 1 小时内不再自动查询。无法访问 GitHub 时仍可浏览文件，也可从菜单手动重试。([#95](https://github.com/maoXyzt/omni-stream/pull/95))
- 文档目录和引用指南公开可读。文件及目录列表仍遵循原有的读取权限。([#95](https://github.com/maoXyzt/omni-stream/pull/95))
