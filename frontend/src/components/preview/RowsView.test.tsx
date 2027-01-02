// @vitest-environment jsdom
import { setLanguage } from '@/i18n'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as grid from '@/lib/experiment-grid'
import { RowsView } from './RowsView'
import type { RowsSource } from '@/lib/rows-source'

const roster = vi.hoisted(() => ({ ready: false }))
vi.mock('@/hooks/use-storage', () => ({
  useStorages: () => ({
    isPending: !roster.ready,
    data: roster.ready ? { storages: [{ name: 'local', type: 'local', valid: true }] } : undefined,
  }),
  useFileStat: () => ({}),
  useServerInfo: () => ({}),
}))

const rows = [{ source: 'source.svg', mask: 'mask.svg' }, { source: 'other.svg', mask: 'mask.svg' }]
const page = { rows, totalRows: 2, hasMore: false }
const source: RowsSource = { kind: 'jsonl', columns: [], totalRows: 2, readRows: async () => page }
const container = document.createElement('div')
let root: ReturnType<typeof createRoot>
let client: QueryClient
function Location() {
  return <output>{useLocation().search}</output>
}
function render(params: URLSearchParams, file = 'a.jsonl', input = page) {
  client.setQueryData(['rows-data', 'local', file, 0], { pageIndex: 0, page: input })
  return act(async () => root.render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/r/local/' + file + '?' + params]}>
      <RowsView storage="local" source={source} fileKey={file} />
      <Location />
    </MemoryRouter>
  </QueryClientProvider>))
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  roster.ready = false
  client = new QueryClient()
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  client.clear()
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('preserves a shared Focus comparison when rows arrive before the storage roster', async () => {
  const params = new URLSearchParams({
    images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
    row: '1', viewer: '1', focus: '1', field: 'source', index: '1',
    compare: 'mask', fieldB: 'mask', indexB: '1', opacity: '40',
  })
  await render(params)
  const next = () => document.querySelector<HTMLButtonElement>('[aria-label="Next row"]')!
  expect(next().disabled).toBe(true)
  expect(document.querySelector<HTMLButtonElement>('[aria-label="Copy focus link"]')!.disabled).toBe(true)
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' })) })
  expect(container.querySelector('output')!.textContent).toBe('?' + params)
  roster.ready = true
  await render(params)
  expect(next().disabled).toBe(false)
  await act(async () => next().click())
  const search = new URLSearchParams(container.querySelector('output')!.textContent!)
  expect(search.get('row')).toBe('2')
  for (const key of ['compare', 'fieldB', 'indexB', 'opacity']) expect(search.get(key)).toBe(params.get(key))
})

it('dismisses setup suggestions per file and prioritizes conversations', async () => {
  roster.ready = true
  const params = new URLSearchParams('layout=list')
  await render(params)
  expect(container.textContent).toContain('Set up images')
  const dismiss = () => container.querySelector<HTMLButtonElement>('[aria-label="Dismiss suggestion"]')
  act(() => dismiss()!.click())
  expect(dismiss()).toBeNull()
  const chat = { ...page, rows: rows.map(row => ({ ...row, messages: [] })) }
  await render(params, 'b.jsonl', chat)
  expect(container.textContent).toContain('Try conversation view')
  expect(container.textContent).not.toContain('Set up images')
  await render(params)
  expect(dismiss()).toBeNull()
})

it('does not show suggestions over a configured shared view', async () => {
  await render(new URLSearchParams({ fields: '["source"]' }))
  expect(container.querySelector('[aria-label="Dismiss suggestion"]')).toBeNull()
})

it.each([false, true])('restores the sample after a detour (direct link: %s)', async direct => {
  roster.ready = true
  const params = new URLSearchParams('row=1&sample=stride.1.2.1.1')
  if (direct) {
    params.set('viewer', '1')
    params.set('focus', '1')
    params.set('row', '2')
    params.set('sampleReturn', '1')
  }
  const original = HTMLElement.prototype.scrollIntoView
  HTMLElement.prototype.scrollIntoView = vi.fn()
  try {
    await render(params)
    if (!direct) {
      await act(async () => container.querySelector<HTMLButtonElement>('#dataset-row-2 [data-card-action=focus]')!.click())
    }
    const search = () => new URLSearchParams(container.querySelector('output')!.textContent!)
    expect(search().get('sampleReturn')).toBe('1')
    expect(search().get('row')).toBe('2')
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Close viewer"]')!.click())
    expect(search().get('row')).toBe('1')
    expect(search().get('sample')).toBe('stride.1.2.1.1')
    expect(search().has('sampleReturn')).toBe(false)
    expect(container.querySelector('[aria-label="End sample"]')).not.toBeNull()
  } finally {
    HTMLElement.prototype.scrollIntoView = original
  }
})

