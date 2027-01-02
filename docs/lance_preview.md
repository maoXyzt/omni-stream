# Lance 数据集与数据文件预览

## 先确认已安装 Lance

运行 `omni-stream plugin list`。若没有 Lance，请按[插件指南](plugins.md)安装并重启。也可以在数据集的父目录运行 `uvx --from 'omni-stream[lance]' omni-stream serve .`。检查 `GET /api/server` 中的 `lance_enabled` 是否为 `true`。

从源码构建时先安装 `protoc`，构建前端后运行 `cargo build --release --features lance --bins`。

## 选择预览入口

在 LocalFS 或 S3 存储中，点击 `.lance/` 目录进入文件列表，可以继续浏览 `_versions/`、`data/` 等子目录。目录工具栏的 **预览数据集（Preview dataset）** 打开数据集预览；点击 `data/` 下的单个 Lance v2 数据文件则打开文件预览。两种入口默认打开 **Schema**，展示行数、列数、字段类型以及字段是否允许为空。目录摘要包含版本和分片数，文件摘要包含文件格式版本和大小。切换到 **Data** 时才读取记录。

| 入口 | 表格内容 | 如何读行数 |
| --- | --- | --- |
| `example.lance/` → **Preview dataset** | 所选快照中的有效记录，可跨多个分片。首次打开时读取最新版本，后续翻页使用同一版本。 | **Rows** 表示该快照的有效记录总数。 |
| `example.lance/data/part.lance` | 当前文件中的物理行。也可直接打开存储中独立的 Lance v2 数据文件。 | **Physical rows** 只统计当前文件，可能包含快照中已删除的行。 |

例如，版本 1 在同一个分片中写入 ID 1 和 2，版本 2 删除 ID 1。此时打开数据集会看到 ID 2；如果原分片仍在，打开它会看到 ID 1 和 2。

## 用卡片查看图片和文本

1. 进入 `experiments/train.lance/`，点 **以卡片浏览（Browse as cards）**。也可以在 **Schema** 里先勾选字段，再打开卡片。
2. 点 **图片（Images）**，选择图片路径字段。例如字段值是 `images/01.jpg`，图片在 `experiments/images/01.jpg` 时，图片根目录留空即可。图片在其他存储时，选择对应存储并指定根目录。
3. 在 **字段（Fields）** 里选 `prompt` 等信息，切换到网格或点图片对比。点 **复制链接（Copy link）** 分享当前视图。对方需要有对应存储的访问权限。

数据集链接固定快照版本，例如 `/r/local/experiments/train.lance/?version=7&layout=grid`。旧版本不可用时，可点 **打开最新版本**，保留视图设置，但记录位置可能变化。单个物理文件的链接没有末尾的 `/`，也没有版本保证。

### 先筛选，再选择显示字段

例如，只看评分不低于 90 且带有“夜景”描述的图片。

1. 打开 `.lance/` 数据集的卡片视图，点 **筛选（Filter）**，选择 `score`、`≥`，输入 `90`。
2. 点 **添加条件**，选择 `caption`、**包含**，输入 `夜景`，点 **应用**。最多 4 个条件，需全部满足。
3. 在 **字段（Fields）** 中只选 `id` 和 `caption`。筛选仍使用 `score`，卡片按需读取选中的列、固定字段和图片路径。查看原始 JSON 时再读取该行的全部可预览字段。

行号、跳转和抽样以筛选结果为准。**清除筛选** 会回到完整快照的第一页。复制链接会包含条件和输入值，请勿填入敏感信息。视图预设不保存筛选条件。

可筛选顶层整数、浮点数、布尔和文本字段。文本包含区分大小写，`%` 和 `_` 按字面匹配。暂不支持带句点或反引号的字段名、保留列及单个物理文件。匹配超过 10 万条或超出读取预算时会报错，结果不会截断。

### 图片直接存在字段里怎么办？

进入 **以卡片浏览** 即可。系统最多抽查前 4 个顶层 `Binary` 或 `LargeBinary` 字段的前 2 行，自动展示识别出的静态 JPEG、PNG 和 WebP 图片。无需配置图片根目录。若样本为空，点 **内嵌图片（Embedded images）** 手动勾选字段，也可以取消勾选。支持与路径图片一起查看和对比。

