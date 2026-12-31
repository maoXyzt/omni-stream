# Rows View Schema 设计 Spec

## 0. 目标与非目标

**目标**

* 用**三个正交维度**描述一行卡片：
  - **Selector**：从行里抽取值的路径表达式（含字段访问、下标、切片、遍历）；
  - **Widget**：把单个值渲染成什么 UI；
  - **Container**：多 widget 之间的布局，默认 `flow`（flex-wrap 横向流），显式容器 `row` / `column` / `grid` 各起一行。
* 三个用户场景一并解掉：
  - list 字段每元素展示 —— selector 用 `.[*]`；
  - 行内多列布局 —— 默认就是 flow，多个 widget 自动横向排，超宽换行；想要"严格不换行"用 `row` 容器；
  - 视频 / 音频 / 链接 / 高亮代码 —— widget 集合扩到 7 个。
* URL 分享 wire format：LZString 压 canonical JSON 写入 `?rows=` 参数。

**非目标**

* 多个遍历步的笛卡尔积（parse-time 拒绝，未来评估）。
* Selector 中的 filter / predicate（`.[?expr]` 留作未来语法位）。
* 跨行聚合、排序、筛选。
* 可视化编辑器（schema 钉稳后单独排期）。

---

## 1. Selector — 取值表达式

Selector 是一个字符串 DSL，描述如何从一行里抽取一个或多个值。canonical form 里仍以**字符串**存储（不预解析成 AST），URL 短，错误信息能指回原始字符。

### 1.1 EBNF

```
selector    := root step*
root        := IDENT | STRING             // 列名含特殊字符时用 STRING
step        := '.' IDENT                  // field shortcut
             | '.' '[' bracketExpr ']'    // explicit bracket form
bracketExpr := '*'                        // 遍历 (fan-out)
             | INTEGER                    // index (可为负数)
             | slice
             | IDENT                      // field (与 .IDENT 等价)
             | STRING                     // 含特殊字符的 key
slice       := INTEGER? ':' INTEGER?      // 至少一边有值，'.[:]' 是错的
IDENT       := [A-Za-z_][A-Za-z0-9_]*
INTEGER     := '-'? [0-9]+
STRING      := '"' ... '"'                // JSON 风格转义 (\" \\ \n \r \t \uXXXX \/)
             | '`' ... '`'                // 反引号原文 (无转义)，JSON-嵌入友好
```

**两种 STRING 形式区别**：
* 双引号 `"..."` 支持 JSON 风格转义；放在 JSON 字符串里要二次转义，写起来累。
* 反引号 `` `...` `` 内部不解释任何转义，所见即所得；放在 JSON 字符串里**无需转义**，更适合手写或贴给 AI。
* 列名极少出现反引号，真碰到了就用双引号回退。

**转义示例**：

| selector 源字串 | 解析后的 column / key |
|----------------|----------------------|
| `"a\"b"` | `a"b` |
| `"a\\b"` | `a\b` |
| `"line1\nline2"` | `line1` + 换行 + `line2` |
| `"中"` | `中` |
| `` `a\nb` `` | `a\nb`（反引号下 `\n` 是字面量两个字符） |
| `` `with"quotes` `` | `with"quotes`（反引号内双引号无需转义） |

### 1.2 操作语义

| 形态 | 名字 | 输入 | 输出 |
|------|------|------|------|
| `IDENT` 或 `STRING` | root | 一行上下文 | 该行同名列 / 字段的值 |
| `.IDENT` 或 `.[IDENT]` 或 `.[STRING]` | field | object | object[key]，缺失为 `undefined` |
| `.[INTEGER]` | index | list / string | 元素；负数 = `len + n`；越界为 `undefined` |
| `.[a:b]` | slice | list / string | 子列表 / 子字符串；负数同 Python |
| `.[*]` | 遍历 (fan-out) | **list 专用** | 把链分裂成 N 条，下游 step 对每个元素重复执行；widget 也对每个元素渲染一次 |

**重要细则**

