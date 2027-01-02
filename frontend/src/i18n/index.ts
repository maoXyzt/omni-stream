import { preview } from './preview'
import { dataset } from './dataset'
import { useSyncExternalStore } from 'react'
import { browser } from './browser'

const messages = {
  ...browser,
  ...preview,
  ...dataset,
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

// Keep client-side validation messages separate from raw server diagnostics.
export class UiError extends Error {
  readonly key: Message

  constructor(key: Message) {
    super(key)
    this.key = key
  }
}
