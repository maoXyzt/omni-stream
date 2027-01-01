# 在线视图模板

在卡片页点 **Views → Browse online templates (GitHub)**，搜索并点 **Preview**。确认字段和图片位置后点 **Apply template**。也可以下载任意模板 JSON，在 **Views → Import template** 中打开。

## 添加模板

1. 在 Views 中给当前视图命名，点 **Export template**。把文件保存到 `templates/分类/名称.json`，分类和文件名只用小写英文字母、数字和短横线。
2. 可选填一句 `description` 和字段别名 `aliases`，参见 [Image Caption](aigc/image-caption.json)。省略 `fields` 可自动选列。只有纯图片或对话布局可以把 `fields` 设为空数组。不填写存储、目录、凭据或数据值。每个模板名称唯一，文件最大 32 KiB。
3. 在仓库根目录用 Node.js 24 执行 `node templates/index.mjs`。将模板和生成的 `templates/index.json` 一起提交。运行 `node templates/index.mjs --check` 可检查一致性。

合入 main 后即可从在线模板库刷新，无需发布新程序。浏览器按需请求公开索引和选择的文件。模板不会打包到可执行文件中。
