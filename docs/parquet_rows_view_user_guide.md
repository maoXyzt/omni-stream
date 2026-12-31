# Rows View 配置写作指南

Rows View 将 Parquet、CSV、TSV、JSONL 或 JSON 对象数组中的每一行显示为卡片。规则决定要显示的列、显示方式和布局。

## 用两条记录试一试

1. 按[示例说明](examples/README.md)打开 `samples.jsonl`，点 **Images → Apply**。在 **Fields** 点 `note` 旁的图钉，桌面上可立即看到卡片顶部的值。点 **Apply** 保存，或点 **Cancel** 放弃草稿。
2. 点第一条的 **Compare**，把 B 改为 `mask`。点顶部右箭头到第二条，观察蒙版向右偏移。点链接图标分享，接收者可以在相同的记录和对比模式下查看字段。
3. 按 `Esc` 返回，高亮会留在第二条。点卡片顶部的取景框图标 **Focus record**，可逐条查看完整记录。没有图片时也能用。已选字段排在前面，其余字段仍可见。

在卡片页按 `?` 查看快捷键。`J` / `K` 按记录或抽样顺序前进、后退，`Enter` 打开 Focus，`C` 对比图片，`R` 查看原始 JSON，`G` 跳转。进入图片查看器后按 `?` 查看该模式的快捷键。

## 快速配置图片

例如，`train.jsonl` 在 `metadata` 存储中，`file_name` 列的值为 `000123.jpg`，实际图片在 `media` 存储的 `datasets/coco/train2017/` 目录。无需编辑规则：

1. 点击 **Browse as cards** → **Images**。界面根据当前页的列名和样本值建议图片字段。确认选中了 `file_name`，也可以选择多个图片字段。
2. 在 **Storage** 选择 `media`。在 **Image root** 输入 `/datasets/coco/train2017/`，或者点击 **Browse**，进入目标目录后点击 **Use this directory**。
3. 在 **Field settings** 选择要预览的字段，在 **Live preview** 核对样本图片和最终路径 `media:/datasets/coco/train2017/000123.jpg`。点击 **Apply** 应用到所有页。加载失败时，点击卡片的 **Configure image root**，用出错的图片重新检查路径。
4. 点击 **Copy link** 或复制地址栏链接。拥有相应访问权限的人打开链接即可还原页码、图片配置和已有规则。链接中包含字段名、存储名和目录，分享前请确认这些信息适合接收方。**Reset** 只移除图片配置，**Cancel** 放弃本次修改。

图片加载失败时，可点击 **Retry image** 重试单张，或用 **Copy image path** 核对路径。卡片图片开始加载后若超过 60 秒仍未完成，会释放加载名额并显示重试入口。当前页有图片加载失败时，**Retry failed** 只重试失败项。缩略图请求失败后不会自动下载大图，点击 **Open original** 可单独查看原图。

卡片、大图和对比视图会在加载失败时提示可能的原因。找不到文件时，用 **Configure image root** 核对卡片字段的目录和存储。遇到访问拒绝时，检查登录状态和对象读取权限。地址可访问但图片仍无法显示时，检查格式和文件是否损坏。

如果浏览器没有提供响应状态，可点击 **Diagnose image** 对失败的本站图片发起一次 HEAD 检查。这可能触发存储读取或缩略图生成。检查结果只反映当前请求，不能保证图片可以解码。外部链接不会自动探测。

如果通过 S3 浏览大量大图，建议管理员在配置文件的 `[thumbnails]` 下设置 `enabled = true`。默认关闭时，卡片进入可视区域后直接请求原图。启用后，卡片按显示大小选择缩略图，滚动时提前加载附近的图片。

图片根目录的含义：

| Image root | 解析基准 |
|---|---|
| 留空、`./` 或普通相对目录 | 同一存储从数据文件所在目录开始，跨存储从目标存储根目录开始 |
| `../images/` | 从上述基准向上一级进入 images，不允许越过存储根目录 |
| `/images/` | 目标存储根目录下的 images，包含 LocalFS 存储 |
| `s3://bucket/images/` | 按所选 S3 存储的桶配置解析 |

