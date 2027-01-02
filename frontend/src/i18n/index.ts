import { preview } from './preview'
import { dataset } from './dataset'
import { useSyncExternalStore } from 'react'
import { browser } from './browser'

const messages = {
  ...browser,
  ...preview,
  ...dataset,
  'Resize folder sidebar': '调整文件夹侧栏宽度',
  'Resize file list': '调整文件列表宽度',
  'Loading page {0}…': '正在加载第 {0} 页…',
  'Page {0} unavailable': '无法查看第 {0} 页',
  '{0} item{1}': '{0} 项',
  'Move {0} file{1}': '移动 {0} 个文件',
  '{0} files': '{0} 个文件',
  'Copied {0} paths': '已复制 {0} 个路径',
  '{0} copied': '已复制{0}',
  'Opened {0} in {1}': '已在 {1} 打开 {0}',
  Small: '小',
  Large: '大',
  "(root)": "（根目录）",
  "folder": "文件夹",
  "name": "名称",
  "path": "路径",
  "currently asc": "当前为升序",
  "currently desc": "当前为降序",
  "They are part of the path and may cause an S3 path mismatch.": "这些字符属于路径的一部分，可能导致 S3 路径不匹配。",
  "Maximum {0} per file.": "每个文件最大 {0}。",
  "Upload {0} file{1}": "上传 {0} 个文件",
  "Select all {0} on this page": "全选本页 {0} 个文件",
  "{0} selected": "已选 {0} 项",
  "Failed to load {0} metadata": "无法加载{0}元数据",
  "Failed to refresh {0} metadata": "无法刷新{0}元数据",
  "The {0} metadata request failed.": "请求{0}元数据失败。",
  "Ready": "就绪",
  "Searching…": "正在搜索…",
  "Complete": "搜索完成",
  "Request limit reached · partial results": "已达到请求上限 · 部分结果",
  "Entry or match limit reached · partial results": "已达到扫描或匹配上限 · 部分结果",
  "Repeated cursor · partial results": "分页游标重复 · 部分结果",
  "For S3, s3:ListBucket only lists object names; previewing requires s3:GetObject (and kms:Decrypt for SSE-KMS).": "在 S3 中，s3:ListBucket 仅可列出对象名称，预览还需要 s3:GetObject 权限（使用 SSE-KMS 时还需 kms:Decrypt）。",
  "compact": "紧凑",
  "conversation": "对话",
  "{0} layout": "{0}布局",
  "Move {0} up": "上移 {0}",
  "Move {0} down": "下移 {0}",
  "Pin {0} to header": "将 {0} 固定到顶部",
  "View {0} more images": "再查看 {0} 张图片",
  "Copy {0} path": "复制{0}路径",
  "{0} line{1} skipped": "已跳过 {0} 行",
  "{0} line{1}": "{0} 行",
  "{0} node{1} — valid": "{0} 个节点，验证通过",
  "{0} preset{1} fit{2} this file": "有 {0} 个预设适用于此文件",
  "Explicit links take priority.": "优先使用链接中的设置。",
  " (modified)": "（已修改）",
  "Replaces “{0}” including its settings for {1} linked folders.": "将替换“{0}”及其在 {1} 个关联文件夹中的设置。",
  "Browse sample ({0})": "浏览样本（{0}）",
  "Check sample ({0})": "检查样本（{0}）",
  "(unnamed)": "（未命名）",
  " · custom": " · 自定义",
  " (current)": "（当前）",
  "{0} issue{1}": "{0} 个问题",
  "{0} items": "{0} 项",
  "Show {0} more · {1} left": "再显示 {0} 项 · 剩余 {1} 项",
  "{0} recommended": "推荐 {0} 个",
  "{0} fields": "{0} 个字段",
  "missing": "缺失",
  "{0} bytes": "{0} 字节",
  "{0} field{1}": "{0} 个字段",
  "{0} rule{1}": "{0} 条规则",
  ", +{0} more": "，另有 {0} 项",
  "Pending": "等待检查",
  "Available": "可用",
  "External URL skipped": "已跳过外部 URL",
  "Missing image path": "缺少图片路径",
  "Only first 100 paths checked": "仅检查前 100 个路径",
  "Invalid image path or storage": "图片路径或存储无效",
  "Not found": "未找到",
  "Access denied": "访问被拒绝",
  "Timed out": "已超时",
  "Unsupported format": "不支持此格式",
  "Network error": "网络错误",
  "Could not read saved views in this browser.": "无法读取当前浏览器中保存的视图。",
  "Saved views are damaged. Saving a new view will replace the unreadable data.": "已保存的视图已损坏。保存新视图将替换无法读取的数据。",
  "Views changed in another tab. Check the list and try again.": "其他标签页已更改视图。请检查列表后重试。",
  "Could not save changes. Check browser storage permissions and space.": "无法保存更改。请检查浏览器的存储权限和可用空间。",
  "Invalid image root.": "图片根目录无效。",
  "Choose an available storage.": "请选择可用的存储。",
  "Unknown image field.": "未知图片字段。",
  "Invalid image path.": "图片路径无效。",
  "video": "视频",
  "audio": "音频",
  "image": "图片",
  "Failed to load {0}.": "{0}加载失败。",
  "{0} rows": "{0} 行",
  "{0} quoting issue{1}": "{0} 处引号异常",
  "Nullable": "可为空",
  "{0} orientation": "{0}方向",
  "Drag to rotate · right-click drag to pan · scroll to zoom · double-click to focus": "拖动旋转 · 按住右键拖动平移 · 滚轮缩放 · 双击聚焦",
  "Page {0} of {1}": "第 {0} 页，共 {1} 页",
  "Download original video": "下载原视频",
  "Plain text": "纯文本",
  "This file will open directly from storage in a new tab. If it contains scripts, they may run with this site's permissions. Continue only if you trust this file.": "将在新标签页中直接打开存储中的文件。如果文件包含脚本，它们可能以本站的权限运行。请仅在信任此文件时继续。",
  "Access denied: the server cannot read this path. Check the storage root and file permissions.": "访问被拒绝：服务器无法读取此路径。请检查存储根目录和文件权限。",
  "Uploading files. {0} of {1} complete.": "正在上传文件，已完成 {0}/{1}。",
  "Upload finished. {0} file{1} uploaded.": "上传完成，已上传 {0} 个文件。",
  "Upload finished. {0} file{1} uploaded, {2} failed.": "上传完成，已上传 {0} 个文件，{2} 个失败。",
  "That path is outside this storage's root \"{0}\".": "路径超出当前存储的根目录“{0}”。",
  "Unsupported URI scheme \"{0}://\". Paste an s3:// URI or a path relative to the storage root.": "不支持“{0}://”协议。请粘贴 s3:// URI 或相对于存储根目录的路径。",
  "That s3:// URI is missing a bucket name.": "该 s3:// URI 缺少 Bucket 名称。",
  "The current storage is not S3, so an s3:// path cannot be resolved here.": "当前存储不是 S3，无法解析 s3:// 路径。",
  "That path is in bucket \"{0}\", but this storage is bucket \"{1}\".": "路径位于 Bucket“{0}”，当前存储使用 Bucket“{1}”。",
  Language: '语言',
  'Follow browser': '跟随浏览器',
  'Paste the bearer token from the server’s': '请粘贴服务器上的令牌，来源为',
  list: '列表',
  grid: '网格',
  File: '文件',
  Directory: '文件夹',
  Image: '图片',
  Text: '文本',
  Video: '视频',
  Audio: '音频',
} as const

