import { afterEach, expect, it, vi } from 'vitest'
import { apiClient, ApiError } from '@/api/client'
import { filterColumn, filterParams, parseConditions, validCondition } from './lance-filter'
import { lanceSource } from './lance-source'
import { detectEmbedded } from './lance-images'
import { cardColumns, completeRow } from './parquet-cards'
import { collectImages, shareUrl } from './dataset-viewer'
import { applyView, snapshotOf } from './view-presets'
import { defaultView } from './card-view'

const signal = new AbortController().signal
const condition = { field: 'score', op: 'gt', value: '90' }
const filter = JSON.stringify([condition])
const columns = [
  { name: 'score', type: 'Int64', id: 5 },
  { name: 'caption', type: 'Utf8', id: 9 },
  { name: 'photo', type: 'Binary', id: 10, omitted: true, embedded: true },
]
const schema = { total: 100, offset: 0, columns, version: 7, matches: [1, 13, 58] }
afterEach(() => vi.restoreAllMocks())

it('keeps filter values exact and limits conditions to supported scalar types', () => {
  expect(filterColumn(columns[2])).toBe(false)
  expect(filterColumn({ name: 'x.y', type: 'Int64' })).toBe(false)
  expect(parseConditions('bad')).toEqual([])
  expect(parseConditions(JSON.stringify(Array(5).fill(condition)))).toEqual([])
  const valid = (type: string, value: string, op = 'eq') =>
    validCondition({ field: 'a', op, value }, [{ name: 'a', type }])
  expect(valid('Int64', '9223372036854775807')).toBe(true)
  expect(valid('Int64', '9223372036854775808')).toBe(false)
  expect(valid('UInt8', '-1')).toBe(false)
  expect(valid('Float32', '1e99')).toBe(false)
  expect(valid('Float64', '1e-12')).toBe(true)
  expect(valid('Boolean', '0')).toBe(false)
  expect(valid('Utf8', '', 'null')).toBe(true)
  expect(valid('LargeUtf8', '图'.repeat(86))).toBe(false)
})

it('resets positional controls while preserving version, projection and images across presets and links', () => {
  const initial = new URLSearchParams({ version: '7', fields: '["caption"]', layout: 'grid', row: '42',
    embedded: '["photo"]', page: '3', viewer: '1', sample: 'x', matrix: '[]', compare: 'slider', blind: '2' })
  const next = filterParams(initial, [condition])
  expect(Object.fromEntries(next)).toEqual({ version: '7', fields: '["caption"]', layout: 'grid', embedded: '["photo"]', lf: filter })
  expect(applyView(next, snapshotOf(new URLSearchParams('layout=list'))!).get('lf')).toBe(filter)
  expect(new URL(shareUrl('https://test/r/data/a.lance/?' + next, 2)).searchParams.get('lf')).toBe(filter)
  expect(filterParams(next, []).has('lf')).toBe(false)
})

it('maps projected cards, full records, embedded thumbnails and probes to the same sparse offsets', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: schema })
    .mockRejectedValueOnce(new ApiError(413, 'large'))
    .mockResolvedValueOnce({ data: { ...schema, rows: [{ caption: 'b' }] } })
    .mockResolvedValueOnce({ data: { ...schema, rows: [{ caption: 'c' }] } })
    .mockResolvedValueOnce({ data: { ...schema, rows: [{ caption: 'b', score: 97 }] } })
  const source = await lanceSource('x.lance/', 's', '7', signal, filter)
  expect(source.totalRows).toBe(3)
  expect(source.lance?.snapshot).toContain('v7')
  const names = cardColumns(source, { ...defaultView, fields: ['caption'] })
  const page = await source.readRows(1, 21, names, signal)
  expect(page.hasMore).toBe(false)
  expect(get.mock.calls[1][1]?.params).toMatchObject({ indices: '[13,58]', columns: '[9]', version: 7 })
  expect(get.mock.calls[3][1]?.params).toMatchObject({ indices: '[58]' })
  expect(collectImages(page.rows[1], ['photo']).items[0].path).toBe('58')
  expect(await completeRow(source, 1)).toEqual({ caption: 'b', score: 97 })
  expect(get.mock.calls[4][1]?.params).toMatchObject({ indices: '[13]', columns: undefined })
  const blank = await source.readRows(0, 3, cardColumns(source, { ...defaultView, fields: [] }))
  expect(blank.rows).toEqual([{}, {}, {}])
  expect(get).toHaveBeenCalledTimes(5)
  const head = vi.spyOn(apiClient, 'head').mockResolvedValue({ status: 400 })
  await detectEmbedded([columns[2]], 'x.lance', 's', 7, 3, signal, schema.matches)
  expect(head.mock.calls[1][0]).toContain('offset=13&version=7')
})

it('rejects missing, unsorted and out-of-range matches instead of showing unfiltered data', async () => {
  const get = vi.spyOn(apiClient, 'get')
  for (const matches of [undefined, [2, 1], [3, 3], [-1], [100]]) {
    get.mockResolvedValueOnce({ data: { ...schema, matches } })
    await expect(lanceSource('x.lance/', 's', '7', signal, filter)).rejects.toThrow()
  }
  get.mockResolvedValueOnce({ data: { ...schema, matches: [] } })
  expect((await lanceSource('x.lance/', 's', '7', signal, filter)).totalRows).toBe(0)
  await expect(lanceSource('x.lance', 's', null, signal, filter)).rejects.toThrow()
})
