import { translate } from '@/i18n'
import { fieldValue, nestedPrefix } from './nested-fields'
import { proxyUrl } from '@/api/storage'
import { hasUriScheme, resolveStorageUri } from './resolve-uri'
import { inferWidget } from './row-defaults'
import { cellValueToPath, resolveStorageDirectory, resolveStorageKey, type SrcResolution } from './rows-paths'
import type { StorageDescriptor } from '@/types/storage'

export interface FieldOverride {
  field: string
  storage?: string
  root?: string
}

export interface ImageSetup {
  overrides?: FieldOverride[]
  fields: string[]
  storage: string
  root: string
}

export const MAX_IMAGE_FIELDS = 32

// Only the mapping travels in the URL. Never include sample values or credentials.
export function readImageSetup(raw: string | null): ImageSetup | null {
  if (!raw) return null
  try {
    const { v, fields, storage, root, overrides } = JSON.parse(raw)
    if (!Array.isArray(fields) || !fields.length || fields.length > MAX_IMAGE_FIELDS ||
        !fields.every((f) => typeof f === 'string' && f.length > 0) ||
        typeof storage !== 'string' || !storage || typeof root !== 'string') return null
    const setup = { fields: [...new Set<string>(fields)], storage, root }
    if (v === 1 && overrides === undefined) return setup
    if (v !== 2 || !Array.isArray(overrides) || !overrides.length || overrides.length > setup.fields.length) return null
    const seen = new Set<string>()
    const parsed: FieldOverride[] = []
    for (const item of overrides) {
      const { field, storage, root } = item
      if (!setup.fields.includes(field) || seen.has(field) ||
          (storage === undefined && root === undefined) ||
          (storage !== undefined && (typeof storage !== 'string' || !storage)) ||
          (root !== undefined && typeof root !== 'string')) return null
      seen.add(field)
      parsed.push({ field, storage, root })
    }
    return { ...setup, overrides: parsed }
  } catch {
    return null
  }
}

export function withImageSetup(params: URLSearchParams, setup: ImageSetup | null) {
  const next = new URLSearchParams(params)
  if (setup) {
    const { fields, storage, root } = setup
    const overrides = setup.overrides?.map(({ field, storage, root }) => ({ field, storage, root }))
    const version = overrides?.length ? { v: 2, overrides } : { v: 1 }
    next.set('images', JSON.stringify({ ...version, fields, storage, root }))
  } else next.delete('images')
  return next
}

export function imagePaths(value: unknown, limit: number) {
  const items = Array.isArray(value) ? value.slice(0, limit) : [value]
  return items.map(cellValueToPath).filter((path): path is string => !!path)
}

