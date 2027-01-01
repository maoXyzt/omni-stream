# 文件浏览器实用操作

## 复制路径与导出清单

1. 右键单个文件，选 **Copy as → Relative path** 获取相对存储根目录的路径，或选 **Preview URL** 分享预览页面。**Copy raw URL** 指向文件内容。Python 和 curl 示例不包含令牌，受保护的文件需要自行配置鉴权。
2. 勾选多个文件，打开 **Copy / export**。选 **JSON / Python list** 可直接粘贴到代码中，路径按列表顺序排列。S3 文件还可以复制为一行一个的 URI。
3. 选 **Export selection as CSV** 下载所选文件的清单，包含勾选后被筛选条件隐藏的文件。目录工具栏的 **… → Export visible page as CSV** 只导出筛选后的当前页，包含目录。CSV 对可能被表格软件解释为公式的文本添加单引号，保留原始路径请用 JSON。

在 **Go to path** 粘贴 `s3://photos/train/001.jpg`，检查 **Open in** 指向正确的存储后提交。文件直接打开预览，目录可加末尾的 `/`。多个端点有同名桶时请先选对端点。已有读取权限仍然适用。
