import { afterEach, expect, it, vi } from 'vitest'
import { apiClient, ApiError } from '@/api/client'
import { lanceFields, lanceRoute, lanceSource, tooLarge } from './lance-source'
import { defaultView, readCardView } from './card-view'
import { cardColumns, completeRow } from './parquet-cards'
import { applyView, snapshotOf } from './view-presets'

const signal = new AbortController().signal
const columns = ['image.path', 'prompt', 'embedding', 'blob', '', '#14'].map((name, i) => ({
  name, id: 10 + i, nullable: true, omitted: i === 3,
  type: ['Utf8', 'Utf8', 'FixedSizeList(Float32, 64)', 'Binary'][i] ?? 'Int64',
}))
const schema = { columns, version: 7, total: 23, rows: [], offset: 0 }
afterEach(() => vi.restoreAllMocks())

it('preserves directory identity, selected fields and version independently of view presets', () => {
  const fields = lanceFields(columns).map(c => c.name)
  expect(fields).toEqual(['image.path', 'prompt', 'embedding', '#14_', '#14'])
  const url = new URL(lanceRoute('my data', 'a#b.lance/', 7, fields), 'https://test')
  expect(url.pathname).toBe('/r/my%20data/a%23b.lance/')
  expect(readCardView(url.searchParams).fields).toEqual(fields)
  expect(applyView(url.searchParams, snapshotOf(new URLSearchParams('layout=grid'))!).get('version')).toBe('7')
  expect(lanceRoute('s', 'part.lance')).toBe('/r/s/part.lance')
})

it('projects by schema ID including image paths and restores full rows', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: schema })
    .mockResolvedValueOnce({ data: { ...schema, offset: 22, rows: [{ prompt: null }] } })
    .mockResolvedValueOnce({ data: { ...schema, offset: 22, rows: [{ '': '9007199254740993', embedding: [1] }] } })
  const source = await lanceSource('a.lance/', 's', '7', signal)
  expect(source.lance?.omitted).toEqual(['blob · Binary'])
  expect(cardColumns(source, defaultView)).not.toContain('embedding')
  const names = cardColumns(source, { ...defaultView, fields: ['prompt'] }, ['image.path'])
  expect(await source.readRows(22, 42, names, signal)).toEqual({ rows: [{ prompt: null }], totalRows: 23, hasMore: false })
  expect(get.mock.calls[1][1]).toMatchObject({ signal, params: { version: 7, offset: 22, limit: 1, columns: '[10,11]' } })
  expect(await completeRow(source, 22)).toEqual({ '#14_': '9007199254740993', embedding: [1] })
  expect(get.mock.calls[2][1]?.params).toMatchObject({ columns: undefined, version: 7 })
})

it('splits 413s in order without shifting later records or swallowing other errors', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: schema })
    .mockImplementation(async (_, options) => {
      const { offset, limit, version } = options?.params as { offset: number; limit: number; version: number }
      if (offset <= 6 && offset + limit > 6) throw new ApiError(413, 'large')
      return { data: { ...schema, offset, version, rows: Array.from({ length: limit }, (_, i) => ({ id: offset + i })) } }
    })
  const source = await lanceSource('a.lance/', 's', null, signal)
  const { rows, hasMore } = await source.readRows(0, 20)
  expect(rows).toHaveLength(20)
  expect(hasMore).toBe(true)
  expect(tooLarge(rows[6])).toBe(true)
  expect(rows[7].id).toBe(7)
  expect(rows[19].id).toBe(19)
  await expect(completeRow(source, 6)).rejects.toThrow()
  get.mockRejectedValueOnce(new ApiError(403, 'denied'))
  await expect(source.readRows(0, 20)).rejects.toMatchObject({ status: 403 })
})

it('rejects invalid snapshots, mismatched responses and cancellation', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: schema })
  await expect(lanceSource('a.lance/', 's', '1e3', signal)).rejects.toThrow()
  await expect(lanceSource('part.lance', 's', '7', signal)).rejects.toThrow()
  expect(get).not.toHaveBeenCalled()
  await expect(lanceSource('a.lance/', 's', '8', signal)).rejects.toThrow()
  const source = await lanceSource('a.lance/', 's', '7', signal)
  await expect(completeRow(source, schema.total)).rejects.toThrow('Full record unavailable')
  await expect(source.readRows(0, 1)).rejects.toThrow()
  get.mockResolvedValueOnce({ data: { ...schema, version: -1 } })
  await expect(lanceSource('a.lance/', 's', null, signal)).rejects.toThrow()
  await expect(source.readRows(0, 1, undefined, AbortSignal.abort())).rejects.toThrow()
})