字段可以是路径字符串、含 `path`、`uri`、`url` 或 `src` 的对象，也可以是这些值的数组。字段中的绝对路径或 S3 URI 使用自身位置。快速配置中的外部 HTTP(S) 图片需点击 **Load external image** 才会请求。已有高级规则的路径语义不变。

### 不同字段的图片位于不同目录或存储

假设同一条记录里有原图 `source`、处理结果 `target` 和蒙版 `mask`，三个字段都只写了文件名。先勾选这三列，在 **Shared defaults** 选择 `media` 和 `/inputs/`。再从 **Field settings** 的下拉框切换字段。

| 字段 | 勾选项 | Storage | Image root |
|---|---|---|---|
| `source` | 无 | 继承 `media` | 继承 `/inputs/` |
| `target` | **Custom image root** | 继承 `media` | `/outputs/` |
| `mask` | **Custom storage** 和 **Custom image root** | `annotations` | `/masks/` |

- 两项可独立勾选。只改存储时，公共目录会按新存储重新解析。勾选自定义目录后留空表示使用数据文件所在目录（同存储）或存储根目录（跨存储），取消勾选才会恢复继承。
- 在字段设置中用 **Browse** 选择该字段的目录，核对 **Resolved path** 后点 **Apply**。同一字段的数组图片共用这项设置，调整字段顺序不会改变对应关系。
- **Views** 和分享链接都会保留字段设置。原有视图和链接仍可使用。某个存储不可用时，其他字段仍可预览，点击 **Configure image root** 可修复出错的字段。

## 对话与嵌套字段

**Fields** 和 **Images** 中的 **Nested fields** 支持展开对象和数组，搜索字段名即可定位子项。用对话气泡布局查看 OpenAI Messages、ShareGPT 对话和 Chosen / Rejected 回答。参考[多模态对话教程](conversation_tutorial.md)，用三条样本练习配置、对比和分享。

## 调整布局与字段

在 **Fields** 中试选 **Grid** 和 **Small**，桌面上可实时预览列数、卡片尺寸和字段。点 **Apply** 更新链接，点 **Cancel** 还原。卡片行号和复制按钮旁出现对勾表示复制成功。

- **List** 适合核对图文。宽屏左图右文，窄屏上下排列。**Grid** 适合查看多条图片记录，**Compact** 适合快速扫读元数据。用 **Small / Medium / Large** 调整缩略图大小和网格列宽。手机上点 **List · M** 等布局按钮可同时找到布局和尺寸。缩略图按比例完整显示，点击可查看原图。
- 字段名旁的 **…** 可以复制值或字段路径、隐藏字段、固定到卡片顶部，或把路径设为图片字段。隐藏会把当前卡片的其他字段（含折叠项）应用到所有记录。最多固定三个字段，链接和视图预设都会保留它们。
- 对象和数组点 **Expand** 后可逐层展开。长数组每次显示 20 项，复制字段值仍可获得完整内容。
- **Fields** 可以搜索、勾选字段。勾选的字段排在前面，拖动手柄或点击上下箭头调整顺序。**Clear** 清空选择，配置图片后可只看图片。**Apply** 将字段顺序应用到所有页，缺失字段显示为破折号。**Reset** 后点 **Apply** 清除固定字段并恢复自动选择，保留图片配置和高级规则。
- 例如，打开 **Images** 配好图片，切换到 **Grid**，在 **Fields** 里点 **Clear**，依次勾选 `caption` 和 `score`，再点 **Apply**。复制 **Copy link** 后，在其他浏览器打开也会显示相同的页码、布局、尺寸和字段顺序。实际列数会随屏幕宽度调整。
- 使用 **… → Advanced rules** 后，默认只展示已配置的图片和高级规则。显式选择的字段会显示在高级规则之前。隐藏字段只影响显示，不限制数据访问。

## 在其他文件复用视图