卡片按需加载最长边 512 像素的缩略图，点击查看原图。复制链接会保留所选字段。原始 JSON 不包含图片字节。外置 Lance Blob 和嵌套二进制字段暂不支持。单张图片最多 4 MiB，宽高各不超过 8192 像素，总像素不超过 1200 万。读取时还受 Lance 解码预算限制。

向量可在字段中手动选择。遇到过大的记录，可减少所选字段，后续记录的行号不变。

## 分页与字段显示

在 **Schema** 中勾选要查看的列，再切换到 **Data**。表头复选框可全选或清空，默认选中所有可预览列。未勾选的字段不参与行解码。单行超限时，可以回到 **Schema** 取消勾选长文本或向量列，再查看其余字段。

- 手动清空选择后，**Data** 暂时禁用。如果所有列都不可预览，仍可进入 **Data** 查看行号和 `(value omitted)` 占位符。
- 默认每页 10 行。一次读取超过预览限制时，从 10 行缩到 5 行，仍超限时缩到 1 行。表格按实际页长更新页码和总页数。单行仍超限时，界面显示行号及触发的限制，可通过分页控件返回或跳过该行。
- 表格保留字段名和类型。数字、字符串、布尔值、时间类型，以及长度不超过 2,048 的定长数值向量可直接查看。二进制和不定长嵌套字段等未读取的列显示 `(value omitted)`。
- 超出 JavaScript 安全整数范围的整数，以及 Arrow Decimal 列的值，以十进制字符串返回，保留原始精度。

## 接口与边界

以下示例假设已配置名为 `local` 的存储，路径相对于该存储的根目录。

```http
GET /api/lance/example.lance?storage=local&offset=0&limit=10
GET /api/lance/example.lance?storage=local&version=7&image_field=3&offset=0&thumbnail=true
GET /api/lance/example.lance/data/part.lance?storage=local&physical=true&offset=0&limit=10
```

- 将 `schema_only=true` 与 `filter=[{"field":"score","op":"ge","value":"90"}]` 一起传入（请求时 URL 编码）。`matches` 返回快照中从 0 开始的逻辑行位置，`total` 仍为快照总行数。支持 `eq/ne/gt/ge/lt/le/contains/null/notNull`，空值判断用空字符串作为 `value`。条件总计最多 2048 字节，单个值最多 256 字节。
- 用同一 `version` 和 `indices=[2,9]` 读取命中行，可同时传 `columns` 做列投影。每次最多 20 个严格递增的位置，不能与分页范围混用。筛选只扫描条件和逻辑行位置，独立进程的 Rust 堆预算为 96 MiB，存储读取预算仍为 32 MiB。
- `image_field` 使用 Schema 中标记为 `embedded: true` 的字段 ID，每次读取一行一列。数据集需传 `version`，物理文件需传 `physical=true`。省略 `thumbnail` 获取原图。不能同时指定 `columns`、`limit` 或 `schema_only=true`。
- `schema_only=true` 时忽略 `columns` 参数，只返回摘要与完整字段定义，`rows` 为空。每列的 `id` 是 Lance 顶层字段 ID，可能不连续。空列名在界面上用字段 ID 标识，响应保留原名。
- 读取数据行时，`columns` 可传入经 URL 编码的字段 ID 数组，例如 `[0,3]`。请从对应快照或物理文件的摘要获取 ID。选列结果去重并按原字段顺序返回。省略参数时沿用默认预览，空数组、未知 ID 或不可预览列返回 HTTP 400。
- `offset` 从 0 开始，`limit` 范围为 1–20。数据集响应包含 `version`，后续请求可传入该值以读取同一快照。物理文件响应包含 `file_format`，只接受无快照版本的请求。
- 每次请求的存储读取预算为 32 MiB，展示预算为 4 MiB。超限返回 HTTP 413，由前端缩小页长重试。服务按行消费解码结果，累计 JSON 到达展示上限时停止读取后续行。
- Data 请求由独立的 Lance 插件进程读取，最多 4 个请求并发。每个子进程在读取阶段同时存活的 Rust 堆分配上限为 4 MiB，包含 Arrow 解码缓冲区。下一次分配会超出预算时，子进程在分配前退出，服务返回 HTTP 413。读取同一压缩块也会占用预算，因此较短的行仍可能触发限制。JSON 展示缓冲区单独计量，进程基础开销和原生压缩库的内部工作内存另计。
- 预览沿用存储后端的只读权限和路径检查。引用外部数据路径的 Lance 数据集暂不支持。
