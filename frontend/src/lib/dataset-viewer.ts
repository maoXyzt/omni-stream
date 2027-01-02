import { readAnalysis, writeAnalysis, type Analysis } from './image-analysis'
import { readSample, sampleRows } from './sampling'
import { fieldValue } from './nested-fields'
import { cellValueToPath } from './rows-paths'

// These coordinates are image references only, never ordinary record values.
const inline = new WeakMap<object, { fields: ReadonlySet<string>; offset: number }>()

export function attachImageRow(row: object, fields: ReadonlySet<string>, offset: number) {
  inline.set(row, { fields, offset })
}

export function imageValue(row: Record<string, unknown>, field: string) {
  const ref = inline.get(row)
  return ref?.fields.has(field) ? String(ref.offset) : fieldValue(row, field)
}

export const ROWS_PAGE = 20

// Both the URL and visible labels use one-based positions, including holes in arrays.
export interface ImagePosition {
  field: string
  index: number
}
export interface DatasetImage extends ImagePosition {
  path: string
}

function positive(raw: string | null) {
  const n = Number(raw)
  return raw && /^\d+$/.test(raw) && Number.isSafeInteger(n) && n > 0 && n <= Number.MAX_SAFE_INTEGER - ROWS_PAGE ? n : null
}

export type CompareMode = 'split' | 'slider' | 'toggle' | 'overlay' | 'mask' | 'difference'
export interface Comparison {
  mode: CompareMode
  second: ImagePosition
  divider: number
  showB: boolean
  analysis?: Analysis
  opacity?: number
  color?: string
}

export function sameImage(a: ImagePosition, b: ImagePosition) {
  return a.field === b.field && a.index === b.index
}

export function readComparison(params: URLSearchParams, fields: string[]): Comparison | undefined {
  const first = readPosition(params)
  const mode = params.get('compare')
  const field = params.get('fieldB')
  const index = positive(params.get('indexB'))
  if (!first.viewer || !first.field || !fields.includes(first.field) ||
      !field || !fields.includes(field) || !index || sameImage(first, { field, index }) ||
      (mode !== 'split' && mode !== 'slider' && mode !== 'toggle' && mode !== 'overlay' && mode !== 'mask' && mode !== 'difference')) return
  const divider = positive(params.get('divider'))
  const opacity = params.get('opacity')
  const color = params.get('maskColor')
  return {
    ...readAnalysis(params, field => fields.includes(field)),
    ...(opacity && /^(100|[1-9]?[0-9])$/.test(opacity) && { opacity: Number(opacity) }),
    ...(color && /^[a-fA-F0-9]{6}$/.test(color) && { color: '#' + color }),
    mode, second: { field, index }, divider: divider && divider <= 99 ? divider : 50,
    showB: params.get('side') === 'b' }
}

export function readPosition(params: URLSearchParams) {
  const row = positive(params.get('row'))
  const page = row ? Math.ceil(row / ROWS_PAGE) : positive(params.get('page')) ?? 1
  return {
    row,
    pageIndex: page - 1,
    viewer: !!row && params.get('viewer') === '1',
    field: params.get('field') ?? '',
    index: positive(params.get('index')) ?? 1,
  }
}

export function pageParams(params: URLSearchParams, pageIndex: number) {
  const next = new URLSearchParams(params)
  for (const key of ['row', 'viewer', 'focus', 'sampleReturn', 'field', 'index', 'compare', 'fieldB', 'indexB', 'divider', 'side', 'opacity', 'maskColor', 'pixels', 'blind']) next.delete(key)
  if (pageIndex > 0) next.set('page', String(pageIndex + 1))
  else next.delete('page')
  return next
}

// A temporary viewer can move freely, even through another sampled row.
// Only accept return targets belonging to this exact sequence.
export function sampleReturn(params: URLSearchParams, sequence: number[]) {
  const target = positive(params.get('sampleReturn'))
  return params.get('viewer') === '1' && target && sequence.includes(target) ? target : null
}

export function rowParams(params: URLSearchParams, row: number, image?: ImagePosition, comparison?: Comparison) {
  const next = pageParams(params, Math.floor((row - 1) / ROWS_PAGE))
  next.set('row', String(row))
  if (image) {
    next.set('viewer', '1')
    const sample = readSample(params.get('sample'))
    if (sample) {
      const sequence = sampleRows(sample)
      const origin = readPosition(params)
      const back = sampleReturn(params, sequence) ??
        (origin.row && sequence.includes(origin.row) && !sequence.includes(row) ? origin.row : null)
      if (back) next.set('sampleReturn', String(back))
    }
    if (params.get('viewer') === '1' && params.get('focus') === '1') next.set('focus', '1')
    next.set('field', image.field)
    next.set('index', String(image.index))
    if (comparison) {
      writeAnalysis(next, comparison.analysis)
      next.set('compare', comparison.mode)
      next.set('fieldB', comparison.second.field)
      next.set('indexB', String(comparison.second.index))
      if (comparison.divider !== 50) next.set('divider', String(comparison.divider))
      if (comparison.opacity !== undefined) next.set('opacity', String(comparison.opacity))
      if (comparison.color) next.set('maskColor', comparison.color.slice(1))
      if (comparison.showB) next.set('side', 'b')
    }
  }
  return next
}

export function shareUrl(href: string, row: number, image?: ImagePosition, comparison?: Comparison) {
  const url = new URL(href)
  url.search = rowParams(url.searchParams, row, image, comparison).toString()
  return url.href
}

// Cards keep only enough paths for the mosaic and its overflow action.
// The viewer enumerates a single record, never adjacent records or pages.
export function collectImages(row: Record<string, unknown>, fields: string[], limit = Infinity) {
  const items: DatasetImage[] = []
  let count = 0
  for (const field of fields) {
    const value = imageValue(row, field)
    const values = Array.isArray(value) ? value : [value]
    for (let i = 0; i < values.length; i++) {
      const path = cellValueToPath(values[i])
      if (!path) continue
      count++
      if (items.length < limit) items.push({ field, index: i + 1, path })
    }
  }
  return { items, count }
}

export function imageOffset(items: DatasetImage[], preferred: ImagePosition) {
  const exact = items.findIndex((item) => item.field === preferred.field && item.index === preferred.index)
  if (exact >= 0) return exact
  return Math.max(0, items.findIndex((item) => item.field === preferred.field))
}


// Find a second field before falling back to another item of the first array.
// Stop at the first usable pair, without materializing the whole gallery.
export function cardPair(row: Record<string, unknown>, fields: string[]) {
  let first: DatasetImage | undefined
  let alternative: DatasetImage | undefined
  for (const field of fields) {
    const value = imageValue(row, field)
    const values = Array.isArray(value) ? value : [value]
    for (let i = 0; i < values.length; i++) {
      const path = cellValueToPath(values[i])
      if (!path) continue
      const item = { field, index: i + 1, path }
      if (!first) first = item
      else if (first.field !== field) return { first, second: item }
      else {
        alternative = item
        break
      }
    }
  }
  return { first, second: alternative }
}
