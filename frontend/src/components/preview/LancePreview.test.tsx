import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { apiClient, ApiError } from '@/api/client'
import { LanceRowTooLarge } from '@/lib/lance-page'
import { LanceDataPage, LancePreview } from './LancePreview'

const query = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-query', () => ({ useQuery: query, keepPreviousData: vi.fn() }))

afterEach(() => vi.restoreAllMocks())

function preview(fileKey: string, src: string) {
  return renderToStaticMarkup(
    <MemoryRouter><LancePreview fileKey={fileKey} src={src} storage="local" /></MemoryRouter>,
  )
}

it('keeps a single-row failure navigable at the actual row', () => {
  query.mockReturnValue({ isError: true, error: new LanceRowTooLarge(10, new ApiError(413, 'Too large')) })
  const html = renderToStaticMarkup(<LanceDataPage fileKey="part.lance" src="/part" totalRows={20} />)
  expect(html).toContain('Cannot preview row 11')
  expect(html).toContain('value="11"')
  expect(html).toContain('Prev')
  expect(html).toContain('Next')
})

it('includes the physical file revision but keeps dataset queries tied to the snapshot', () => {
  query.mockReturnValue({ isPending: true })
  const key = (file: string, revision: string) => {
    preview(file, revision)
    return query.mock.lastCall?.[0].queryKey
  }
  expect(key('part.lance', '/part?v=2')).not.toEqual(key('part.lance', '/part?v=3'))
  expect(key('data.lance/', '/data?v=2')).toEqual(key('data.lance/', '/data?v=3'))
})

it.each(['set.lance/', 'part.lance'])('opens %s on Schema without requesting rows', fileKey => {
  query.mockClear()
  const columns = ['', 'Unnamed column #7', 'Unnamed column #7 (1)'].map((name, i) => ({
    id: 7 + i, name, type: 'Int64', nullable: true,
  }))
  query.mockReturnValue({ data: { total: 20, columns } })
  const html = preview(fileKey, '/sample')
  expect(html).toContain('href="/r/local/' + fileKey + '"')
  expect(html).toContain('Int64')
  expect(html).toContain('Select all previewable columns')
  expect(html).toContain('Preview Unnamed column #7 (2)')
  expect(query).toHaveBeenCalledTimes(1)
  expect(query.mock.lastCall?.[0].queryKey[0]).toBe('lance-schema')
})

it.each(['set.lance/', 'part.lance'])('keeps Data accessible for %s with only omitted columns', fileKey => {
  const columns = [{ id: 0, name: 'payload', type: 'Binary', nullable: true, omitted: true }]
  query.mockReturnValue({ data: { total: 12, columns } })
  const html = preview(fileKey, '/sample')
  expect(html).not.toContain('Browse as cards')
  const dataTab = html.match(/<button[^>]*>Data<\/button>/)?.[0]
  expect(dataTab).toBeDefined()
  expect(dataTab).not.toContain(' disabled=')
})

function readPage(columns: string, unnamed?: string) {
  query.mockReturnValue({ isPending: true })
  renderToStaticMarkup(
    <LanceDataPage fileKey="set.lance/" src="/set" totalRows={20} version={3} columns={columns} unnamed={unnamed} />,
  )
  const { queryKey, queryFn } = query.mock.lastCall![0]
  expect(queryKey).toContain(columns)
  return queryFn({ signal: new AbortController().signal })
}

it.each([{ ids: [7] }, { ids: [7, 8] }, { ids: [8] }])('keeps unnamed and real columns distinct for $ids', async ({ ids }) => {
  const unnamed = 'Unnamed column #7 (1)'
  const columns = [{ id: 7, name: '' }, { id: 8, name: 'Unnamed column #7' }].filter(c => ids.includes(c.id))
  const row = Object.fromEntries(columns.map(c => [c.name, c.id * 100]))
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { columns, rows: [row, {}] } })

  const { data } = await readPage(JSON.stringify(ids), unnamed)
  for (const { id, name } of columns) {
    expect(data.columns).toContainEqual({ id, name })
    expect(data.rows[0][name]).toBe(row[name])
  }
  expect(data.rows).toEqual([row, {}])
})

it('keeps the selected columns when shrinking the page', async () => {
  const columns = '[0,7]'
  const get = vi.spyOn(apiClient, 'get')
    .mockRejectedValueOnce(new ApiError(413, 'Too large'))
    .mockRejectedValueOnce(new ApiError(413, 'Too large'))
    .mockResolvedValueOnce({ data: { rows: [] } })

  await readPage(columns)
  expect(get.mock.calls.map(([, config]) => config?.params)).toEqual(
    [10, 5, 1].map(limit => expect.objectContaining({ columns, offset: 0, limit, version: 3 })),
  )
})
