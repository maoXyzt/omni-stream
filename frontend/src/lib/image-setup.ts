import { proxyUrl } from '@/api/storage'
import { hasUriScheme, resolveStorageUri } from './resolve-uri'
import { inferWidget } from './row-defaults'
import { cellValueToPath, resolveStorageDirectory, resolveStorageKey, type SrcResolution } from './rows-paths'
import type { StorageDescriptor } from '@/types/storage'

export interface ImageSetup {
  fields: string[]
  storage: string
  root: string
}

export const MAX_IMAGE_FIELDS = 32

// Only the mapping travels in the URL. Never include sample values or credentials.
export function readImageSetup(raw: string | null): ImageSetup | null {
  if (!raw) return null
  try {
    const { v, fields, storage, root } = JSON.parse(raw)
    if (v !== 1 || !Array.isArray(fields) || !fields.length || fields.length > MAX_IMAGE_FIELDS ||
        !fields.every((f) => typeof f === 'string' && f.length > 0) ||
        typeof storage !== 'string' || !storage || typeof root !== 'string') return null
    return { fields: [...new Set<string>(fields)], storage, root }
  } catch {
    return null
  }
}

export function withImageSetup(params: URLSearchParams, setup: ImageSetup | null) {
  const next = new URLSearchParams(params)
  if (setup) {
    const { fields, storage, root } = setup
    next.set('images', JSON.stringify({ v: 1, fields, storage, root }))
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
export function detectImageFields(rows: Record<string, unknown>[]) {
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
  return [...names]
}

export type ImageBase =
  | { ok: true; prefix: string; target: StorageDescriptor }
  | { ok: false; reason: string }

export function imageBase(
  root: string, target: StorageDescriptor | undefined, fileKey: string, source?: string,
): ImageBase {
  if (/[\uD800-\uDFFF]/u.test(root)) return { ok: false, reason: 'Invalid image root.' }
  if (!target?.valid) return { ok: false, reason: 'Choose an available storage.' }
  const uri = hasUriScheme(root)
  const path = uri ? resolveStorageUri(root, target) : { ok: true as const, path: root }
  if (!path.ok) return path
  const relative = !uri && !root.startsWith('/') && target.name === source
  const dir = resolveStorageDirectory(relative ? fileKey : '', path.path)
  if (!dir.ok) return dir
  return { ok: true, prefix: dir.key ? dir.key + '/' : '', target }
}

export function resolveImage(base: ImageBase, value: string): SrcResolution {
  if (!base.ok) return base
  if (/[\uD800-\uDFFF]/u.test(value)) return { ok: false, reason: 'Invalid image path.' }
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