it('opens a shared projected page and fetches just the selected full record for Raw JSON', async () => {
  const readRows = vi.fn(async (start: number, end: number, fields?: string[]) => ({
    rows: rows.slice(start, end).map(row => fields ? { source: row.source } : row),
    totalRows: 2, hasMore: false,
  }))
  const parquet: RowsSource = {
    kind: 'parquet', columns: ['source', 'mask'].map(name => ({ name, type: 'STRING' })),
    totalRows: 2, readRows,
  }
  const params = new URLSearchParams({ fields: '["source"]' })
  await act(async () => root.render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/r/local/a.parquet?' + params]}>
      <RowsView storage="local" source={parquet} fileKey="a.parquet" />
    </MemoryRouter>
  </QueryClientProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  expect(readRows).toHaveBeenCalledWith(0, expect.any(Number), ['source'])
  const button = container.querySelector<HTMLButtonElement>('#dataset-row-2 [data-card-action=json]')
  expect(button).toBeTruthy()
  await act(async () => button?.click())
  expect(readRows).toHaveBeenLastCalledWith(1, 2)
  expect(document.body.querySelector('[role=dialog] pre')?.textContent).toContain('mask.svg')
})

it('opens a shared experiment grid and compares images from different records', async () => {
  roster.ready = true
  await render(new URLSearchParams({
    matrix: '[]', images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
  }))
  const tiles = document.querySelectorAll('[data-grid-tile]')
  expect(tiles.length).toBe(4)
  expect(tiles[0].getAttribute('aria-label')).toBe('#1 · source')
  const selectFirst = () => tiles[0].querySelector<HTMLButtonElement>('button[aria-label="Open image at full size"]')!.click()
  await act(async () => selectFirst())
  const clear = document.querySelector<HTMLButtonElement>('[aria-label="Clear reference #1 · source"]')!
  expect(clear.parentElement?.querySelector('h2')?.textContent).toBe('Experiment grid')
  await act(async () => clear.click())
  expect(clear.isConnected).toBe(false)
  for (const n of [0, 3]) {
    await act(async () => tiles[n].querySelector<HTMLButtonElement>('button[aria-label="Open image at full size"]')!.click())
  }
  const comparison = document.querySelector('[aria-label="Image comparison"]')!
  const zoom = comparison.querySelector('[aria-label="Image zoom"]')!
  expect([...zoom.querySelectorAll('button')].map(b => b.getAttribute('aria-label'))).toEqual([
    'Original resolution', 'Zoom out', 'Fit both images', 'Zoom in',
  ])
  expect(comparison.querySelector('select[aria-label="Image A"]')?.getAttribute('title')).toContain('#1')
  expect(comparison.querySelector('select[aria-label="Image B"]')?.getAttribute('title')).toContain('#2')
  await act(async () => comparison.querySelector<HTMLButtonElement>('[aria-label="Difference"]')!.click())
  await act(async () => [...comparison.querySelectorAll('button')].find(b => b.textContent === 'Heatmap')!.click())
  expect(comparison.querySelectorAll('[aria-label="Region mask"] option')).toHaveLength(3)
})

it('keeps the grid controls mounted across URL updates', async () => {
  roster.ready = true
  await render(new URLSearchParams({
    matrix: '[]', images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
  }))
  const axis = document.querySelector<HTMLSelectElement>('[role=dialog] select')!
  await act(async () => {
    axis.focus()
    axis.value = 'source'
    axis.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(document.activeElement).toBe(axis)
  expect(axis.isConnected).toBe(true)
  expect(axis.value).toBe('source')
})

it('keeps blind votes local, gates rating on both loads and restores progress after leaving', async () => {
  roster.ready = true
  const params = new URLSearchParams({
    images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
    row: '1', viewer: '1', field: 'source', index: '1', compare: 'split', fieldB: 'mask', indexB: '1', blind: '42',
  })
  const input = { ...page, rows: rows.map(r => ({ ...r, prompt: 'first\nsecond' })) }
  await render(params, 'a.jsonl', input)
  const reveal = [...document.querySelectorAll('button')].find(b => b.textContent === 'Prompt')!
  await act(async () => reveal.click())
  const prompt = [...document.querySelectorAll('[role=dialog] p')].find(p => p.textContent === 'first\nsecond')
  expect(prompt?.classList.contains('whitespace-pre-wrap')).toBe(true)
  const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')!
  const button = (label: string) => [...dialog().querySelectorAll('button')].find(b => b.textContent === label)!
  expect(dialog().textContent).not.toContain('source')
  expect(dialog().querySelector('[data-slot=dialog-close]')).toBeNull()
  expect(button('Copy test link').parentElement).toBe(button('Exit').parentElement)
  expect(button('↓ Tie').disabled).toBe(true)
  const failed = dialog().querySelector('img')!
  act(() => failed.dispatchEvent(new Event('error')))
  act(() => button('Retry').click())
  expect(dialog().querySelector('img')).not.toBe(failed)
  expect(dialog().textContent).toContain('0 / 2')
  expect(button('↓ Tie').disabled).toBe(true)
  await act(async () => dialog().querySelectorAll('img').forEach(img => img.dispatchEvent(new Event('load'))))
  expect(button('↓ Tie').disabled).toBe(false)
  await act(async () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' })) })
  expect(dialog().textContent).toContain('1 / 2')
  expect(container.querySelector('output')!.textContent).toBe('?' + params)
  act(() => root.unmount())
  root = createRoot(container)
  await render(params)
  expect(dialog().textContent).toContain('1 / 2')
  await act(async () => button('Exit').click())
  expect(dialog().textContent).toContain('Blind test')
  await act(async () => button('Blind test').click())
  expect(dialog().textContent).toContain('0 / 2')
  await act(async () => button('Skip').click())
  await act(async () => button('Skip').click())
  expect(dialog().textContent).toContain('Results')
  expect(dialog().textContent).toContain('source [1]')
  for (const label of ['source [1]', 'mask [1]', 'Ties', 'Skipped']) {
    const bar = dialog().querySelector('progress[aria-label="' + label + '"]')
    expect(bar?.parentElement?.textContent).toContain(label)
  }
  await act(async () => button('Undo').click())
  expect(dialog().textContent).toContain('1 / 2')
})

it.each(['blind', 'grid'])('reads only the current Parquet page in shared %s mode', async mode => {
  roster.ready = true
  const readRows = vi.fn(async (start: number, end: number, fields?: string[]) => ({
    rows: rows.slice(start, end).map(row => ({ ...row, prompt: fields?.includes('prompt') ? 'example' : undefined })),
    totalRows: 50, hasMore: true,
  }))
  const parquet: RowsSource = {
    kind: 'parquet', columns: ['source', 'mask', 'prompt', 'embedding'].map(name => ({ name, type: 'STRING' })),
    totalRows: 50, readRows,
  }
  const params = new URLSearchParams({
    fields: '["source"]', images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
    ...(mode === 'grid' ? { matrix: '[]' } : {
      row: '1', viewer: '1', field: 'source', index: '1', compare: 'split', fieldB: 'mask', indexB: '1', blind: '42',
    }),
  })
  await act(async () => root.render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/r/local/a.parquet?' + params]}>
      <RowsView storage="local" source={parquet} fileKey="a.parquet" />
    </MemoryRouter>
  </QueryClientProvider>))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  expect(readRows).toHaveBeenCalledOnce()
  if (mode === 'blind') {
    expect(readRows).toHaveBeenCalledWith(0, expect.any(Number), ['source', 'mask', 'prompt'])
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('Prompt')
  } else {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent === 'Export PNG')!
    let done!: () => void
    const encode = vi.spyOn(grid, 'gridPng').mockReturnValue(new Promise<void>(resolve => { done = resolve }))
    try {
      act(() => button.click())
      expect(button.disabled).toBe(true)
      button.click()
      expect(encode).toHaveBeenCalledOnce()
      await act(async () => done())
      expect(button.disabled).toBe(false)
    } finally { encode.mockRestore() }
  }
})

it('opens the matrix from cards and preserves the shared image setup across axis changes', async () => {
  roster.ready = true
  const images = JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] })
  await render(new URLSearchParams({ images }))
  const button = [...container.querySelectorAll('button')].find(b => b.textContent === 'Experiment grid')!
  await act(async () => button.click())
  const axes = () => document.querySelectorAll<HTMLSelectElement>('[role=dialog] select')
  expect(axes()).toHaveLength(3)
  await act(async () => {
    const column = axes()[1]
    column.value = 'source'
    column.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(axes()).toHaveLength(4)
  const params = new URLSearchParams(container.querySelector('output')!.textContent!)
  expect(params.get('images')).toBe(images)
  expect(JSON.parse(params.get('matrix')!)[1]).toBe('source')
  expect([...document.querySelectorAll('button')].filter(b => b.textContent === 'Export PNG')).toHaveLength(1)
})

it('starts a blind test from the narrow viewer menu without losing the comparison', async () => {
  roster.ready = true
  const params = new URLSearchParams({
    images: JSON.stringify({ v: 1, storage: 'local', root: '', fields: ['source', 'mask'] }),
    row: '1', viewer: '1', field: 'source', index: '1', compare: 'split', fieldB: 'mask', indexB: '1',
  })
  await render(params)
  const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Image tools"]')!
  await act(async () => { trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  const item = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(el => el.textContent?.trim() === 'Blind test')!
  await act(async () => item.click())
  const link = new URLSearchParams(container.querySelector('output')!.textContent!)
  expect(Number(link.get('blind'))).toBeGreaterThan(0)
  for (const [key, value] of params) expect(link.get(key)).toBe(value)
})

it('retranslates a broken link and missing storage without changing the shared configuration', async () => {
  roster.ready = true
  const params = new URLSearchParams({
    images: JSON.stringify({ v: 1, storage: 'lost', root: '', fields: ['source'] }),
    rows: 'bad',
  })
  await render(params)
  const url = container.querySelector('output')!.textContent
  expect(container.textContent).toContain('Choose an available storage.')
  try {
    act(() => setLanguage('zh-CN'))
    expect(container.textContent).toContain('请选择可用的存储。')
    expect(container.textContent).toContain('链接中的配置为空或已损坏。')
    expect(container.textContent).not.toContain('Choose an available storage.')
    expect(container.querySelector('output')!.textContent).toBe(url)
  } finally {
    act(() => setLanguage('auto'))
  }
})