* `slice` 的两端**不能同时缺省**。`.[:]` 在解析期就报错；想"全部"请用 `.[*]`（遍历）。
* 一条 selector 链中**最多一个 `.[*]`**。多个遍历步是笛卡尔积，parse-time 拒绝。
* **`.[*]` 仅适用于 list**。对 string / object / 标量使用 → 渲染期视为空列表，按 `empty` 占位渲染（不允许字符串拆字符这种隐式行为，避免列类型变化导致渲染剧变）。
* 其他数据类型不匹配（对非 object 取 field、对非 list 取 index/slice 等）→ 渲染期返回 `undefined`，widget 显示对应 placeholder，**不抛出**。
* 选择器中的 `IDENT` 不区分列名 / 字段名 —— 第一个 token 是列名，后续 `.x` 是 field；语义靠位置而非命名约定。

### 1.3 例子

| selector | 含义 |
|----------|------|
| `prompt` | 列 `prompt` 的值 |
| `image.[path]` | object 列 `image` 的 `path` 字段 |
| `image.path` | 同上（field shortcut） |
| `images.[0]` | list 列 `images` 的第一个元素 |
| `images.[-1]` | 最后一个 |
| `images.[*]` | 遍历：每个元素一份渲染 |
| `images.[0:3].[*]` | 前 3 个，每个一份渲染 |
| `images.[*].[path]` | 每个元素的 `path` 字段，分别渲染 |
| `prompt.[0:200]` | prompt 的前 200 个字符 |
| `metadata.tags.[*]` | object 列 `metadata` 的 `tags` 字段（应为 list），每元素一份 |
| `` `weird.col` `` 或 `"weird.col"` | 列名含 `.` / 空格等特殊字符时用反引号或双引号包起来 |
| `` `col with space`.[*] `` | 同上 + 后续 step 正常拼 |

### 1.4 错误消息

Parser 抛出的错误**带 selector 字符串中的字符 offset**，编辑器可以高亮：

```
images.[:]: slice must have at least one bound (col 8)
images.[*].tags.[*]: at most one [*] per selector (col 17)
images.[abc:5]: slice bounds must be integers (col 8)
```

---

## 2. Widget — 渲染器

封闭集合，8 个。

| widget | 描述 | 选项 |
|--------|------|------|
| `default` | `formatCell` 风格的纯文本；primitive 原样，object/list 走多行布局；与表格 Data tab 一致 | `maxHeight` |
| `highlight` | `highlight.js` 语法高亮 | `lang` (必填), `maxHeight` |
| `image` | `<img>`；value 是 path 字符串，或 `{path|uri|url|src}` 的 object | `src` |
| `video` | `<video controls>`，支持 Range | `src` |
| `audio` | `<audio controls>` | `src` |
| `link` | `<a href>`，URL 与显示文本一致 | `src` |
| `text` | 按 storage 路径渐进读取并显示文本文件 | `lang`, `src`, `maxHeight` |
| `markdown` | 最小 markdown 子集（粗/斜/标题/列表/inline code/链接），渲染前 DOMPurify 净化 | `maxHeight` |

* `default` 覆盖纯文本 / 原始字符串 / 美化 JSON 三种用例：对 object/array value 自动走 `formatCellExpanded`。
* `highlight` 的 `lang` 必填，typical values：`json`, `python`, `typescript`, `sql`, `bash`, `yaml`, `markdown`, `html`。未注册的 `lang` 退化为纯文本。
* `markdown` 实现约束：使用 `marked` (或等价) 解析 → `DOMPurify` 净化 → 注入 DOM。**GFM 表格 / fenced code 语法高亮均不启用**（要语法高亮请直接用 `highlight` widget；要表格暂时用 `default` 看 raw JSON）；不允许 raw HTML、`<script>` / `<iframe>` / 事件属性等任何脚本注入面。
* **`src` URL 模板**（image/video/audio/link/text 共用）：字符串里的 `{value}` 在渲染期替换成 cell 值，其余字符原样；其他 `{...}` 序列不识别，留作字面量。缺省 `src` 是 `"{value}"`（cell 值直接当路径）。相对路径锚到**源数据文件所在目录**（无论 parquet / jsonl / 其他行式格式），`..` 弹栈不可越过 storage root。以 `/` 开头的值在 local storage 中按 `local.root_path` 解释为宿主机绝对路径并转换为相对 key；超出 root 的路径拒绝请求。非 local storage 中则去掉首斜杠后，仍按源文件目录解析。
* **`storage` 覆盖**：image/video/audio/link/text 可选配置 `storage` 名称；省略时使用当前浏览的 parquet/jsonl 所属 storage。配置后只切换请求使用的 storage，`src` 相对路径仍以当前源数据文件目录为基准。名称不在 storage roster 中时渲染为错误，不发起请求。
  典型用法：`{value}` 直用 / `./images/{value}` 移到 sibling 目录 / `https://cdn/{value}.png` 拼远程 URL。