export type Message = keyof typeof messages
export const preferences = ['auto', 'en', 'zh-CN'] as const
export type Preference = typeof preferences[number]
type Locale = Exclude<Preference, 'auto'>
const key = 'omni.ui.language'
function read(): Preference {
  try {
    const value = localStorage.getItem(key)
    if (value === 'en' || value === 'zh-CN') return value
  } catch { /* Private browsing can disable storage. */ }
  return 'auto'
}

let preference = read()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function locale(): Locale {
  if (preference !== 'auto') return preference
  return typeof navigator !== 'undefined' && /^zh(-|$)/i.test(navigator.language) ? 'zh-CN' : 'en'
}
function refresh() {
  document.documentElement.lang = locale()
  listeners.forEach(listener => listener())
}
export function initLanguage() {
  refresh()
  window.addEventListener('languagechange', refresh)
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = read()
      refresh()
    }
  })
}
export function setLanguage(next: Preference) {
  preference = next
  try { localStorage.setItem(key, next) } catch { /* Keep the session preference. */ }
  refresh()
}
export function usePreference() {
  return useSyncExternalStore(subscribe, () => preference, () => 'auto' as const)
}

function translator(language: Locale) {
  return (message: Message, ...values: unknown[]) => {
    const template = language === 'en' ? message : messages[message]
    return template.replace(/\{(\d+)\}/g, (_, index) => String(values[Number(index)]))
  }
}
const translations = { en: translator('en'), 'zh-CN': translator('zh-CN') }
export function useTr() {
  return translations[useSyncExternalStore(subscribe, locale, () => 'en' as const)]
}
// For imperative handlers outside React.
export function translate(message: Message, ...values: unknown[]) {
  return translations[locale()](message, ...values)
}

/** Only for fixed UI labels from registries, never user content. */
export function uiLabel(tr: ReturnType<typeof useTr>, label: string) {
  return Object.hasOwn(messages, label) ? tr(label as Message) : label
}
