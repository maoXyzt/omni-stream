# 跨项目引用 OmniStream 资源

通过 `GET {base}/raw/{storage}/{key}` 可以流式读取本地或 S3 上的原文件。下面以图片为例，视频、音频、HTML 报告和其他文件使用同一套路径规则。

给接入项目的 agent：先查找项目已有的 OmniStream 配置和 URL 构造函数。若没有，集中实现一个函数，业务数据保留原始的 `storage` 和 `key`，渲染时再拼 URL。这样切换部署地址或改用缩略图时，无需重写数据。

如果通过 OmniStream 的固定链接获取本文，可从链接末尾去掉 `/docs/raw.md` 得到服务的 `base`（保留代理前缀）。请确认使用资源的浏览器也能访问该地址。下文的示例域名和存储名仅作演示。

## 显示一张原图

```text
{base}/raw/{storage}/{key}
```

例如，浏览器能访问的服务地址为 `https://files.example.org/omni`，存储名为 `team photos`，文件为 `图/a #1+50%.jpg`。应生成以下地址：

```text
https://files.example.org/omni/raw/team%20photos/%E5%9B%BE/a%20%231%2B50%25.jpg
```

- `base` 取自可信部署配置，保留反向代理前缀，不带查询参数或片段。跨服务页面直接写 `/raw/...` 会请求页面自己的域名。远程用户浏览器里的 `127.0.0.1` 指向用户自己的机器。
- `storage` 是 OmniStream 配置的存储名。即使使用默认存储，也要把名字写进路径。可访问 `GET {base}/api/storages`，从 `storages` 中选择匹配且 `valid=true` 的 `name`。需要默认存储时读取顶层 `default`。
- `key` 优先使用 `GET {base}/api/list?storage=...` 返回的文件条目 `entries[].key`，无需再拼目录。只有源路径时按下表转换。无法确定映射时，向项目维护者确认。

| `/api/storages` 返回的存储信息 | 源文件 | 原始 key |
| --- | --- | --- |
| 本地 `local.root_path=/srv/data` | `/srv/data/run/1.jpg` | `run/1.jpg` |
| 单桶 `s3.bucket=photos` | `s3://photos/run/1.jpg` | `run/1.jpg` |
| 多桶 `s3.bucket=null` | `s3://photos/run/1.jpg` | `photos/run/1.jpg` |

表中的 `null` 是 API 的 JSON 返回值。要在 TOML 中启用多桶模式，请省略 `bucket` 或设置 `bucket = "*"`。

本地文件须确认位于挂载根目录内，再按路径组件求相对路径。S3 须核对端点和桶。不要把任意绝对路径或完整 URL 直接交给构造函数。

## 可复制的构造函数

输入未经 URL 编码的字符串。存储名整体编码，文件路径按 `/` 拆分后逐段编码一次。文件名中的字面量 `%20` 应变成 `%2520`。拒绝空段、`.` 和 `..`，避免浏览器改变路径。

### JavaScript

```js
function omniRawUrl(base, storage, key) {
  const parts = [storage, ...key.split('/')]
  if (parts.some(p => !p || p === '.' || p === '..' || /[\\/]/.test(p))) {
    throw new Error('Invalid OmniStream storage or file path')
  }
  return base.replace(/\/+$/, '') + '/raw/' + parts.map(encodeURIComponent).join('/')
}

// 在公开可读的页面中使用
// imageElement.src = omniRawUrl(base, storage, row.key)
```

### Python

```python
from urllib.parse import quote

def omni_raw_url(base: str, storage: str, key: str) -> str:
    parts = [storage, *key.split("/")]
    if any(p in ("", ".", "..") or "/" in p or "\\" in p for p in parts):
        raise ValueError("Invalid OmniStream storage or file path")
    return base.rstrip("/") + "/raw/" + "/".join(quote(p, safe="") for p in parts)
```

## 在页面中引用资源

对于允许公开读取的文件，可直接使用下面的标签。示例假设存储名为 `local`。

```html
<img src="https://files.example.org/omni/raw/local/run/1.jpg" alt="第 1 帧" loading="lazy">
<video src="https://files.example.org/omni/raw/local/run/clip.mp4" controls preload="metadata"></video>
<audio src="https://files.example.org/omni/raw/local/run/audio.ogg" controls preload="none"></audio>
<a href="https://files.example.org/omni/raw/local/run/report.html">查看可信报告</a>
```

### 图片

- **少量原图、查看细节**：公开可读时直接把原图 URL 赋给 `<img src>`。原图按原格式返回，浏览器需要支持该格式。
- **大量图片的列表**：若部署已启用缩略图，列表用 `{base}/api/thumb/{逐段编码的 key}?storage={编码后的存储名}&w=320`，配合 `loading="lazy"`，点击再打开原图。缩略图默认关闭。可用列表中的 `last_modified` 作为编码后的 `v` 参数，源图更新时同步更新它，否则长期缓存可能展示旧图。

### 视频和音频

把 URL 直接赋给播放器，让浏览器按需发送 `Range` 请求并支持拖动进度条。避免先下载完整文件再创建 Blob。该路径不转码，浏览器必须支持源文件的容器和编码。

### HTML 报告和数据文件

以 HTML 类型返回的 `run/report.html` 在浏览器直接打开时，其中的 `./1.jpg` 会解析到同一存储的 `run/1.jpg`。直接打开的 HTML 可以在 OmniStream 同源下执行脚本，仅对可信内容使用这种方式。对不可信内容使用隔离的预览环境。

在报告中用 `fetch('./metrics.json')` 读取同目录数据。其他站点用脚本读取文件或访问画布像素时，需检查跨域策略。能够在 `<img>` 中显示图片并不保证脚本能读取其内容。

### 浏览目录

`GET {base}/raw/local/run/` 和 `GET {base}/raw/local/run?ls` 都返回目录 JSON。用 `entries[].name` 取得文件名，结合 `is_dir` 区分子目录，将名称接到原始目录路径后再编码。若有 `next_token`，将其作为查询参数 `page_token` 的值编码后请求下一页，保留目录尾部的 `/` 或 `?ls`。

## 需要鉴权的资源

当 `auth.enabled=true` 且 `public_read=false` 时，普通 `<img>`、`<video>` 和 `<audio>` 无法设置 Bearer 请求头。让业务后端校验用户的资源访问权限，向固定的 OmniStream 地址附加 `Authorization: Bearer <token>` 并流式转发响应。前端使用业务服务的资源地址。音视频代理还应转发请求的 `Range`，保留响应状态码和 `Content-Range`、`Accept-Ranges`、`Content-Type` 等响应头。不要把共享令牌写进 URL、页面或前端配置。

## 验证

用实际图片 URL 发起 GET，例如：

```sh
curl -sS -D - -o /dev/null --range 0-15 "$IMAGE_URL"
```

检查 HTTP 200 或 206、响应类型和浏览器实际显示效果。若返回目录 JSON，检查是否漏掉文件名、末尾多了 `/` 或带了 `?ls`。若返回 HTML，检查是否请求了业务站点或遗漏代理前缀。401 检查读鉴权，404 核对存储、桶前缀和重复编码。命令行成功但页面失败时，检查浏览器网络面板、HTTPS 混合内容和页面的 `img-src` 策略。
