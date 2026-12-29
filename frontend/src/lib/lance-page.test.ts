import { expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { lanceColumns, readLancePage } from './lance-page'

it('selects only previewable columns in schema order and omits the default projection', () => {
  const fields = [{ id: 0 }, { id: 1, omitted: true }, { id: 4 }, { id: 9 }]
  const all = lanceColumns(fields)
  expect(all.available).toEqual([0, 4, 9])
  expect(all.columns).toBeUndefined()
  expect(lanceColumns(fields, all.selected).columns).toBeUndefined()
  expect(lanceColumns(fields, new Set()).selected.size).toBe(0)
  expect(lanceColumns(fields, new Set([9, 1, 0, 15])).columns).toBe('[0,9]')
})

it('uses the default projection for an omitted-only schema, even with an empty selection', () => {
  const fields = [{ id: 0, omitted: true }]
  expect(lanceColumns(fields).columns).toBeUndefined()
  expect(lanceColumns(fields, new Set()).columns).toBeUndefined()
})

it('keeps a 99-column projection short regardless of encoded name length', () => {
  const fields = Array.from({ length: 100 }, (_, id) => ({ id, name: '列'.repeat(76) + id }))
  const ids = fields.slice(1).map(f => f.id)
  expect(lanceColumns(fields, new Set(ids)).columns).toBe(JSON.stringify(ids))
})

const tooLarge = new ApiError(413, 'The preview exceeds the 4 MiB display limit.')

it.each([false, true])('keeps the adjoining edge on retry (backwards=%s)', async backwards => {
  const read = vi.fn(async (offset: number, limit: number) => {
    if (limit > 1) throw tooLarge
    return offset
  })
  const result = await readLancePage({ offset: 10, limit: 10, backwards }, read)
  expect(read.mock.calls).toEqual(backwards ? [[10, 10], [15, 5], [19, 1]] : [[10, 10], [10, 5], [10, 1]])
  expect(result).toEqual({ data: backwards ? 19 : 10, limit: 1 })
})

it('reports the row and backend limit if one row still fails', async () => {
  await expect(readLancePage({ offset: 8, limit: 1 }, async () => { throw tooLarge }))
    .rejects.toThrow(/row 9.*4 MiB/)
})

it('propagates other errors without changing the requested range', async () => {
  const error = new ApiError(403, 'Access denied')
  const read = vi.fn().mockRejectedValue(error)
  await expect(readLancePage({ offset: 0, limit: 10 }, read)).rejects.toBe(error)
  expect(read).toHaveBeenCalledTimes(1)
})
