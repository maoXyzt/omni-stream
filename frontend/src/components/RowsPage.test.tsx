import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'
import { withImageSetup } from '@/lib/image-setup'
import { RowsPage } from './RowsPage'

function renderPage(client: QueryClient, search = '', file = 'train.jsonl') {
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/r/data/' + file + search]}>
        <Routes>
          <Route path="/r/:storage/*" element={<RowsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

it('keeps the visible link and file labels alongside accessible button names', () => {
  const html = renderPage(new QueryClient())
  expect(html).toMatch(/aria-label="Copy card link"[^>]*>.*?<span[^>]*>Copy link<\/span><\/button>/s)
  expect(html).toContain('>train.jsonl</h1>')
  expect(html).toContain('Files</button>')
})

it.each([true, false])('offers retry after the first storage request fails (shared setup %s)', async (shared) => {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } })
  client.setQueryData(['rows-source', 'data', 'train.jsonl'], { kind: 'jsonl', columns: [], totalRows: 0 })
  await client.prefetchQuery({
    queryKey: ['storages'],
    queryFn: async () => { throw new Error('Network unavailable') },
    retry: false,
  })
  const query = withImageSetup(new URLSearchParams(), { storage: 'media', root: '/', fields: ['image'] })
  const html = renderPage(client, shared ? '?' + query : '')
  expect(html).toContain('Could not load storage list')
  expect(html).toContain('Network unavailable')
  expect(html).toContain('Retry</button>')
  expect(html).not.toContain('Image storage unavailable')
})

it('distinguishes a zero-match filter from an empty file', () => {
  const client = new QueryClient()
  const filter = JSON.stringify([{ field: 'id', op: 'gt', value: '7' }])
  client.setQueryData(['lance-source', 'data', 'a.lance/', '1', filter], {
    kind: 'lance', columns: [{ name: 'id', type: 'Int64' }], totalRows: 0,
    lance: { version: 1, snapshot: 'v1', matches: [], unfiltered: 5, omitted: [] },
  })
  const html = renderPage(client, '?' + new URLSearchParams({ version: '1', lf: filter }), 'a.lance/')
  expect(html).toContain('No matching records')
  expect(html).not.toContain('Empty file')
  expect(html).toContain('Clear filter')
})

it('keeps copy disabled after failed detection until an explicit embedded selection is saved', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retryOnMount: false } } })
  client.setQueryData(['lance-source', 'data', 'a.lance/', '1'], {
    kind: 'lance', columns: [], totalRows: 0,
    lance: { version: 1, snapshot: 'v1', embedded: [{ name: 'photo', id: 0 }], omitted: [] },
  })
  await client.prefetchQuery({ queryKey: ['lance-images', 'data', 'a.lance/', 'v1'],
    queryFn: async () => { throw new Error('Offline') }, retry: false })
  const render = (extra = '') => renderPage(client, '?version=1&layout=list' + extra, 'a.lance/')
  const copy = (html: string) => html.match(/<button[^>]*aria-label="Copy card link"[^>]*>/)?.[0]
  expect(render()).toContain('Retry image detection')
  expect(copy(render())).toContain(' disabled=')
  expect(copy(render('&embedded=[]'))).not.toContain(' disabled=')
})

it('waits for a resolved view before offering to copy a bare link', () => {
  const client = new QueryClient()
  const copy = (search: string) => renderPage(client, search).match(/<button[^>]*aria-label="Copy card link"[^>]*>/)?.[0]
  expect(copy('')).toContain(' disabled=')
  expect(copy('?layout=grid')).not.toContain(' disabled=')
  expect(copy('?layout=list')).not.toContain(' disabled=')
})

it.each([
  ['local', undefined, '', true],
  ['s3', 'photos', '', true],
  ['s3', null, '', false],
  ['s3', null, 'photos/', true],
] as const)('handles %s bucket %s at prefix "%s"', (type, bucket, prefix, allowed) => {
  const client = new QueryClient()
  client.setQueryData(['storages'], { storages: [{ name: 'data', type, valid: true, s3: { bucket } }] })
  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/dataset/data/' + prefix]}>
        <Routes>
          <Route path="/dataset/:storage/*" element={<RowsPage folder />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(html.includes('Back to file browser')).toBe(allowed)
  if (allowed && !prefix) expect(html).toContain('>data</h1>')
})