1. 在 `train.jsonl` 配好图片、展示字段、布局、尺寸和规则后，点 **Views**，输入名称（如 `COCO`），点 **Save**。同名时按钮显示 **Replace**，替换后绑定该视图的目录也会使用新配置。
2. 打开 `validation.jsonl`，点 **Views** → **Apply**。**Recommended** 优先列出图片字段、展示字段、规则引用的顶层字段都能匹配且所需存储可用的视图。匹配只使用已知列和当前页样本。缺少字段时可以手动应用，再调整配置。
3. 希望同目录的其他文件自动使用该视图时，点 **Auto-apply here**。每个存储的每个目录最多绑定一个视图，不包含子目录。再点 **Auto-apply on** 可关闭。只有打开不带查询参数的卡片页时才会尝试自动应用。已有布局、页码或记录位置等参数的链接优先。
4. **Reset view** 清除当前视图的图片、字段和规则并恢复默认布局，保留当前位置和已保存的视图。删除预设会同时解除它的所有目录绑定。

应用或保存预设后，桌面工具栏显示预设名。修改配置时会出现圆点，打开预设菜单点 **Revert** 还原，或点 **Update… → Replace** 覆盖。手机上点书签图标打开菜单。

视图保存在当前浏览器。**Copy link** 会把实际配置和当前位置写入链接，接收者不需要安装预设。之后修改或删除预设不会改变已经分享的链接。分享前请检查路径和规则是否包含敏感内容。**… → Advanced rules** 中原有的规则预设仍可单独使用。

## 跳转、抽样与检查图片

已配置图片时，点工具栏 **… → Check images** 可直接定位到检查区域。点 **Check page** 或 **Check sample** 后才会发起检查。

抽查第 1、11、21 条记录，找出缺图的那一条。

1. 按[示例入口](examples/README.md)启动服务，打开 `sampling.jsonl` → **Browse as cards**。
2. 点 **Images**，确认选中 `image`，点 **Apply**。
3. 点 **Sample**，选 **Method → Stride**，填入 **Start** 1、**Stride** 10、**Count** 3。
4. 点 **Check sample (3)**。应显示 **2/3 accessible**。第 11 条故意引用了不存在的 `missing.svg`。要保留报告，关闭窗口前点 **Export issues**。
5. 点 **Browse sample (3)**，再点两次右箭头（**Next sample**），依次跳到第 11、21 条。复制链接即可分享抽样顺序和当前位置。

| 在 Go to 或 Sample 中 | 操作 |
| --- | --- |
| 跳转或继续 | **Go to row** 输入行号，点 **Go**。**Resume** 返回此浏览器上次记录的位置 |
| 随机抽查 | **Random** 按钮随机跳一次。用 **Method → Random** 和固定 **Seed** 在相同范围重现抽样 |
| 检查当前页 | **Check page** 开始，**Cancel** 停止，**Retry requests** 重试失败项 |

<details>
<summary>范围与读取开销</summary>

每批最多 100 条。流式文件总数未知时仅在当前页抽样。直接跳转可能读取中间记录，远端存储可能产生费用。抽样时，进度和左右箭头会替代普通分页。点进度可调整抽样，点 **End sample**（手机上为 **End**）恢复普通分页。

HEAD 检查只验证访问权限和可用性，不能保证图片可解码。最多并发 3 个请求，每行每字段检查前 100 个有效路径，单次最多 1,000 项。外链和缺失路径不计入可访问率。分享报告前请检查其中的存储路径。

</details>

## 连续查看图片与分享位置

1. 在 **Images** 中选中多个图片字段后，拖动已选字段或用上下箭头排序。点击 **Apply** 保存。卡片按字段顺序和字段内的数组顺序排列图片。List 和 Grid 最多显示四张，Compact 显示首图。点击 `+N` 可从第一张折叠的图片开始查看。
2. 点击快速配置的图片进入大图浏览器。用左右箭头切换记录，可以跨页浏览。上下箭头在当前记录内切换图片，也可点击底部缩略图。切换记录时优先沿用相同字段和数组位置，找不到时提示并回退到该字段的首张图或记录中的首张图。没有图片的记录仍可继续翻阅。
   - 浏览器优先加载当前原图，暂停后台卡片的新图片请求。快速翻阅时，记录和分享链接立即更新，短暂停留后再加载图片。关闭大图后，卡片恢复加载。
   - 单图加载成功后，若同页下一条记录在相同字段和数组位置有可用图片，会低优先级预取一张最小缩略图。关闭缩略图、浏览器报告省流量模式或使用图片对比时均跳过预取。
