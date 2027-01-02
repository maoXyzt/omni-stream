export type Layout = 'list' | 'grid' | 'compact' | 'conversation'
export type CardSize = 's' | 'm' | 'l'
export interface CardView {
  layout: Layout
  size: CardSize
  fields: string[] | null
  pins?: string[]
}

export const MAX_PINNED_FIELDS = 3

export function togglePinnedField(pins: string[], name: string) {
  if (pins.includes(name)) return pins.filter(n => n !== name)
  return pins.length < MAX_PINNED_FIELDS ? [...pins, name] : pins
}

export const defaultView: CardView = { layout: 'list', size: 'm', fields: null }
export const fieldLimits = { list: 8, grid: 3, compact: 4, conversation: 8 }

// A snapshot pins the source without specifying presentation settings.
export function hasCardSettings(params: URLSearchParams) {
  const settings = new URLSearchParams(params)
  settings.delete('version')
  return !!settings.toString()
}

export function readCardView(params: URLSearchParams): CardView {
  const layout = params.get('layout')
  const size = params.get('size')
  const view: CardView = {
    layout: layout === 'grid' || layout === 'compact' || layout === 'conversation' ? layout : 'list',
    size: size === 's' || size === 'l' ? size : 'm',
    fields: null,
  }
  const raw = params.get('fields')
  if (raw !== null) {
    try {
      const fields: unknown = JSON.parse(raw)
      if (Array.isArray(fields) && fields.every((name) => typeof name === 'string')) {
        view.fields = [...new Set<string>(fields)]
      }
    } catch { /* Malformed field lists fall back to automatic selection. */ }
  }
  const pins = params.get('pins')
  if (pins) {
    try {
      const parsed: unknown = JSON.parse(pins)
      if (Array.isArray(parsed) && parsed.length && parsed.length <= MAX_PINNED_FIELDS && parsed.every(n => typeof n === 'string')) {
        view.pins = [...new Set<string>(parsed)]
      }
    } catch { /* Ignore malformed headers. */ }
  }
  return view
}

// Change only the requested controls. Pagination, rules and image mapping belong to other editors.
export function withCardView(params: URLSearchParams, change: Partial<CardView>) {
  const next = new URLSearchParams(params)
  for (const key of ['layout', 'size', 'fields', 'pins'] as const) {
    const value = change[key]
    if (value === undefined) continue
    if (value === defaultView[key] || (key === 'pins' && !value?.length)) next.delete(key)
    else next.set(key, typeof value === 'string' ? value : JSON.stringify(value))
  }
  return next
}

export function isNarrative(name: string) {
  return /^(caption|description|prompt|negative_prompt|text|question|answer|messages|conversations)$/i.test(name)
}

function priority(name: string) {
  if (isNarrative(name)) return 0
  if (/^(id|uuid|width|height|score|aesthetic_score)$/i.test(name)) return 1
  return /^(embedding|vector|features|metadata)s?$/i.test(name) ? 3 : 2
}

export function rankFields(names: string[], images: string[] = []) {
  return names.filter((name) => !images.includes(name)).sort((a, b) => priority(a) - priority(b))
}

export function moveField(names: string[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= names.length || to >= names.length) return names
  const next = names.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

export function rowJson(row: Record<string, unknown>) {
  return serializeValue(row)
}

// Use byte arrays like Raw JSON, but avoid expanding a large binary column
// into a much larger string on the clipboard path.
export class FieldCopyLimitError extends Error {}
export const MAX_COPY_BYTES = 1024 * 1024
export function fieldCopyText(value: unknown): string {
  if (typeof value === 'string') return value
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'bigint' || typeof value === 'number') return String(value)
  const text = serializeValue(value, MAX_COPY_BYTES)
  if (text === undefined) throw new TypeError('Value cannot be serialized')
  return text
}

function serializeValue(input: unknown, remaining = Infinity) {
  return JSON.stringify(input, (_, value) => {
    if (typeof value === 'bigint') return value.toString()
    if (value instanceof Uint8Array) {
      remaining -= value.byteLength
      if (remaining < 0) throw new FieldCopyLimitError('Binary data exceeds the field copy limit')
      return Array.from(value)
    }
    return value
  }, 2)
}