---

## 3. 节点模型（canonical form）

```ts
type Node = AtomNode | ContainerNode

interface BaseNode {
  /// 显示在节点上方的小标签。**Atom 节点省略时,渲染层自动用 selector 的
  /// 根列名作为默认 label**——让每个 widget 都能标出"我读的是哪一列",
  /// 不用手工设。显式 `label` 仍然优先。Container 不绑定单列,省略即不
  /// 显示。
  label?: string
  /// 作为 row/grid 子节点时的轨道尺寸：'1fr' | '320px' | 'auto'
  width?: string
}

type Widget =
  | 'default'
  | 'highlight'
  | 'image'
  | 'video'
  | 'audio'
  | 'link'
  | 'markdown'
  | 'text'

interface AtomNode extends BaseNode {
  /// Selector 字符串，见 §1
  from: string
  /// 缺省 'default'
  show?: Widget
  /// widget 选项
  lang?: string        // highlight (必填)
  src?: string         // image / video / audio / link / text — URL/path 模板，{value} 占位，缺省 "{value}"
  storage?: string      // src widget 使用的 storage；缺省为当前数据文件的 storage
  maxHeight?: string   // default / highlight / markdown / text
  /// selector 含 `.[*]` 时，多元素之间怎么排
  layout?: 'column' | 'row' | 'grid'
  /// layout='grid' 时的列数
  columns?: number
  gap?: string
  /// 遍历的列表为空 / 缺失时的占位文案，缺省 '(empty)'
  empty?: string
}

interface ContainerNode extends BaseNode {
  kind: 'flow' | 'row' | 'column' | 'grid'
  children: Node[]
  columns?: number     // grid only
  gap?: string
}
```

**四种 container 行为对照**：

| kind | CSS 模型 | 占空间 | 用途 |
|------|----------|--------|------|
| `flow` (默认) | `flex; flex-wrap: wrap` | 跟随父布局 | 横向排列，挤不下自动换行 |
| `row` | `flex; flex-wrap: nowrap; width: 100%` | **占满整行** | 必须放在同一行（不换行）的强约束 |
| `column` | `flex; flex-direction: column; width: 100%` | **占满整行** | 强制纵向堆叠的一段 |
| `grid` | `display: grid; grid-template-columns: repeat(N, 1fr); width: 100%` | **占满整行** | N 等分网格 |

任何**显式**容器（`row` / `column` / `grid`）都自带 `width: 100%`，**等价于"在父 flow 中起新的一行"**。不显式包容器就跟前后兄弟一起 flow 横排。

### 3.1 节点形态自描述

**顶层 JSON 数组本身就是一个 flow 容器**（横向排，超宽自动换行），不需要额外包成 `{ "kind": "flow", "children": [...] }`。下面的形态判定只对容器内部的子节点 / 顶层数组的元素生效。

不需要 `kind` 字段区分 atom：

* 有 `children` → container（`kind` 选 flow/row/column/grid，缺省 flow）；
* 有 `from` 或是裸字符串 → atom；
* 两者都没有 → 错误。

### 3.2 校验规则

#### 3.2.1 三条 cross-field 规则（**最容易漏，AI 体外校验也应重点检查**）

1. **`lang`** 仅允许在 `show: "highlight"` 或 `show: "text"` 时出现。换言之：
   * 用了 highlight → 必须给 `lang`；
   * 用了 text → `lang` 可选；
   * 其他 widget → 不许给 `lang`。
2. **`src` 仅** `show ∈ {image, video, audio, link, text}` 时允许。其他 widget（含 default / highlight / markdown）写 `src` 直接报错。
3. **`storage` 与 `src` 同范围**：仅 `show ∈ {image, video, audio, link, text}` 时允许；必须是非空字符串，且运行时必须匹配已配置的 storage name。
4. **`layout` / `columns` / `gap` / `empty` 要求 selector 里含 `.[*]`**。没有遍历步意味着 atom 只产出一个值，谈不上"多元素排布"，写这些字段会被 parse-time 拒。