3. 右侧信息区（窄屏在底部）跟随记录更新，优先使用 **Fields** 选中的字段。按 `I` 显示或隐藏信息，`+` 和 `-` 缩放，`0` 适应窗口，`R` 旋转。按 `Esc` 或点击关闭按钮回到最后查看的记录。高级规则内嵌的图片仍使用独立预览。
4. 点击卡片行号（例如 `#107`）复制记录链接。点击大图浏览器的 **Copy image link** 复制当前图片链接。两种链接均保留布局、图片配置、字段顺序和规则；接收者仍需有相应的存储权限，外部 HTTP(S) 图片需要手动确认加载。

记录号从 1 开始，指向文件中的位置。文件被重新生成或排序后，旧链接可能指向不同内容。链接不保存缩放、旋转或外部图片加载授权。

### 对比同一条记录中的两张图片

新手可以先跟着[两条样本的图片对比教程](image_compare_tutorial.md)检查颜色和蒙版错位。

用 **Images** 选好图片字段后，点击卡片图片进入大图浏览器。当前记录至少有两张图片时，点击 **Compare**。在底部切换对比模式。用顶部 A、B 下拉框选择字段和图片序号，也可对比同一数组中的不同图片。中间的双箭头可交换 A、B。

- **Side by side** 并排显示两张图，窄屏上下排列。
- **Slider** 用滑块分隔左侧 A 和右侧 B。拖动分隔线，或聚焦分隔线后用方向键微调，按 Home 或 End 移至两端。
- **Toggle** 点击 **Show B** 或 **Show A** 切换。按住空格临时查看另一张，松开恢复。
- **Overlay** 调整 B 的透明度，检查两图轮廓。
- **Mask** 按 B 的亮度给 A 叠加可调颜色的蒙版。

按 `1` 查看实际像素，点击锁图标可跨记录保持缩放和平移。按 `?` 查看快捷键，按 `V` 切换沉浸模式。**…** 内可检查像素、复制图片或路径、下载原图和打开所在目录。

用滚轮、加减按钮或键盘的 `+`、`-` 同步缩放。放大后拖动任意一张即可同步平移。单图和对比视图都可双击图片，在适应窗口和实际像素（1:1）之间切换，点击百分比或按 `0` 复位。两图各自保持宽高比，尺寸不同时底栏会显示两张图的分辨率。各自适应窗口时内容不一定逐像素对齐。

用顶部左右箭头切换记录，跨页保留两侧字段、数组序号和对比模式。某一侧缺图、加载失败或需授权时，先分开显示两侧，避免把其他图当作对比对象。图片可用后自动恢复所选模式。点击 **Single** 返回单图。

**Copy image link** 可分享当前记录、两侧选择、对比模式、分隔线位置、叠加透明度、蒙版颜色和切换模式下选中的图片。缩放、平移、临时空格切换和外部图片授权仅在本地生效。

## 查看与复制记录

每张卡片的 **Raw JSON** 显示当前记录的全部已解析字段，包括折叠或隐藏的内容。旁边的复制按钮直接复制整条记录。大整数（BigInt）转为十进制字符串，日期转为 ISO 字符串，二进制字节转为数字数组。复制结果用于查看解析后的值，无法保证保留源文件的格式或精度。

如果已经配置 **Images**，在 **Raw JSON** 中展开 **Image paths** 即可分别复制字段里的原路径和解析后的存储路径（例如 `media:/photos/a.jpg`）。复制路径不会请求外部图片。

## 在哪里粘贴规则

