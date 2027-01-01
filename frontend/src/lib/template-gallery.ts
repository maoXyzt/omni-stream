import { sha256 } from '@noble/hashes/sha2'
import { bytesToHex } from '@noble/hashes/utils'
import { indexLimit, parseIndex, templatePath, type Entry } from './template-index'
import { matchTemplate, parseTemplate, templateFields, templateLimit } from './view-template'

const base = 'https://raw.githubusercontent.com/maoXyzt/omni-stream/main/templates/'
const prefix = 'omni-stream:gallery:v1:'
const ttl = 24 * 60 * 60 * 1000

async function fetchText(path: string, max: number, signal: AbortSignal) {
  const response = await fetch(base + path, {
    credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
  })
  if (!response.ok || !response.body) throw new Error('GitHub returned ' + response.status)
  const reader = response.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.byteLength
      if (size > max) throw new Error('Download too large.')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function cached<T>(path: string, version: string, max: number, parse: (raw: string) => T,
  signal: AbortSignal, refresh = false) {
  const key = prefix + path
  let fallback: T | undefined
  try {
    const item = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (item && typeof item.text === 'string' && item.version === version) {
      fallback = parse(item.text)
      const age = Date.now() - item.time
      if (!refresh && age >= 0 && age < ttl) return { value: fallback, stale: false }
    }
  } catch { /* Unavailable or invalid browser cache. */ }
  try {
    const text = await fetchText(path + (version ? '?v=' + version : ''), max, signal)
    const value = parse(text)
    signal.throwIfAborted()
    try { localStorage.setItem(key, JSON.stringify({ text, time: Date.now(), version })) } catch { /* optional */ }
    return { value, stale: false }
  } catch (error) {
    if (signal.aborted || !fallback) throw error
    return { value: fallback, stale: true }
  }
}

export function loadIndex(signal: AbortSignal, refresh = false) {
  return cached('index.json', '', indexLimit, parseIndex, signal, refresh)
}

export class TemplateChanged extends Error {}

export function loadEntry(entry: Entry, signal: AbortSignal) {
  if (!templatePath.test(entry.path) || !/^[a-f0-9]{16}$/.test(entry.version)) throw new Error('Invalid entry.')
  return cached(entry.path, entry.version, templateLimit, text => {
    // Match templates/index.mjs, including Windows checkouts. Verify cached
    // bodies too: an earlier client may have stored a mismatched revision.
    const bytes = new TextEncoder().encode(text.replace(/\r\n/g, '\n'))
    if (bytesToHex(sha256(bytes)).slice(0, 16) !== entry.version) {
      throw new TemplateChanged('Template changed. Refresh the catalog.')
    }
    const template = parseTemplate(text)
    if (template.name !== entry.summary.name) throw new TemplateChanged('Refresh the catalog.')
    return template
  }, signal)
}

// Never return a new revision under the old query key. Changing the catalog
// switches the observer to the new key, which performs the single retry.
export async function previewEntry(entry: Entry, signal: AbortSignal,
  refresh: () => Promise<Entry[]>) {
  try {
    return await loadEntry(entry, signal)
  } catch (error) {
    if (!(error instanceof TemplateChanged) || signal.aborted) throw error
    const current = (await refresh()).find(e => e.path === entry.path)
    signal.throwIfAborted()
    if (!current || current.version !== entry.version) throw error
    return loadEntry(current, signal)
  }
}

export function recommendations(entries: Entry[], columns: string[], search: string) {
  const query = search.trim().toLowerCase()
  return entries.filter(({ summary, path }) =>
    [summary.name, summary.description, path].some(value => value?.toLowerCase().includes(query)))
    .map(entry => {
      const t = entry.summary
      const count = templateFields(t).length
      const recommended = count ? matchTemplate(t, columns).size === count :
        t.layout === 'conversation' && (columns.includes('messages') || columns.includes('conversations') ||
          (columns.includes('prompt') && columns.includes('response')))
      return { entry, recommended }
    }).sort((a, b) => Number(b.recommended) - Number(a.recommended))
}
