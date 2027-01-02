import { apiClient, ApiError } from '@/api/client'
import { statFile } from '@/api/storage'
import { translate } from '@/i18n'
import { attachImageRow } from './dataset-viewer'
import { encodeKey } from './path'
import { encodePathSegments } from './route-path'
import { withCardView } from './card-view'
import { filterColumn, parseConditions } from './lance-filter'
import { lanceColumns } from './lance-page'
import type { RowsSource } from './rows-source'

export interface LancePage {
  version?: number
  matches?: number[]
  file_format?: string
  total: number
  offset: number
  fragments?: number
  file_size?: number
  columns: { name: string; type: string; omitted?: boolean; embedded?: boolean; id: number; nullable: boolean }[]
  rows: Record<string, unknown>[]
}

export function lanceRoute(storage: string, path: string, version?: number, fields?: string[]) {
  const params = withCardView(new URLSearchParams(), { fields })
  if (version !== undefined) params.set('version', String(version))
  return '/r/' + encodeURIComponent(storage) + '/' + encodePathSegments(path) + (params.toString() ? '?' + params : '')
}

// Empty names need a stable key in saved views, independent of UI language.
export function lanceFields(columns: LancePage['columns'], embedded = false) {
  const names = new Set(columns.map(c => c.name))
  return columns.filter(c => embedded ? c.embedded : !c.omitted).map(c => {
    let name = c.name || '#' + c.id
    while (!c.name && names.has(name)) name += '_'
    return { ...c, name, original: c.name }
  })
}

const oversized = Symbol('oversized')
export function tooLarge(row?: Record<string, unknown>) {
  return !!row && oversized in row
}

export async function lanceSource(path: string, storage: string, raw: string | null, signal: AbortSignal, filter: string | null = null): Promise<RowsSource> {
  const physical = !path.endsWith('/')
  const version = raw === null ? undefined : Number(raw)
  if (raw !== null && (physical || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(version))) {
    throw new Error(translate("Invalid Lance version"))
  }
  if (filter !== null && (physical || !parseConditions(filter).length)) {
    throw new Error(translate("Invalid filter in this link. Adjust the condition or clear it."))
  }
  const url = '/api/lance/' + encodeKey(path)
  const params = { storage, physical: physical || undefined }
  const stat = physical ? await statFile(path, storage) : null
  signal.throwIfAborted()
  const { data: schema } = await apiClient.get<LancePage>(url, {
    params: { ...params, schema_only: true, version, filter: filter ?? undefined }, signal,
  })
  if (physical) {
    if (schema.version !== undefined) throw new Error(translate("Invalid Lance version"))
  } else if (!Number.isSafeInteger(schema.version) || schema.version === undefined ||
    schema.version < 1 || (version !== undefined && version !== schema.version)) {
    throw new Error(translate("Invalid Lance version"))
  }
  const columns = lanceFields(schema.columns)
  const embedded = lanceFields(schema.columns, true)
  const binaryNames = new Set(embedded.map(c => c.name))
  const unnamed = columns.find(c => !c.original)
  const matches = filter === null ? undefined : schema.matches
  if (filter !== null && (!Array.isArray(matches) || matches.length > 100000 ||
    matches.some((n, i) => !Number.isSafeInteger(n) || n < 0 || n >= schema.total || (i > 0 && n <= matches[i - 1])))) {
    throw new Error(translate("Invalid filter response. Clear the filter or update the Lance plugin."))
  }
  const total = matches?.length ?? schema.total
  const snapshot = stat ? JSON.stringify([stat.etag, stat.last_modified, stat.size]) : 'v' + schema.version
  return {
    kind: 'lance', columns, totalRows: total,
    lance: { snapshot: filter === null ? snapshot : JSON.stringify([snapshot, filter]), version: schema.version, embedded,
      matches, unfiltered: schema.total,
      filterColumns: schema.columns.some(c => c.name === '_rowoffset') ? [] : schema.columns.filter(c => !c.omitted && filterColumn(c)),
      omitted: schema.columns.filter(c => c.omitted && !c.embedded).map(c => (c.name || '#' + c.id) + ' · ' + c.type) },
    async readRows(start, end, names, signal) {
      const wanted = names && new Set(names)
      const ids = wanted && new Set(columns.filter(c => wanted.has(c.name)).map(c => c.id))
      const projection = lanceColumns(columns, ids)
      const rows: LancePage['rows'] = []
      // Keep absolute row positions even if a single record exceeds the plugin budget.
      async function read(offset: number, limit: number): Promise<void> {
        signal?.throwIfAborted()
        try {
          const { data } = await apiClient.get<LancePage>(url, {
            params: { ...params, version: schema.version, columns: projection.columns,
              ...(matches ? { indices: JSON.stringify(matches.slice(offset, offset + limit)) } : { offset, limit }) }, signal,
          })
          if (data.version !== schema.version || data.total !== schema.total || data.offset !== (matches ? 0 : offset) || data.rows.length !== limit) {
            throw new Error(translate("Unexpected Lance page. Reload the dataset."))
          }
          for (const row of data.rows) {
            if (unnamed && Object.hasOwn(row, '')) {
              row[unnamed.name] = row['']
              delete row['']
            }
            rows.push(row)
          }
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 413)) throw error
          if (limit === 1) {
            rows.push({ [oversized]: true })
            return
          }
          const half = Math.floor(limit / 2)
          await read(offset, half)
          await read(offset + half, limit - half)
        }
      }
      if (projection.selected.size) {
        for (let offset = start; offset < Math.min(end, total); offset += 20) {
          await read(offset, Math.min(20, end - offset, total - offset))
        }
      }
      // Binary-only datasets need no JSON row request. Keep coordinates out
      // of Object.keys, raw JSON, clipboard content and field suggestions.
      if ((!columns.length && embedded.length) || names?.length === 0) {
        for (let i = start; i < Math.min(end, total); i++) rows.push({})
      }
      for (const [i, row] of rows.entries()) {
        if (embedded.length && !tooLarge(row)) attachImageRow(row, binaryNames, matches?.[start + i] ?? start + i)
      }
      return { rows, totalRows: total, hasMore: end < total }
    },
  }
}
