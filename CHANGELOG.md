# 更新日志

这里记录用户可见的变化。v0.18.0 及更早版本见 [GitHub Releases](https://github.com/maoXyzt/omni-stream/releases)。

## [Unreleased]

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
