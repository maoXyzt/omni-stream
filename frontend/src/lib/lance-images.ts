import { apiClient } from '@/api/client'
import { encodeKey } from './path'

type Field = { name: string; id: number }

export function embeddedUrl(path: string, storage: string, version: number | undefined, id: number, offset: number) {
  const query = new URLSearchParams({ storage, image_field: String(id), offset: String(offset) })
  if (version === undefined) query.set('physical', 'true')
  else query.set('version', String(version))
  return '/api/lance/' + encodeKey(path) + '?' + query
}

export function embeddedSelection(fields: Field[], raw: string | null, detected: string[] = []) {
  let names: unknown = detected
  if (raw !== null) {
    try { names = JSON.parse(raw) } catch { return [] }
  }
  if (!Array.isArray(names)) return []
  const allowed = new Set(names)
  return fields.filter(f => allowed.has(f.name))
}

// Sample a small number of cells, never scan a whole dataset to infer a type.
export async function detectEmbedded(fields: Field[], path: string, storage: string, version: number | undefined,
  total: number, signal: AbortSignal, offsets?: number[]) {
  const matches: string[] = []
  for (const field of fields.slice(0, 4)) {
    for (let row = 0; row < Math.min(total, 2); row++) {
      signal.throwIfAborted()
      const url = embeddedUrl(path, storage, version, field.id, offsets?.[row] ?? row)
      const response = await apiClient.head(url + '&thumbnail=true', {
        signal, validateStatus: status => status === 200 || [400, 404, 413, 415, 422].includes(status),
      })
      if (response.status === 200 && response.headers['content-type'] === 'image/png') {
        matches.push(field.name)
        break
      }
    }
  }
  return matches
}