#### 3.2.2 其他字段级校验

| 规则 | 错误 |
|------|------|
| atom 的 `from` 必须是非空字符串且通过 §1 parser | `"from": <parser error>` |
| atom 的 `show` 必须在 widget 集合内 | `"show" must be one of [default, highlight, ...]` |
| `maxHeight` 仅 `show ∈ {default, highlight, markdown, text}` 允许 | `"maxHeight" not allowed on show="<x>"` |
| `columns` 仅当 `layout='grid'`（atom）或 `kind='grid'`（container）时允许 | `"columns" only allowed on grid layout` |
| `columns` 必须是正整数 | `"columns" must be a positive integer` |
| container 的 `children` 必须是数组 | `"children" must be an array` |
| container 的 `kind` 必须是 `flow` / `row` / `column` / `grid` | `"kind" must be one of flow \| row \| column \| grid` |
| 出现未知字段 | `unknown field "<x>" on <kind>` |

---

## 4. Sugar（仅输入解析）

校验器同时接受 sugar 与 canonical。保存到 URL **统一 desugar 到 canonical**。

### 4.1 裸字符串 → default-widget atom

```
"prompt"  ≡  { "from": "prompt" }
```

### 4.2 单键对象 = widget / container shortcut

对象**只含一个**「键名等于某个 widget 或 container」时展开：widget 名对应 atom，container 名对应 container。

| 写法 | canonical |
|------|-----------|
| `{ "image": "thumb" }` | `{ "from": "thumb", "show": "image" }` |
| `{ "highlight": "code", "lang": "py" }` | `{ "from": "code", "show": "highlight", "lang": "py" }` |
| `{ "video": "clip", "src": "../clips/{value}" }` | `{ "from": "clip", "show": "video", "src": "../clips/{value}" }` |
| `{ "row": [a, b] }` | `{ "kind": "row", "children": [a, b] }` |
| `{ "flow": [a, b] }` | `{ "kind": "flow", "children": [a, b] }` |
| `{ "column": [a, b] }` | `{ "kind": "column", "children": [a, b] }` |
| `{ "grid": [a, b], "columns": 2 }` | `{ "kind": "grid", "columns": 2, "children": [a, b] }` |

剩余键原样并入。**消歧规则**：若对象同时含 `show` 或 `kind` 字段，按 canonical 处理；tag-key sugar 不触发。

**冲突核对**（tag 名 vs 字段名）：widget 集 = `{default, highlight, image, video, audio, link, markdown, text}`；container 集 = `{flow, row, column, grid}`；字段集 = `{from, show, lang, src, storage, maxHeight, layout, columns, gap, empty, label, width, children, kind}`。三个集合**完全不相交**，单键 sugar 无歧义。

### 4.3 顶层 / 嵌套数组 → flow 容器

* 顶层数组的元素**逐个 desugar**，作为 canonical `Node[]` 序列化；UI 渲染时这些节点处在隐式的 flow 容器里（横向排列、超宽换行）。
* 嵌套位置出现的数组（如 `{row: ["a", "b"]}` 里的 `children`、container 的 children）**隐式视为 flow 容器**。

### 4.4 已评估、故意排除的 sugar

* ❌ **自动遍历**（atom 的 `from` 指向 list 列就自动加 `.[*]`）：列类型变了会静默改变渲染。强制显式 `.[*]`。
* ❌ **path-keyed 形态** `{ "row.0": ... }`：插入 / 重排成本高。
* ❌ **多个 widget tag 共存**（如 `{ image: "...", highlight: "..." }`）：parse-time 拒绝。

---

## 5. 解析流程

```
input (unknown)
  │
  └─ parseNode (递归)
       │
       ├─ string → atom with default widget
       │
       ├─ array → column container
       │
       ├─ object with `children` → container
       │
       ├─ object with single widget-tag key → atom with that widget
       │
       └─ object with `from` (+ optional `show`) → atom
            │
            └─ parseSelector(from) → 校验 selector 语法
                 │
                 └─ 收集 selector 中 `.[*]` 是否出现 → 用于 layout 字段允许性校验
```

