import { afterEach, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { changedFields, snapshot, switchVersion } from './lance-history'

const id = { name: 'id', type: 'Int64', nullable: false, id: 0 }
const data = { columns: [id], committed_at: '2026-12-01T00:00:00Z', version: 2, total: 1, fragments: 1, versions: [2, 1] }
afterEach(() => vi.restoreAllMocks())

it('compares top-level fields by name even when IDs change or are reused', () => {
  const before = [id, { ...id, name: 'label', id: 1 }, { ...id, name: 'gone', id: 2 }, { ...id, name: '', id: 3 }]
  const after = [{ ...id, id: 1 }, { ...id, name: 'label', type: 'Utf8' }, { ...id, name: 'new', id: 2 }, { ...id, name: '', id: 3, nullable: true }]
  expect(changedFields(before, after).map(c => c.name)).toEqual(['label', 'gone', '', 'new'])
  expect(changedFields(before, before)).toEqual([])
})

it('keeps display and filter settings but clears snapshot-relative selections', () => {
  const saved = { layout: 'grid', embedded: '["photo"]', fields: '["id"]', lf: '[]' }
  const params = new URLSearchParams({ ...saved, version: '2', history: '1', row: '1', page: '3', viewer: '1', similar: '{}', sample: 'a', matrix: 'b' })
  expect(Object.fromEntries(switchVersion(params, 1))).toEqual({ ...saved, version: '1' })
  expect(Object.fromEntries(switchVersion(params))).toEqual(saved)
  expect(params.get('history')).toBe('1')
})

it('requests a scoped listing only for the current snapshot and rejects stale versions', async () => {
  const signal = new AbortController().signal
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data })
  for (const invalid of [0, -1, 1.5, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(snapshot('s', 'dir/a.lance/', invalid, false, signal)).rejects.toThrow()
  }
  expect(get).not.toHaveBeenCalled()
  expect(await snapshot('s', 'dir/a.lance/', 2, true, signal)).toEqual(data)
  expect(get.mock.calls[0][1]).toEqual({ params: { storage: 's', version: 2, schema_only: true, history: true }, signal })
  await expect(snapshot('s', 'dir/a.lance/', 1, false, signal)).rejects.toThrow()
  expect(get.mock.calls[1][1]?.params).toMatchObject({ version: 1, history: undefined })
  for (const versions of [undefined, [1], [1, 2], [2, 2], [2, -1]]) {
    get.mockResolvedValueOnce({ data: { ...data, versions } })
    await expect(snapshot('s', 'dir/a.lance/', 2, true, signal)).rejects.toThrow()
  }
})