const IMAGE_SUFFIX = /\.(?:avif|bmp|gif|heic|ico|jpe?g|png|svg|tiff?|webp)(?:[?#].*)?$/i
const METADATA = /(?:^|_)(?:id|width|height|size|count|index|caption|description|format|type|score)$/i

// Inspect only already-loaded values. A path-like value is stronger evidence
// than a column name, which may describe image dimensions or an identifier.
export function detectImageFields(rows: Record<string, unknown>[], nested: string[] = []) {
  const names = new Set<string>()
  for (const row of rows.slice(0, 20)) {
    for (const [name, value] of Object.entries(row)) {
      if (!name || names.has(name)) continue
      const paths = imagePaths(value, 4)
      if (paths.some((path) => !/[\r\n]/.test(path) && IMAGE_SUFFIX.test(path)) ||
          (inferWidget(name) === 'image' && !METADATA.test(name) &&
           paths.some((path) => !/\s/.test(path) && !/^\d+$/.test(path)))) {
        names.add(name)
      }
    }
  }
  for (const name of nested) {
    const leaf = name.split('.').at(-1)!
    const parent = name.slice(0, name.lastIndexOf('.')).replace(/\[\]$/, '')
    if (['path', 'url', 'src', 'uri'].includes(leaf) &&
        (names.has(parent) || names.has(parent.slice(nestedPrefix.length)))) continue
    const samples = rows.slice(0, 20).some(row => imagePaths(fieldValue(row, name, 24), 24).some(path =>
      !/[\r\n]/.test(path) && (IMAGE_SUFFIX.test(path) || (/^(image_url|image|photo|mask)$/i.test(leaf) && !/\s/.test(path)))))
    if (samples) names.add(name)
  }
  return [...names]
}

export type ImageBase =
  | { ok: true; prefix: string; target: StorageDescriptor; embedded?: (row: number) => string }
  | { ok: false; reason: string }

export function imageBase(
  root: string, target: StorageDescriptor | undefined, fileKey: string, source?: string,
): ImageBase {
  if (/[\uD800-\uDFFF]/u.test(root)) return { ok: false, reason: translate('Invalid image root.') }
  if (!target?.valid) return { ok: false, reason: translate('Choose an available storage.') }
  const uri = hasUriScheme(root)
  const path = uri ? resolveStorageUri(root, target) : { ok: true as const, path: root }
  if (!path.ok) return path
  const relative = !uri && !root.startsWith('/') && target.name === source
  const dir = resolveStorageDirectory(relative ? fileKey : '', path.path)
  if (!dir.ok) return dir
  return { ok: true, prefix: dir.key ? dir.key + '/' : '', target }
}

export function fieldLocation(setup: ImageSetup, field: string) {
  const override = setup.overrides?.find(item => item.field === field)
  return { storage: override?.storage ?? setup.storage, root: override?.root ?? setup.root }
}

export function imageSummary(setup: ImageSetup) {
  const groups = new Map<string, string[]>()
  for (const field of setup.fields) {
    const { storage, root } = fieldLocation(setup, field)
    const path = storage + ':' + (root || './')
    const names = groups.get(path) ?? []
    names.push(field)
    groups.set(path, names)
  }
  return Array.from(groups, ([path, fields]) => fields.join(', ') + ' → ' + path).join(' · ')
}

// Literal column names can include dots and special object keys. Resolve
// once per configuration, independently of row count and image array length.
export function imageLocations(setup: ImageSetup, storages: readonly StorageDescriptor[], file: string, source?: string) {
  const bases = new Map<string, ImageBase>()
  let problem: { field: string; reason: string } | undefined
  for (const field of setup.fields) {
    const { storage, root } = fieldLocation(setup, field)
    const target = storages.find(item => item.name === storage)
    const base = imageBase(root, target, file, source)
    bases.set(field, base)
    if (!base.ok && !problem) problem = { field, reason: storage + ' · ' + base.reason }
  }
  function baseFor(field: string): ImageBase {
    return bases.get(field) ?? { ok: false, reason: translate('Unknown image field.') }
  }
  return { baseFor, problem }
}

export function resolveImage(base: ImageBase, value: string): SrcResolution {
  if (!base.ok) return base
  if (base.embedded) {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) return { ok: false, reason: translate('Invalid image path.') }
    const url = base.embedded(Number(value))
    return { ok: true, key: base.prefix, url, rendered: base.prefix + ' #' + (Number(value) + 1), embeddedThumbnail: url + '&thumbnail=true' }
  }
  if (/[\uD800-\uDFFF]/u.test(value)) return { ok: false, reason: translate('Invalid image path.') }
  if (/^https?:\/\//i.test(value)) return { ok: true, url: value, rendered: value }
  const absolute = hasUriScheme(value) || value.startsWith('/')
  const path = absolute ? resolveStorageUri(value, base.target) : { ok: true as const, path: value }
  if (!path.ok) return path
  const anchor = absolute ? '' : base.prefix
  const resolved = resolveStorageKey(anchor, path.path)
  if (!resolved.ok) return resolved
  const key = resolved.key
  return { ok: true, key, rendered: key, url: proxyUrl(key, base.target.name) }
}
