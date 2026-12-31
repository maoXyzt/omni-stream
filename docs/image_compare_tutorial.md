# 找出错位的蒙版

第 2 条记录的蒙版向右偏移了 80 像素。左边露出青绿色，右边的粉红色超出了圆形。

![第 2 条记录的蒙版错位](images/image-mask-comparison.png)

## 试一试

1. 按[示例入口](examples/README.md)启动服务，打开 `samples.jsonl` → **Browse as cards**。
2. 点 **Images**，确认已选中 `source`、`result` 和 `mask`，点 **Apply**。
3. 点击第 1 条的青绿色圆形，点 **Compare**。
4. A 选 `source`，B 选 `mask`。点 **Mask**，把透明度调到 60%。此时蒙版应正好覆盖圆形。
5. 点顶部右箭头切换到第 2 条，对照上图检查两侧边缘。

## 还可以试试

| 想做什么 | 操作 |
| --- | --- |
| 对比处理前后的颜色 | 将 B 改为 `result`，选 **Overlay**，拖动透明度滑块，观察圆形从青绿色变成黄色 |
| 查看原图颜色 | 保持 B 为 `result`，打开 **… → Show pixel inspector**，指向圆心。A 和 B 的 RGB 分别是 `115, 210, 194` 和 `255, 209, 102` |
| 连续检查同一区域 | 按 `1` 查看实际像素，放大并拖动，开启 **Lock viewport** 后切换记录。按 `0` 复位 |
| 分享问题记录 | 点 **Copy image link**。链接保留记录、字段、对比模式、颜色和透明度，缩放和平移只在本地生效 |

<details>
<summary>换用自己的图片时</summary>

- 可[按字段配置存储和目录](parquet_rows_view_user_guide.md#不同字段的图片位于不同目录或存储)。Mask 使用存储内的灰度图，白色区域着色，黑色或透明区域不着色。外部 B 图会回退到并排显示。
- 两图居中显示，不会自动对齐内容。可在 **…** 中检查尺寸和宽高比。窄屏上 Overlay 和 Mask 分别是第 4、5 个模式，锁定按钮在 **…** 中。
- **Copy image** 复制原图解码后的 PNG，不含叠加效果。超过 16,777,216 像素或无法使用剪贴板时，请选 **Download original**。

</details>
