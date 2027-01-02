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