1. 打开数据文件，点击 **Browse as cards**。没有自定义规则时，页面直接显示默认卡片，按布局先显示最多 8 个（List）、3 个（Grid）或 4 个（Compact）字段，优先展示 caption、prompt 等文本。点击 **Show … more fields** 展开其余字段。对于识别出的媒体或 Markdown 字段，点击对应的 **Preview** 按钮再加载内容。
2. 点击 **… → Advanced rules** 打开规则编辑器。第一次编辑时，会根据列名和类型生成草稿。通过 **Presets** 加载或保存预设，通过 **Insert** 插入列和组件。
3. 把下面示例中的列名换成自己的列名，粘贴到编辑区。宽屏上可拖动分隔线调整编辑区和预览区大小，窄屏上用 **Editor** 和 **Preview** 切换。预览使用当前页第一行。窄屏上仅在切换到 **Preview** 时加载预览内容。输入空规则 `[]` 可预览默认卡片。
4. 点击 **Save**，规则会压缩到 URL 的 `?rows=` 参数中。可复制链接分享给有访问权限的人。**Cancel** 放弃草稿，**Reset** 清除已保存到当前链接的规则并恢复默认卡片。

---

## 1. 速查菜谱（8 个例子）

每条都是一个**完整可用**的配置。

### 1.1 只展示一列文字

```json
["prompt"]
```

### 1.2 一张图片

```json
[{ "image": "thumbnail" }]
```

### 1.3 左文右图（默认 flow 就够了）

```json
[
  { "from": "prompt", "width": "1fr" },
  { "image": "thumbnail", "width": "320px" }
]
```

如果想**强制不换行**（卡片再窄也保持一行，超出就 overflow），用显式 `row`：

```json
[{ "row": [
  { "from": "prompt", "width": "1fr" },
  { "image": "thumbnail", "width": "320px" }
] }]
```

### 1.4 列表里每张图都展示（3 列网格）

```json
[{ "image": "images.[*]", "layout": "grid", "columns": 3 }]
```

### 1.5 只展示前 3 张图

```json
[{ "image": "images.[0:3].[*]" }]
```

### 1.6 列里嵌套对象：取每个元素的 path 字段渲染成图

适用于 `images: List<{ path: string, ... }>`

```json
[{ "image": "images.[*].[path]" }]
```

### 1.7 把 metadata 列以 JSON 高亮显示

```json
[{ "highlight": "metadata", "lang": "json" }]
```

### 1.8 综合：每张卡片显示 prompt + 生成图 + 视频，各带标签

```json
[
  { "from": "prompt", "label": "Prompt" },
  { "image": "image", "label": "Generated" },
  { "video": "preview_video", "src": "../videos/{value}", "label": "Preview" }
]
```

---

## 2. Selector 语法（取值路径）

`from` 字段是一个**取值表达式**，描述怎么从一行里拿到你想展示的值。

| 写法 | 含义 |
|------|------|
| `prompt` | 取列 `prompt` 的值 |
| `image.path` 或 `image.[path]` | 列 `image` 是对象，取它的 `path` 字段 |
| `images.[0]` | 列 `images` 是列表，取第一个 |
| `images.[-1]` | 取最后一个（负数从末尾倒数） |
| `images.[*]` | 列表里**每个元素**都展示一份（关键操作） |
| `images.[0:3]` | 取前 3 个（切片，仍是列表） |
| `images.[0:3].[*]` | 前 3 个，每个展示一份 |
| `images.[5:]` | 从第 6 个开始的所有 |
| `prompt.[0:200]` | 字符串前 200 个字符 |
| `meta.tags.[*]` | 先取嵌套对象的字段，再展开列表 |
| `` `weird.col` `` 或 `"weird.col"` | 列名含 `.` / 空格等特殊字符时**包起来**（见下方铁律 4） |

**4 条铁律**：

