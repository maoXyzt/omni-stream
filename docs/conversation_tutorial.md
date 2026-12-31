# 在对话中查看图片和评分

第一条对话中，用户给出两张图片，助手描述颜色变化。卡片下方的评分来自嵌套字段 `metadata.score`。

![对话中的两张图片及评分 0.95](images/conversation.png)

## 试一试

1. 按[示例入口](examples/README.md)启动服务，打开 `conversations.jsonl` → **Browse as cards**。
2. 点击布局栏的对话气泡图标 **conversation layout**。
3. 点 **Images**，确认已选中 `image` 和 `↳ messages[].content[].image_url`，点 **Apply**。
4. 点 **Fields** → **Clear**，搜索 `score`，勾选 `metadata` 下的 `score`，点 **Apply**。
5. 核对第 1 条有青绿色和黄色两个圆，评分为 **0.95**。向下滚动查看另外两种格式。

| 记录 | 对话格式 | 观察重点 |
| --- | --- | --- |
| 第 1 条 | OpenAI Messages | 点击黄色圆形再点 **Compare**，可对比两张图。序号为 4 和 2，因为文本块也占数组位置 |
| 第 2 条 | ShareGPT | 图片替换了提问中的 `<image>` 占位符 |
| 第 3 条 | 偏好对比 | **Chosen** 和 **Rejected** 在宽屏并排、窄屏上下排列 |

<details>
<summary>找不到嵌套图片字段？</summary>

在 **Images → Nested fields** 中展开 `messages[]` → `content[]`，勾选 `image_url` 即可，无需再选子项 `url`。`↳` 表示嵌套字段，`[]` 表示按顺序展开数组。顶层字段名中的点号保留原义。

字段树从当前页取样，最多显示 300 个嵌套字段、深入 8 层，每个数组取前 24 项发现字段。实际展开每一步最多保留 4,096 个值。可以翻到包含目标字段的页面再配置，或用 **Raw JSON** 核对结构。

</details>
