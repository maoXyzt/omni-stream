import { apiClient } from '@/api/client'
import { encodeKey } from './path'
import type { LancePage } from './lance-source'
import { similarParams } from './lance-similar'

type Snapshot = LancePage & { committed_at: string; fragments: number; versions?: number[] }

export async function snapshot(storage: string, path: string, version: number, history: boolean, signal: AbortSignal) {
  if (!Number.isSafeInteger(version) || version < 1) throw new Error('Invalid Lance version')
  const { data } = await apiClient.get<Snapshot>('/api/lance/' + encodeKey(path), {
    params: { storage, version, schema_only: true, history: history || undefined }, signal,
  })
  if (data.version !== version || !Array.isArray(data.columns) || !Number.isFinite(Date.parse(data.committed_at)) ||
    !Number.isSafeInteger(data.total) || data.total < 0 || !Number.isSafeInteger(data.fragments) || data.fragments < 0 ||
    (history && (!Array.isArray(data.versions) || data.versions.length > 10000 || !data.versions.includes(version) ||
      data.versions.some((n, i, all) => !Number.isSafeInteger(n) || n < 1 || (i > 0 && n >= all[i - 1]))))) {
    throw new Error('Invalid Lance snapshot')
  }
  return data
}

export function switchVersion(params: URLSearchParams, version?: number) {
  const next = similarParams(params, null)
  next.delete('history')
  if (version === undefined) next.delete('version')
  else next.set('version', String(version))
  return next
}

export function changedFields(before: LancePage['columns'], after: LancePage['columns']) {
  const left = new Map(before.map(c => [c.name, c]))
  const right = new Map(after.map(c => [c.name, c]))
  return Array.from(new Set([...left.keys(), ...right.keys()])).flatMap(name => {
    const from = left.get(name)
    const to = right.get(name)
    return from && to && from.type === to.type && from.nullable === to.nullable ? [] : [{ name, from, to }]
  })
}
