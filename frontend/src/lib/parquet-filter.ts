import type { AsyncBuffer, ParquetQueryFilter } from 'hyparquet'
import type { ColumnInfo } from './rows-source'
import { loadCompressors, loadHyparquet, totalRowCount, type ParquetSource } from './parquet'
import { sampleRows } from './sampling'

export const operators = { $eq: '=', $gt: '>', $gte: '≥', $lt: '<', $lte: '≤' }
export interface Condition {
  field: string
  op: keyof typeof operators
  value: string
  start: number
  limit: number
  seed?: number
}

export function filterable(column: ColumnInfo) {
  return !column.repeated && /^(STRING|BOOLEAN|U?INT(8|16|32|64)|FLOAT|DOUBLE)$/.test(column.type) &&
    !!column.name && !column.name.includes('.') && !column.name.startsWith('$') &&
    !Object.hasOwn(Object.prototype, column.name)
}

function predicate(input: Condition, columns: ColumnInfo[]): ParquetQueryFilter {
  const column = columns.find(c => c.name === input.field && filterable(c))
  if (!column || typeof input.op !== 'string' || !Object.hasOwn(operators, input.op) ||
      typeof input.value !== 'string' || input.value.length > 256 ||
      !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 10000 ||
      !Number.isSafeInteger(input.start) || input.start < 1 ||
      (input.seed !== undefined && (!Number.isInteger(input.seed) || input.seed < 1 || input.seed > 0xffffffff))) {
    throw new Error('Invalid filter. Choose a supported field and scan 1–10,000 rows.')
  }
  const { type } = column
  const raw = input.value
  let target: string | boolean | number | bigint = raw
  if (type === 'BOOLEAN') {
    if (!['true', 'false'].includes(raw) || input.op !== '$eq') throw new Error('Use = true or = false.')
    target = raw === 'true'
  } else if (type === 'STRING') {
    if (input.op !== '$eq') throw new Error('Use = for text.')
  } else if (type.includes('INT')) {
    if (!/^-?\d+$/.test(raw)) throw new Error('Enter an integer.')
    const bits = Number(type.split('INT')[1])
    const integer = BigInt(raw)
    if ((type.startsWith('U') ? BigInt.asUintN : BigInt.asIntN)(bits, integer) !== integer) {
      throw new Error('Value outside ' + type + ' range.')
    }
    target = bits === 64 ? integer : Number(integer)
  } else {
    target = type === 'FLOAT' ? Math.fround(Number(raw)) : Number(raw)
    if (!raw.trim() || !Number.isFinite(target)) throw new Error('Enter a finite number.')
  }
  return { [input.field]: { [input.op]: target } }
}

export function parseFilter(raw: string | null, columns: ColumnInfo[], total: number): Condition | null {
  if (!raw || raw.length > 4096) return null
  try {
    const value: Condition = JSON.parse(raw)
    predicate(value, columns)
    if (value.start > total) return null
    const { field, op, value: text, start, limit, seed } = value
    return { field, op, value: text, start, limit, seed }
  } catch { return null }
}

export function matchedSample(matches: number[], seed?: number) {
  if (!seed) return matches
  return sampleRows({ method: 'random', value: seed, start: 1, end: matches.length, count: 10 })
    .map(i => matches[i - 1])
}

export async function scanMatches(source: ParquetSource, columns: ColumnInfo[], input: Condition, signal: AbortSignal) {
  const filter = predicate(input, columns)
  const { metadata } = source
  const rowStart = input.start - 1
  const rowEnd = Math.min(totalRowCount(metadata), rowStart + input.limit)
  if (rowStart >= rowEnd) throw new Error('Start is beyond the last record.')
  const [{ parquetReadObjects, rowIndex }, { compressors }] = await Promise.all([loadHyparquet(), loadCompressors()])
  let bytes = 0
  let requests = 0
  const file: AsyncBuffer = {
    byteLength: source.file.byteLength,
    async slice(start, end = source.file.byteLength) {
      signal.throwIfAborted()
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
          end < start || end > source.file.byteLength || bytes + (end - start) > 32 * 1024 ** 2) {
        throw new Error('Filter range invalid or exceeds 32 MiB. Try a smaller range or another column.')
      }
      bytes += end - start
      requests++
      const buffer = await (source.readRange ? source.readRange(start, end, signal) : source.file.slice(start, end))
      if (buffer.byteLength !== end - start) throw new Error('Unexpected range response length.')
      return buffer
    },
  }
  let offset = 0
  let bloom = 0
  let pages = 0
  let groups = 0
  for (const group of metadata.row_groups) {
    if (offset >= rowEnd) break
    offset += Number(group.num_rows)
    if (offset <= rowStart) continue
    groups++
    const chunk = group.columns.find(c => c.meta_data?.path_in_schema.length === 1 &&
      c.meta_data.path_in_schema[0] === input.field)
    if (chunk?.meta_data?.bloom_filter_offset != null) bloom++
    if (chunk?.column_index_offset != null && chunk.offset_index_offset != null) pages++
  }
  const rows = await parquetReadObjects({
    file, metadata, compressors, rowStart, rowEnd, columns: [input.field], filter,
    includeRowIndex: true, useOffsetIndex: true, usePageIndex: pages > 0,
    useBloomFilters: input.op === '$eq' && bloom > 0,
  })
  signal.throwIfAborted()
  const matches = rows.map(row => {
    const index: unknown = Reflect.get(row, rowIndex)
    if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < rowStart || index >= rowEnd) throw new Error('Missing physical row position.')
    return index + 1
  })
  return { matches, bytes, requests, groups, bloom, pages, rowEnd }
}
