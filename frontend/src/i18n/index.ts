import { useSyncExternalStore } from 'react'
import { browser } from './browser'

const messages = {
  ...browser,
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
