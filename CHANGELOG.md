# 更新日志

这里记录用户可见的变化。v0.18.0 及更早版本见 [GitHub Releases](https://github.com/maoXyzt/omni-stream/releases)。

## [Unreleased]

## [0.23.0] - 2027-01-01

### 卡片视图模板

- 在 **Views** 中可以把常用布局和字段导出为 JSON 模板，导入其他数据集时按字段名或别名自动匹配。遇到歧义可手动选择，宽表支持搜索列名。应用前可用当前页第一条记录预览实际卡片布局。([#120](https://github.com/maoXyzt/omni-stream/pull/120)、[#122](https://github.com/maoXyzt/omni-stream/pull/122))
- 点 **Browse online templates (GitHub)** 可按需浏览图片对比、图像编辑、对话等 8 个模板。浏览器仅在打开在线库后访问 GitHub，字段匹配在本地完成。下载的模板会校验版本，离线时可用缓存或导入本地 JSON。([#121](https://github.com/maoXyzt/omni-stream/pull/121)、[#122](https://github.com/maoXyzt/omni-stream/pull/122))
- 应用模板时沿用当前图片存储、根目录和匹配字段的独立设置。导出模板时不包含这些路径或样本值。分享链接保留实际视图配置，接收者无需下载模板。含高级规则的视图请用 **Copy link** 分享。([使用教程](https://github.com/maoXyzt/omni-stream/blob/v0.23.0/docs/parquet_rows_view_user_guide.md))

## [0.22.0] - 2027-01-01

### Parquet 卡片预览

- 在 **Fields** 中选择字段后，列表、网格和紧凑布局按需读取所选列、置顶列和图片列，减少浏览宽表时的传输量。查看 Raw JSON、复制整行或进入查看器时会补读完整记录。([#118](https://github.com/maoXyzt/omni-stream/pull/118))
- 新增 **Quick filter**，可按顶层数字、文本或布尔字段筛选，点击匹配行号跳转到原始记录，或从命中结果中随机抽取最多 10 条。分享链接会保留筛选条件、扫描范围、抽样种子和当前行。筛选值会写入 URL，请勿输入密钥等敏感信息。([#119](https://github.com/maoXyzt/omni-stream/pull/119))
- 筛选时可利用 Bloom Filter 和页面索引跳过无关数据，并显示索引覆盖情况、请求次数和请求字节数。每次最多扫描 10,000 行、请求 32 MiB 数据，点 **Scan next range** 可继续扫描下一段。([#119](https://github.com/maoXyzt/omni-stream/pull/119))

## [0.21.1] - 2027-01-01

### 安全更新

- 更新 Rust 和前端依赖，修复涉及 JSON 解析、TLS 证书验证、HTTP/2 和前端工具链的已知安全问题。建议处理不可信文件或使用 S3 的用户升级。([#112](https://github.com/maoXyzt/omni-stream/pull/112)、[#113](https://github.com/maoXyzt/omni-stream/pull/113))

### 新增

- 右键文件可复制相对路径、预览链接和 Python 或 curl 示例。勾选多个文件后可批量复制路径或导出 CSV 清单。在 **Go to path** 粘贴 S3 URI 可切换到匹配的存储。([#109](https://github.com/maoXyzt/omni-stream/pull/109))
- 点 **Search across pages** 按名称、扩展名、大小和修改日期跨页搜索，可选择包含子目录并限制请求次数。分享链接只保存搜索条件，打开链接后需手动启动搜索。([#110](https://github.com/maoXyzt/omni-stream/pull/110))
- 在图片预览中点 **Open gallery** 跨页看图，固定参考图后可逐张对比。也可勾选两张图片，点 **Compare images** 查看差异并分享当前对比链接。([#111](https://github.com/maoXyzt/omni-stream/pull/111))

### 升级提示

- 从源码构建需要 Rust 1.94.1 或更高版本。使用预编译程序或 Python wheel 无需安装 Rust。使用 DuckDB 或 Lance 的用户请同步更新对应插件。DuckDB 查询结果中的 128 位整数以十进制字符串返回，几何数据只显示字节数。([#113](https://github.com/maoXyzt/omni-stream/pull/113))

## [0.21.0] - 2027-01-01

### 新增

- 在卡片上点 **Focus record** 或按 `Enter` 逐条查看完整记录，按 `J` / `K` 前后浏览。可以从卡片直接对比两张图片，复制链接分享当前记录和对比模式。([#106](https://github.com/maoXyzt/omni-stream/pull/106))
- **Fields** 支持预览布局、尺寸和字段顺序，并可将最多三个字段固定到卡片顶部。点 **Apply** 更新链接，点 **Cancel** 放弃草稿。已保存的视图支持查看和撤销修改。([#106](https://github.com/maoXyzt/omni-stream/pull/106)、[#107](https://github.com/maoXyzt/omni-stream/pull/107))

### 改进

- 工具栏提供 **Go to** 和 **Sample**，手机上可在同一个菜单调整布局和尺寸。从 **…** 菜单可打开高级规则和图片可用性检查。嵌套字段可以逐层展开，长数组每次显示 20 项。([#107](https://github.com/maoXyzt/omni-stream/pull/107))
- 临时打开样本以外的记录时，关闭查看器会回到原抽样位置。分享查看器链接也会保留返回位置。([#108](https://github.com/maoXyzt/omni-stream/pull/108))
- **Copy value** 将二进制数据复制为字节数组。字段内二进制数据合计超过 1 MiB 时会提示下载原文件。([#108](https://github.com/maoXyzt/omni-stream/pull/108))

### 修复

- 修复存储列表加载较慢时共享图片对比可能丢失配置的问题，以及关闭弹窗后卡片导航快捷键失效的问题。([#108](https://github.com/maoXyzt/omni-stream/pull/108))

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