1. 第一个 token 是**列名**，后面用 `.` 链接更深的访问。
2. 一条 selector 里 `.[*]` **最多出现一次**（多次是笛卡尔积，目前不支持）。
3. `.[:]` 不允许（含义模糊）。想"展示全部"用 `.[*]`，不是 `.[:]`。
4. **列名含特殊字符**（`.` / 空格 / `-` / `#` 等）时必须包起来：用反引号 `` `name` `` 最方便（在 JSON 里无需转义），双引号 `"name"` 也行但要 JSON-escape 成 `"\"name\""`。同样适用于嵌套字段：`` `weird.col`.[`sub.field`] ``。

---

## 3. Widget（渲染方式）

| widget | 用途 | 必填 | 可选 |
|--------|------|------|------|
| `default` | 文字 / 数字 / 对象的默认展示 | — | `maxHeight` |
| `highlight` | 代码高亮 | `lang` | `maxHeight` |
| `image` | 图片 | — | `src` |
| `video` | 视频（带控件、支持 Range） | — | `src` |
| `audio` | 音频 | — | `src` |
| `link` | 超链接 | — | `src` |
| `text` | 文本文件 | — | `lang`, `src`, `maxHeight` |
| `markdown` | Markdown 渲染（不支持 raw HTML） | — | `maxHeight` |

**`src` 是什么**：image/video/audio/link/text 的 URL/路径模板。字符串里的 `{value}` 在渲染时替换成 cell 的值；其他字符原样。例：

| `src` | 效果 |
|-------|------|
| 不写（缺省 `"{value}"`） | cell 值直接当作路径，相对路径锚到数据文件所在目录 |
| `"./images/{value}"` | 图片实际在源数据文件的 `images/` 子目录 |
| `"../edits/{value}"` | 在上一级的 `edits/` 目录 |
| `"https://cdn.example.com/{value}.png"` | 从 ID 列拼远程 CDN URL |
| `"/static/logo.png"` | 不含 `{value}`：所有行都展示同一路径（解析方式见下方 local / 非 local 规则，cell 值被忽略）|

路径以 `/` 开头时，当前 storage 是 local 的话会按 `local.root_path` 解释为宿主机绝对路径，再转换成 storage 内的相对 key；路径在 root 外会被拒绝。非 local storage 则去掉首斜杠后，按源数据文件所在目录解析。

如果资源位于另一个已配置的 storage，可在支持 `src` 的组件上指定 `storage`；相对路径仍相对于当前浏览的数据文件解析：

```json5
[
  { "image": "thumbnail", "storage": "media" },
  { "text": "caption_file", "storage": "documents", "src": "texts/{value}.md" }
]
```

省略 `storage` 时使用当前 jsonl/parquet 的 storage。指定不存在的 storage name 会在卡片中显示错误，并不会发出文件请求。

**`lang` 取值**：常见的 `json` / `python` / `typescript` / `sql` / `bash` / `yaml` / `markdown` / `html` 都支持，没注册的 lang 退化为纯文本。

---

## 4. 必备约定（不会变的 7 条）

1. **顶层 JSON 数组就是一个 flow 容器**：所有 widget **横向排**，挤不下自动换行。不用写 `{ "kind": "flow", "children": [...] }`。
2. **想要"新的一行"就用显式容器**：`{ "row": [...] }` / `{ "column": [...] }` / `{ "grid": [...] }` 三者都自带 `width: 100%`，在父 flow 里**强制占满整行**。`row` 还会强制内部不换行（卡片窄就 overflow）。
3. 字符串 `"foo"` ≡ `{ "from": "foo" }`，是最短的 atom 简写。
4. `{ "image": "x" }` ≡ `{ "show": "image", "from": "x" }`。所有 widget 都能这么简写。
5. `{ "row": [...] }` ≡ `{ "kind": "row", "children": [...] }`。`flow` / `column` / `grid` 同理。
6. 缺省渲染是 `default`，不用写 `"show": "default"`。
7. **每个 atom widget 自动标出自己读的列名**：不写 `label` 时，渲染层会把 selector 根列名当默认 label 显示在 widget 上方；想自定义就显式写 `"label": "Generated"`。Container 没有列绑定，省略 label 就不显示。