错误带 path：`nodes[1].children[0]: invalid selector "images.[:]" — slice must have at least one bound (col 8)`.

---

## 6. URL 存储

图片快速配置独立使用 `images` 参数，值为通过 `URLSearchParams` 编码的 JSON。示例为解码后的内容：

```json
{"v":1,"fields":["file_name","mask"],"storage":"media","root":"/datasets/train/"}
```

`fields` 保存 1 至 32 个顶层字段原名，按字面值读取。未设置字段覆盖时继续写入 v1，所有字段共用一个存储和根目录。默认卡片优先展示选中字段的图片，其他字段仍可展开。若链接同时含有 `rows`，先展示快速配置的图片，再按原规则渲染。应用或重置图片配置保留当前 `page` 和 `rows`，规则编辑器也保留 `images`。无法解析的配置或不可用的存储会提示重新配置。接收者仍须具备对应存储的访问权限。

有字段覆盖时写入 v2。每个覆盖项必须对应一个已选字段，字段名不可重复，至少指定非空的 `storage` 或字符串 `root` 之一。省略的属性继承公共配置，显式空字符串目录按该字段最终使用的存储解析。字段名按字面值匹配，不依赖数组顺序。

```json
{"v":2,"fields":["source","target","mask"],"storage":"media","root":"/inputs/","overrides":[{"field":"target","root":"/outputs/"},{"field":"mask","storage":"annotations","root":"/masks/"}]}
```

视图预设使用相同的编码。目录自动应用会检查各字段实际使用的存储和目录配置。遇到不可用的存储时，手动打开的链接仍可展示其他字段，不会把失败的字段回退到公共存储。

记录和大图定位使用以下可选查询参数。

| 参数 | 语义 |
| --- | --- |
| `row` | 从 1 开始的绝对记录号，优先于 `page`。普通翻页清除定位参数。 |
| `viewer=1` | 有有效记录号和图片配置时打开大图浏览器。 |
| `field` | `images.fields` 中的字段原名，按字面值匹配。 |
| `index` | 字段内的位置，从 1 开始，保留数组空项占据的下标；单张图片取 1。 |

对比视图沿用 `field` 和 `index` 作为 A，另用 `fieldB` 和 `indexB` 指定 B。`compare` 可取 `split`、`slider` 或 `toggle`。`divider` 是分隔线百分比（1 至 99 的整数，默认 50），`side=b` 表示切换模式默认显示 B。两侧必须是已配置的字段，且字段名和序号不能同时相同。无效对比参数回退到单图。记录内缺失选定序号时保留请求的位置。退出大图或手动翻页会清理对比参数。链接不包含实际图片路径值。

例如在已配置 `photos` 字段的链接上追加 `&row=107&viewer=1&field=photos&index=3`，打开第 107 条记录的 `photos[2]`。定位参数不包含记录的具体图片路径。首次从卡片打开浏览器增加一条历史记录，内部切换记录和图片只替换当前历史条目。关闭后回到最后查看的记录。

高级规则沿用原有 URL 格式：

```
?rows = LZString.compressToEncodedURIComponent(JSON.stringify(canonicalNodes))
```

* `from` 字段存的是 selector **源字符串**（不是 AST），URL 短、可读、可粘贴。
* canonical Node 序列化时**仅写非默认字段**（`show: 'default'` 不写，省字符）。
* **编辑器输入接受 JSON5**：textarea 里可以写 `// 行注释` / `/* 块注释 */` / 尾逗号 / 不带引号的 key / 单引号字符串。校验、Format、Save 全部走 `JSON5.parse → JSON.stringify` 通道，URL / canonical 输出依然是**严格 JSON**，注释只在编辑时存在,持久化会被剥除。
* **卡片布局**通过独立查询参数分享。`layout` 为 `list`（默认）、`grid`、`compact`，`size` 为 `s`、`m`（默认）、`l`。默认值省略，未知值回退到默认值。变更单项保留其余参数，包括 `page`、`images` 和 `rows`。
* **字段选择**由顶层查询参数 `fields` 保存为有序 JSON 字符串数组，独立于 `images` 内的同名属性。按字面键名读取，重复只保留首次出现，缺失值显示破折号。空数组隐藏所有普通字段。未指定或解析失败时使用自动展示。显式选择的字段追加在图片之后、高级规则之前，原规则内容保持不变。URL 不写入记录值。
* **默认卡片**优先显示文本与常用元数据，随后是普通字段、向量与元数据对象。List、Grid、Compact 分别先展示最多 8、3、4 个字段，其他字段按需展开。默认布局不写入 URL，媒体和 Markdown 内容由用户主动展开。解码失败时保留错误提示。
* **首次点击 … → Advanced rules** 时，前端按文件 schema 预填一份「每列一个 widget」的 sugar 草稿;若草稿里出现 image/video/audio/link/text widget,会在顶部加一段 JSON5 注释解释 `src` 字段省略时的默认行为 (`"{value}"`),并示范远程 URL / 同级目录 / 绝对 key 三种覆盖写法。该草稿一旦 Save 就规范化进 URL,后续行为同上。

