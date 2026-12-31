import { apiClient } from '@/api/client'
import { collectImages } from './dataset-viewer'
import { resolveImage, type ImageBase } from './image-setup'

export interface Check {
  row: number
  field: string
  index: number
  path?: string
  url?: string
  result: string
}

export const pending = 'Pending'
export const available = 'Available'
export const skipped = 'External URL skipped'

export function imageChecks(row: number, data: Record<string, unknown>, fields: string[], baseFor: (field: string) => ImageBase) {
  const checks: Check[] = []
  for (const field of fields) {
    const base = baseFor(field)
    const { items, count } = collectImages(data, [field], 100)
    const position = { row, field, index: 0 }
    if (!count) checks.push({ ...position, result: 'Missing image path' })
    if (count > items.length) checks.push({ ...position, result: 'Only first 100 paths checked' })
    for (const item of items) {
      const src = resolveImage(base, item.path)
      const entry = { ...position, index: item.index }
      if (!base.ok || !src.ok) checks.push({ ...entry, result: 'Invalid image path or storage' })
      else if (!src.key) checks.push({ ...entry, result: skipped })
      else checks.push({ ...entry, path: base.target.name + ':/' + src.key, url: src.url, result: pending })
    }
  }
  return checks
}

function describe(status: number) {
  if (status >= 200 && status < 300) return available
  if (status === 404) return 'Not found'
  if (status === 401 || status === 403) return 'Access denied'
  if (status === 408 || status === 504) return 'Timed out'
  if (status === 415) return 'Unsupported format'
  return 'HTTP ' + status
}

// Never probe arbitrary dataset URLs. HEAD may still incur storage reads.
export async function probeImages(checks: Check[], signal: AbortSignal, progress: () => void) {
  let next = 0
  async function worker() {
    while (!signal.aborted && next < checks.length) {
      const check = checks[next++]
      if (!check.url?.startsWith('/api/proxy/') || check.result !== pending) continue
      try {
        const { status } = await apiClient.head(check.url, { signal, timeout: 10000, validateStatus: () => true })
        if (signal.aborted) return
        check.result = describe(status)
      } catch (error) {
        if (signal.aborted) return
        check.result = error instanceof Error && /timeout/i.test(error.message) ? 'Timed out' : 'Network error'
      }
      progress()
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
