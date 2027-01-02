import { pageParams } from './dataset-viewer'

export type Condition = { field: string; op: string; value: string }
export type FilterColumn = { name: string; type: string }

export function operators(type: string) {
  const base = ['eq', 'ne', 'null', 'notNull']
  if (type === 'Utf8' || type === 'LargeUtf8') return ['contains', ...base]
  if (type === 'Boolean') return base
  if (/^(U?Int(8|16|32|64)|Float(32|64))$/.test(type)) return [...base, 'gt', 'ge', 'lt', 'le']
  return []
}

export function filterColumn({ name, type }: FilterColumn) {
  return !!name && !/[.\x60]/.test(name) &&
    !['_rowid', '_rowaddr', '_rowoffset', '_row_created_at_version', '_row_last_updated_at_version'].includes(name) && !!operators(type).length
}

export function parseConditions(raw: string | null): Condition[] {
  if (raw === null) return []
  if (raw.length > 2048) return []
  try {
    const list: unknown = JSON.parse(raw)
    if (Array.isArray(list) && list.length <= 4 && list.every(c => c && typeof c.field === 'string' &&
      typeof c.value === 'string' && typeof c.op === 'string')) return list
  } catch { /* Invalid links can still be cleared. */ }
  return []
}

export function filterParams(params: URLSearchParams, conditions: Condition[]) {
  const next = pageParams(params, 0)
  next.delete('sample')
  next.delete('matrix')
  if (conditions.length) next.set('lf', JSON.stringify(conditions))
  else next.delete('lf')
  return next
}

export function validCondition(c: Condition, columns: FilterColumn[]) {
  const type = columns.find(f => f.name === c.field)?.type
  if (!type || !operators(type).includes(c.op) || new TextEncoder().encode(c.value).length > 256) return false
  if (c.op === 'null' || c.op === 'notNull') return !c.value
  if (type.endsWith('Utf8')) return c.op !== 'contains' || !!c.value
  if (type === 'Boolean') return c.value === 'true' || c.value === 'false'
  if (type.startsWith('Float')) {
    const value = Number(c.value)
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(c.value) &&
      Number.isFinite(type === 'Float32' ? Math.fround(value) : value)
  }
  if (!/^-?\d+$/.test(c.value)) return false
  const signed = type.startsWith('Int')
  const bound = 1n << BigInt(Number(type.replace(/^U?Int/, '')) - Number(signed))
  const n = BigInt(c.value)
  return (signed || !c.value.startsWith('-')) && n >= (signed ? -bound : 0n) && n < bound
}
