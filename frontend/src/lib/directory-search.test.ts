import { expect, it, vi } from 'vitest'
import { matches, parseSearch, scanFolder, searchDefaults, maxHits } from './directory-search'

const entry = (key: string) => ({
  key,
  size: 1048576,
  last_modified: '2026-03-02T00:00:00Z',
  is_dir: key.endsWith('/'),
  is_symlink: false,
})
const page = (keys: string[], next_token: string | null = null) => ({
  entries: keys.map(entry),
  next_token,
})
const signal = new AbortController().signal

it('walks each cursor chain, discovers folders even when names do not match, and avoids links', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({
      entries: [entry('a/d/'), { ...entry('a/link/'), is_symlink: true }, entry('a/')],
      next_token: 't',
    })
    .mockResolvedValueOnce(page(['a/file.png']))
    .mockResolvedValueOnce(page(['a/d/file.png']))
  const report = vi.fn()
  await scanFolder(
    'a/',
    { ...searchDefaults, scope: 'tree', name: 'file', mode: 'prefix' },
    true,
    signal,
    list,
    report,
  )
  expect(list.mock.calls).toEqual([
    ['a/', undefined],
    ['a/', 't'],
    ['a/d/', undefined],
  ])
  expect(report).toHaveBeenLastCalledWith({
    scanned: 5,
    requests: 3,
    hits: [entry('a/file.png'), entry('a/d/file.png')],
    status: 'Complete',
  })
})
it('only narrows the remote prefix for case sensitive single-folder S3 searches', async () => {
  const list = vi.fn(async () => page([]))
  const c = { ...searchDefaults, mode: 'prefix', name: 'Train' }
  await scanFolder('bucket/', c, true, signal, list, vi.fn())
  await scanFolder('bucket/', c, false, signal, list, vi.fn())
  await scanFolder('bucket/', { ...c, mode: 'contains' }, true, signal, list, vi.fn())
  expect(list.mock.calls).toEqual([
    ['bucket/Train', undefined],
    ['bucket/', undefined],
    ['bucket/', undefined],
  ])
})
it('round trips filters with inclusive UTC and byte bounds, rejecting unknown dates', () => {
  const c = {
    ...searchDefaults,
    name: 'CAT',
    extension: '.JPG',
    since: '2026-03-02',
    min: '1',
    max: '1',
  }
  expect(parseSearch(JSON.stringify(c))).toEqual(c)
  expect(parseSearch('{"min":".5","max":"1e3"}')).toMatchObject({ min: '.5', max: '1e3' })
  expect(matches(entry('cat.jpg'), c)).toBe(true)
  expect(matches({ ...entry('cat.jpg'), last_modified: null }, c)).toBe(false)
  expect(matches(entry('cat.png'), c)).toBe(false)
  expect(matches({ ...entry('cat.jpg'), size: 1 }, c)).toBe(false)
  expect(parseSearch('{"budget":"Infinity","scope":"all"}')).toEqual(searchDefaults)
})
it('stops on repeated tokens, request and result limits without claiming completion', async () => {
  const report = vi.fn()
  await scanFolder('', searchDefaults, false, signal, async () => page([], 'a'), report)
  expect(report.mock.lastCall?.[0]).toMatchObject({
    requests: 2,
    status: expect.stringMatching(/Repeated/),
  })
  let i = 0
  await scanFolder(
    '',
    { ...searchDefaults, budget: '5' },
    false,
    signal,
    async () => page([], String(++i)),
    report,
  )
  expect(i).toBe(5)
  expect(report.mock.lastCall?.[0].status).toContain('partial')
  await scanFolder(
    '',
    searchDefaults,
    false,
    signal,
    async () => page(Array.from({ length: maxHits + 1 }, (_, i) => String(i))),
    report,
  )
  expect(report.mock.lastCall?.[0].hits).toHaveLength(maxHits)
  expect(report.mock.lastCall?.[0].status).toContain('partial')
})
it('drops late responses on cancel', async () => {
  const ctrl = new AbortController()
  const report = vi.fn()
  await expect(
    scanFolder(
      '',
      searchDefaults,
      false,
      ctrl.signal,
      async () => {
        ctrl.abort()
        return page(['late'])
      },
      report,
    ),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(report).toHaveBeenCalledTimes(1)
})

it('compares local Unix seconds and S3 dates against the same midnight UTC', () => {
  const c = { ...searchDefaults, since: '2026-03-02' }
  const accepts = (last_modified: string) => matches({ ...entry('a'), last_modified }, c)
  expect(accepts('1772409600')).toBe(true)
  expect(accepts('1772409599')).toBe(false)
  expect(accepts('Mon, 02 Mar 2026 00:00:00 GMT')).toBe(true)
  expect(accepts('2026-03-02T00:00:00+01:00')).toBe(false)
  expect(accepts('invalid')).toBe(false)
})