**直觉记忆**：把每张卡片想成 CSS `flex-wrap: wrap`；想要"分段"就用容器，每个容器自动起新一行。

---

## 5. 常见错误模式（AI 最容易写错的）

| 你想做的 | 写错了 | 正确 |
|----------|--------|------|
| 代码高亮 | `{ "highlight": "code" }` | `{ "highlight": "code", "lang": "python" }`（`lang` 必填） |
| 列表全部展示 | `{ "image": "images.[:]" }` | `{ "image": "images.[*]" }` |
| 第一张图 | `{ "image": "images[0]" }`（缺前面的 `.`） | `{ "image": "images.[0]" }` |
| 给单值加 layout | `{ "image": "thumb", "layout": "grid" }` | 单值用不上 layout；想多个就把 selector 改成 `.[*]` 结尾 |
| 给文字加 src | `{ "from": "prompt", "src": "../{value}" }` | `src` 只能在 image/video/audio/link/text 上用 |
| 把 layout 写在容器里给 atom | `{ "row": [...], "layout": "grid" }` | row 是容器，不接 layout；要网格用 `{ "grid": [...], "columns": 3 }` |
| 列名含 `.` 时直接写 | `{ "from": "weird.col" }`（会被解析成"列 weird → 字段 col"） | `` { "from": "`weird.col`" } ``（反引号包起来） |

**3 条 cross-field 规则**（最容易漏，AI 体外校验时重点看）：

- `lang` 仅允许在 `show: "highlight"` 或 `show: "text"` 时出现；highlight 必填，text 可选。
- `src` 只能在 image / video / audio / link / text 上出现。
- `layout` / `columns` / `gap` / `empty` **要求 selector 里写了 `.[*]`**，否则报错（因为只有一个值，谈不上排布）。

---

## 6. 不支持的功能（让 AI 不要尝试）

- 多个 `.[*]` 串联（笛卡尔积）。
- 条件渲染 / filter（`.[?expr]` 是预留语法，未实现）。
- 跨行聚合、排序、筛选。
- 自定义 widget。
- Markdown 里的 raw HTML。

---

## 7. 给 AI 的 prompt 模板（直接复制）

```
你要为 OmniStream 的 Rows View 写一份 JSON 配置。完整规则如下：

<<<在这里粘贴本文件第 1-6 节的全部内容>>>

我的数据文件有这些列（来自 schema）：
- prompt: string
- images: List<struct{ path: string, width: int }>
- clip_path: string
- metadata: struct<...>
- code: string

我想要的展示效果是：
<<<用你自己的话描述，例如：
左边竖向展示 prompt（窄字段）和 code 字段以 python 高亮；
右边以 3 列网格显示 images.path 对应的图片；
最下方完整展示 metadata 的 JSON。>>>

请只输出 JSON 数组，不要 markdown 代码块包裹，不要解释。
确保符合「常见错误模式」和「3 条 cross-field 规则」。
```

填充两个 `<<<...>>>` 区块后整段发给 AI 即可。

---

## 附：编辑技巧

**JSON5 友好**：编辑器接受 **JSON5** 输入——可以写 `// 行注释` / `/* 块注释 */`、尾逗号、不带引号的 key、单引号字符串，方便给规则加批注。Save 时会通过 `JSON5.parse → JSON.stringify` 规范化为严格 JSON 再压进 URL，**注释会被剥除**，所以注释只用于编辑时辅助、不要寄希望于长期保留。

**预设（Presets）**：点击顶部工具栏的 **Presets**，可以把当前规则保存成命名预设（存浏览器 localStorage）。打开下一个文件时，对话框会把每条预设跟文件的列名做匹配：完全适用的会排到最前面并打绿色 ✓，缺列的会显示 `N/M`，让你一眼挑出"现成能用"的那一套。

**AI 协作**：顶部工具栏的 **AI prompt** 按钮把本文件第 1-6 节 + 当前 schema 拼成一段提示词，复制粘到 ChatGPT/Claude 让它直接产出 JSON 即可。
