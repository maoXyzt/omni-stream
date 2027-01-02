import { pageParams } from './dataset-viewer'

export type Similar = { field: string; row: number; k: number; metric: 'cosine' | 'l2' }

export function parseSimilar(raw: string | null): Similar | null {
  if (!raw || new TextEncoder().encode(raw).length > 2048) return null
  try {
    const v = JSON.parse(raw)
    if (v && typeof v.field === 'string' && v.field && Number.isSafeInteger(v.row) && v.row > 0 &&
      Number.isInteger(v.k) && v.k >= 1 && v.k <= 50 && (v.metric === 'cosine' || v.metric === 'l2')) return v
  } catch { /* Invalid shared searches must never fall back to ordinary rows. */ }
  return null
}

export function similarParams(params: URLSearchParams, query: Similar | null) {
  const next = pageParams(params, 0)
  next.delete('sample')
  next.delete('matrix')
  if (query) next.set('similar', JSON.stringify(query))
  else next.delete('similar')
  return next
}
