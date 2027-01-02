import { UiError } from '../i18n/ui-error.ts'
import type { CardSize, Layout } from './card-view'
import type { Snapshot } from './view-presets'

export interface ViewTemplate {
  name: string
  description?: string
  layout?: Layout
  size?: CardSize
  images?: string[]
  fields?: string[]
  pins?: string[]
  aliases?: Record<string, string[]>
}

export const templateLimit = 32 * 1024

function label(value: unknown, max = 160): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= max &&
    !/[\p{Cc}\p{Cs}]/u.test(value)
}

function names(value: unknown, max: number) {
  return Array.isArray(value) && value.length <= max && value.every(v => label(v)) &&
    new Set(value).size === value.length
}

export function templateFields(t: ViewTemplate) {
  return [...new Set([...(t.images ?? []), ...(t.fields ?? []), ...(t.pins ?? [])])]
}

// The same allowlist applies to local files and the public catalog.
export function parseTemplate(text: string): ViewTemplate {
  if (new TextEncoder().encode(text).length > templateLimit) throw new UiError('Template exceeds 32 KiB.')
  const t: ViewTemplate = JSON.parse(text)
  if (!t || !label(t.name, 80) || Object.keys(t).some(k =>
    !['name', 'description', 'layout', 'size', 'images', 'fields', 'pins', 'aliases'].includes(k))) {
    throw new UiError('Expected a named template with only supported view settings.')
  }
  if ((t.description !== undefined && !label(t.description, 240)) ||
    (t.layout !== undefined && !['list', 'grid', 'compact', 'conversation'].includes(t.layout)) ||
    (t.size !== undefined && !['s', 'm', 'l'].includes(t.size)) ||
    (t.images !== undefined && !names(t.images, 32)) ||
    (t.fields !== undefined && !names(t.fields, 64)) ||
    (t.pins !== undefined && !names(t.pins, 3))) throw new UiError('Check layout, size and field lists.')
  if (t.fields?.length === 0 && !t.images?.length && t.layout !== 'conversation') {
    throw new UiError('Choose at least one display or image field, or omit fields for automatic selection.')
  }
  const fields = templateFields(t)
  if (t.aliases !== undefined && (!t.aliases || typeof t.aliases !== 'object' || Array.isArray(t.aliases) ||
    Object.entries(t.aliases).some(([key, values]) => !fields.includes(key) || !names(values, 12)))) {
    throw new UiError('Aliases must list alternative names for a field in the template.')
  }
  return t
}

export function serializeTemplate(t: ViewTemplate) {
  const pretty = JSON.stringify(t, null, 2)
  const text = new TextEncoder().encode(pretty).length <= templateLimit ? pretty : JSON.stringify(t)
  parseTemplate(text)
  return text
}

export function exportTemplate(view: Snapshot, name: string) {
  if (view.rules.length) throw new UiError('Use Copy link for advanced rules. Templates support standard card layouts only.')
  return parseTemplate(JSON.stringify({
    name: name.trim(), layout: view.layout, size: view.size,
    images: view.images?.fields, fields: view.fields ?? undefined, pins: view.pins,
  }))
}

export function matchTemplate(t: ViewTemplate, columns: string[]) {
  const available = new Set(columns)
  const mapping = new Map<string, string>()
  const fields = templateFields(t)
  for (const field of fields) {
    if (available.has(field)) mapping.set(field, field)
  }
  const candidates = new Map<string, string[]>()
  for (const field of fields) {
    if (mapping.has(field) || !t.aliases || !Object.hasOwn(t.aliases, field)) continue
    const hits = t.aliases[field].filter(name => available.has(name) && !mapping.has(name))
    if (hits.length === 1) candidates.set(hits[0], [...candidates.get(hits[0]) ?? [], field])
  }
  for (const [name, slots] of candidates) {
    if (slots.length === 1) mapping.set(slots[0], name)
  }
  return mapping
}

export function resolveTemplate(t: ViewTemplate, mapping: Map<string, string>, storage: string, root: string,
  previous?: Snapshot['images']): Snapshot | null {
  const fields = templateFields(t)
  const values = fields.map(f => mapping.get(f))
  if (values.some(v => !v) || new Set(values).size !== fields.length) return null
  const mapped = (names: string[]) => names.map(name => mapping.get(name)!)
  const images = mapped(t.images ?? [])
  const overrides = previous?.overrides?.filter(o => images.includes(o.field))
  return {
    layout: t.layout ?? 'list', size: t.size ?? 'm',
    fields: t.fields ? mapped(t.fields) : null,
    pins: t.pins?.length ? mapped(t.pins) : undefined,
    images: images.length ? { fields: images, storage, root,
      ...(overrides?.length ? { overrides } : {}) } : null,
    rules: [],
  }
}
