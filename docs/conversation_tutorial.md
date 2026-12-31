# 在卡片中查看多模态对话和嵌套字段

这个示例用三条记录演示如何检查一段图文对话、核对 ShareGPT 的图片位置和比较两个候选答案。只需配置一次图片字段。

## 1. 打开示例

将 [conversations.jsonl](examples/image-compare/conversations.jsonl)、[source.svg](examples/image-compare/source.svg) 和 [result.svg](examples/image-compare/result.svg) 放在同一存储的同一目录。已有仓库的用户可直接打开 `docs/examples/image-compare/conversations.jsonl`。

点击 **Browse as cards**，在布局工具栏选对话气泡图标 **conversation layout**。当前页包含常见对话字段时，图标会高亮提示。查看器按记录识别格式，普通记录仍按常规卡片显示。切换布局不修改原始数据。

## 2. 配置两种图片来源

点击 **Images**。保留当前 Storage 和空的 Image root，确认选中以下两项，然后点击 **Apply**。

- `image` 是第二条记录的顶层图片字段。
- `↳ messages[].content[].image_url` 是第一条记录的嵌套字段。若未自动选中，在 **Nested fields** 展开 `messages[]` 和 `content[]`，勾选 `image_url`。示例使用带 `url` 的对象，选中父项即可。

`↳` 标记嵌套选择，`[]` 按原顺序展开数组。顶层名称中的点号仍按字面含义处理。不同来源可在 **Field settings** 中独立指定 Storage 和 Image root。外部 HTTP(S) 图片仍需点击确认。

## 3. 添加评分并核对结果

打开 **Fields**，点击 **Clear**，搜索 `score`，选中 `metadata` 下的 `score`，点击 **Apply**。评分显示在每条对话下方。

![对话中的两张图片及嵌套评分](images/conversation.png)

- 第一条是 OpenAI 风格的 `messages`。System 给出要求，User 的 Before 和 After 分别对应青绿色和黄色圆，Assistant 说明颜色变化。下方评分为 0.95。
- 第二条是 ShareGPT 风格的 `conversations`。Human 和 GPT 显示为 User 和 Assistant。配置好的 `image` 或 `images` 图片按顺序替换 `<image>` 占位符。
- 第三条的 `prompt` 下面显示 **Chosen** 和 **Rejected**。宽屏并排，窄屏上下排列。候选答案可为字符串或消息列表。

点击第一条中的黄色圆，选择 **Compare**。两张图片的序号是 4 和 2，文本块也占据原数组位置。点击 **Copy image link**，在新标签页打开即可核对布局、嵌套选择和对比位置。要给其他文件复用设置，打开 **Views** 保存预设。

字段树从当前页样本生成，最多显示 300 个嵌套字段，最多深入 8 层，每个数组取前 24 项做发现。实际展开每一步最多保留 4,096 个值。若某个字段未出现，可以翻到包含该字段的页面再配置。用 **Raw JSON** 核对未识别的结构或原始数组顺序。
