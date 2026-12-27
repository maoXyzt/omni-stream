import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { apiClient, ApiError } from '@/api/client'
import { LanceRowTooLarge } from '@/lib/lance-page'
import { LanceDataPage, LancePreview } from './LancePreview'

const query = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-query', () => ({ useQuery: query, keepPreviousData: vi.fn() }))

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
  const columns = [
    { id: 0, name: 'id', type: 'Int64', nullable: false },
    { id: 7, name: '', type: 'Int64', nullable: true },
  ]
  query.mockReturnValue({ data: { total: 20, columns } })
  const html = preview(fileKey, '/sample')
  expect(html).toContain('Int64')
  expect(html).toContain('aria-label="Preview id"')
  expect(html).toContain('aria-label="Preview Unnamed column #7"')
  expect(html).toContain('aria-label="Select all previewable columns"')
  expect(query).toHaveBeenCalledTimes(1)
  expect(query.mock.lastCall?.[0].queryKey[0]).toBe('lance-schema')
})

it('reserves a unique label across the full schema', () => {
  const columns = ['', 'Unnamed column #7', 'Unnamed column #7 (1)'].map((name, i) => ({
    id: 7 + i, name, type: 'Int64', nullable: true,
  }))
  query.mockReturnValue({ data: { total: 1, columns } })
  expect(preview('set.lance/', '/set')).toContain('aria-label="Preview Unnamed column #7 (2)"')
})

it.each([{ ids: [7] }, { ids: [7, 8] }, { ids: [8] }])('keeps unnamed and real columns distinct for $ids', async ({ ids }) => {
  const unnamed = 'Unnamed column #7 (1)'
  const real = 'Unnamed column #7'
  const fields = [{ id: 7, name: '' }, { id: 8, name: real }].filter(c => ids.includes(c.id))
  const row = Object.fromEntries(fields.map(c => [c.name, c.id * 100]))
  const page = { columns: fields, rows: [row, {}], total: 2, offset: 0 }
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: page })
  const view = <LanceDataPage fileKey="set.lance/" src="/set" totalRows={2} columns={JSON.stringify(ids)} unnamed={unnamed} />
  try {
    query.mockReturnValue({ isPending: true })
    renderToStaticMarkup(view)
    const result = await query.mock.lastCall![0].queryFn({ signal: new AbortController().signal })
    if (!('' in row)) expect(result.data).toBe(page)
    expect(result.data.rows[1]).toEqual({})
    expect(row).not.toHaveProperty(unnamed)
    query.mockReturnValue({ data: result })
    const html = renderToStaticMarkup(view)
    for (const field of fields) {
      expect(html).toContain(`aria-label="Sort by ${field.name || unnamed}"`)
      expect(html).toContain(String(row[field.name]))
    }
  } finally {
    get.mockRestore()
  }
})

it('keeps the selected columns in the query key and each smaller request', async () => {
  query.mockReturnValue({ isPending: true })
  const columns = '[0,7]'
  renderToStaticMarkup(
    <LanceDataPage fileKey="set.lance/" src="/set" totalRows={20} version={3} columns={columns} />,
  )
  const { queryKey, queryFn } = query.mock.lastCall![0]
  expect(queryKey).toContain(columns)
  const get = vi.spyOn(apiClient, 'get')
    .mockRejectedValueOnce(new ApiError(413, 'Too large'))
    .mockRejectedValueOnce(new ApiError(413, 'Too large'))
    .mockResolvedValueOnce({ data: { rows: [] } })
  try {
    await queryFn({ signal: new AbortController().signal })
    expect(get.mock.calls.map(([, config]) => config?.params)).toEqual(
      [10, 5, 1].map(limit => expect.objectContaining({ columns, offset: 0, limit, version: 3 })),
    )
  } finally {
    get.mockRestore()
  }
})