---

## 7. 完整示例

**Sugar 形态**（用户在编辑器里写的）：

```jsonc
[
  // flow 默认：prompt + 缩略图自动横向排，挤不下换行
  { "from": "prompt", "width": "1fr" },
  { "image": "thumbnails.[0]", "width": "120px" },

  // 显式 row：强制 N 张图同一行，超宽 overflow（不换行）
  { "row": [
    { "image": "images.[0]" },
    { "image": "images.[1]" },
    { "image": "images.[2]" }
  ]},

  // 显式 grid：每张图遍历一份，固定列数
  { "image": "images.[*].[path]", "layout": "grid", "columns": 3 },

  // 显式 column：把 video + 它的标签纵向粘在一起
  { "column": [
    { "video": "clip_path", "src": "../clips/{value}" },
    { "highlight": "metadata", "lang": "json" }
  ]},

  // 长文本截断单独一行
  "description.[0:200]"
]
```

**Canonical 形态**（URL 里的）：

```json
[
  { "from": "prompt", "width": "1fr" },
  { "from": "thumbnails.[0]", "show": "image", "width": "120px" },
  {
    "kind": "row",
    "children": [
      { "from": "images.[0]", "show": "image" },
      { "from": "images.[1]", "show": "image" },
      { "from": "images.[2]", "show": "image" }
    ]
  },
  {
    "from": "images.[*].[path]",
    "show": "image",
    "layout": "grid",
    "columns": 3
  },
  {
    "kind": "column",
    "children": [
      { "from": "clip_path", "show": "video", "src": "../clips/{value}" },
      { "from": "metadata", "show": "highlight", "lang": "json" }
    ]
  },
  { "from": "description.[0:200]" }
]
```

---

## 8. 实现拆分

1. **selector 模块**：tokenizer + recursive-descent parser + AST + offset-aware errors + 单测。约 100 行 + 测试。
2. **schema 层**：types + `parseRules` + sugar desugar + widget tag-key 单键展开 + 形状校验。约 150 行 + 测试。
3. **渲染层**：`RowsView.tsx` 替换为递归 `renderNode(node, row, context)`；新增 `WidgetDefault` / `WidgetHighlight` / `WidgetImage` / `WidgetVideo` / `WidgetAudio` / `WidgetLink` / `WidgetMarkdown`；container 三种；selector 求值器（输入 row + AST → value or value[]，遇遍历步返回 array）。
4. **编辑器**：现有 textarea + JSON 校验 + selector 错误指到字符 offset。后续 YAML / 结构化编辑器单独排。

## 快速配置图片的加载策略

每个 Rows View 最多同时加载 6 张快速配置的卡片图片，可见项优先。缩略图在滚动区域上下各预取 240 CSS 像素，原图仅在可见时加载。离开预取范围的待加载项会退出队列。请求宽度按显示宽度乘设备像素比计算，目标上限为 640，再向上匹配服务端缓存档位，超出范围时使用最大档。布局放大时可升级档位。

缩略图服务关闭或格式不支持时直接使用原图。缩略图请求失败需手动重试或打开原图。外部 HTTP(S) 地址仍需明确授权。悬停尺寸来自原图的自然尺寸或单图记录中的正整数 `width` 和 `height`，不额外请求文件元数据。队列和重试状态不写入分享链接。
