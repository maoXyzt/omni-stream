# 用示例体验卡片视图

三个练习共用这个目录。无需准备数据、配置 S3 或启用插件。

## 启动

下载并解压[仓库源码](https://github.com/maoXyzt/omni-stream/archive/refs/heads/main.zip)，或使用已有的仓库。在仓库根目录打开终端。若已安装 [uv](https://docs.astral.sh/uv/) 且发行版包含所需功能，运行：

```bash
uvx omni-stream serve ./docs/examples
```

**找不到教程中的按钮？** v0.19.0 尚未包含这些新功能。要运行当前源码，请先按 `Ctrl+C` 停止旧服务，再用 Node.js、pnpm 和 Rust 在仓库根目录执行：

```bash
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend build
cargo run -- serve ./docs/examples
```

## 选一个练习

打开 [OmniStream](http://127.0.0.1:28080/)，进入本地存储，点击下表中的文件名，再点 **Browse as cards**。保留当前 **Storage**，**Image root** 留空，图片会从同一目录读取。

| 打开文件 | 跟着教程操作 | 预期结果 |
| --- | --- | --- |
| `samples.jsonl` | [对比图片和蒙版](../image_compare_tutorial.md) | 第 2 条蒙版向右偏移 |
| `sampling.jsonl` | [抽样并检查图片](../parquet_rows_view_user_guide.md#跳转抽样与检查图片) | 第 11 条故意引用不存在的 `missing.svg` |
| `conversations.jsonl` | [查看多模态对话](../conversation_tutorial.md) | 第 1 条有两张图片和评分 0.95 |

练习结束后，在终端按 `Ctrl+C` 停止服务。
