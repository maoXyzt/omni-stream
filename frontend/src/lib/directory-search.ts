import { modifiedMillis } from './format'
import { basenameOf, extensionOf } from './path'
import type { FileEntry, ListResult } from '@/types/storage'

export const searchDefaults = {
  name: '',
  mode: 'contains',
  scope: 'folder',
  extension: '',
  min: '',
  max: '',
  since: '',
  budget: '20',
}
export type Criteria = typeof searchDefaults
export function parseSearch(raw: string | null): Criteria {
  const defaults = { ...searchDefaults }
  if (!raw || raw.length > 2048) return defaults
  try {
    const o = JSON.parse(raw)
    for (const k of Object.keys(defaults) as (keyof Criteria)[]) {
      if (typeof o?.[k] === 'string') defaults[k] = o[k].slice(0, 200)
    }
  } catch {
    return defaults
  }
  if (defaults.mode !== 'prefix') defaults.mode = 'contains'
  if (defaults.scope !== 'tree') defaults.scope = 'folder'
  if (!['5', '20', '50'].includes(defaults.budget)) defaults.budget = '20'
  for (const k of ['min', 'max'] as const) {
    const n = defaults[k]
    if (!/^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(n) || !Number.isFinite(Number(n)))
      defaults[k] = ''
  }
  if (!/^\d{4}-\d\d-\d\d$/.test(defaults.since) || !Number.isFinite(Date.parse(defaults.since)))
    defaults.since = ''
  return defaults
}

export function matches(entry: FileEntry, c: Criteria) {
  const name = basenameOf(entry.key)
  if (
    c.mode === 'prefix'
      ? !name.startsWith(c.name)
      : !name.toLowerCase().includes(c.name.toLowerCase())
  )
    return false
  if (entry.is_dir && (c.min || c.max || c.extension)) return false
  if (c.extension && extensionOf(entry.key) !== c.extension.replace(/^\./, '').toLowerCase())
    return false
  if (c.min && entry.size < Number(c.min) * 1048576) return false
  if (c.max && entry.size > Number(c.max) * 1048576) return false
  if (c.since && !(modifiedMillis(entry.last_modified) >= Date.parse(c.since))) return false
  return true
}

export type Progress = { scanned: number; requests: number; hits: FileEntry[]; status: string; detail?: string | null }
export const initialProgress: Progress = { scanned: 0, requests: 0, hits: [], status: 'Ready' }
export const maxEntries = 10000
export const maxHits = 500

// Only narrow the actual S3 listing when no sibling folders need discovery.
export async function scanFolder(
  prefix: string,
  c: Criteria,
  s3: boolean,
  signal: AbortSignal,
  list: (prefix: string, token?: string) => Promise<ListResult>,
  publish: (progress: Progress) => void,
) {
  const limit = ['5', '20', '50'].includes(c.budget) ? Number(c.budget) : 20
  const recursive = c.scope === 'tree'
  const narrow =
    s3 &&
    !recursive &&
    c.mode === 'prefix' &&
    !c.name.includes('/') &&
    !['.', '..'].includes(c.name)
  const queue = [prefix]
  const visited = new Set(queue)
  const hits = new Map<string, FileEntry>()
  let scanned = 0,
    requests = 0
  const report = (status: string) =>
    publish({ scanned, requests, hits: Array.from(hits.values()), status })
  for (let i = 0; i < queue.length; i++) {
    const folder = queue[i]
    const query = narrow ? folder + c.name : folder
    const tokens = new Set<string>()
    let token: string | undefined
    do {
      signal.throwIfAborted()
      if (requests >= limit) return report('Request limit reached · partial results')
      requests++
      report('Searching…')
      const page = await list(query, token)
      signal.throwIfAborted()
      for (const e of page.entries) {
        if (scanned >= maxEntries || hits.size >= maxHits)
          return report('Entry or match limit reached · partial results')
        scanned++
        if (!e.key.startsWith(folder) || e.key === folder) continue
        if (recursive && e.is_dir && !e.is_symlink && e.key.endsWith('/') && !visited.has(e.key)) {
          visited.add(e.key)
          queue.push(e.key)
        }
        if (matches(e, c)) hits.set(e.key, e)
      }
      token = page.next_token || undefined
      if (token && tokens.has(token)) return report('Repeated cursor · partial results')
      if (token) tokens.add(token)
      if ((token || i + 1 < queue.length) && (scanned >= maxEntries || hits.size >= maxHits))
        return report('Entry or match limit reached · partial results')
    } while (token)
  }
  report('Complete')
}
