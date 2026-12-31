// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useSearchParams } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { serializeViews, viewsKey, folderKey, snapshotOf } from '@/lib/view-presets'
import { ViewPresets } from './ViewPresets'

let root: Root
let container: HTMLElement
const snapshot = snapshotOf(new URLSearchParams('layout=compact&size=s&fields=["caption"]'))!

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.setItem(viewsKey, serializeViews([{ name: 'Caption', snapshot, folders: [folderKey('data', 'a/train.csv')] }]))
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  localStorage.clear()
  vi.unstubAllGlobals()
})

function Page({ columns, ready, roster }: { columns: string[]; ready: boolean; roster: boolean }) {
  const [params, setParams] = useSearchParams()
  return <>
    <ViewPresets storage="data" file="a/test.jsonl" columns={columns} pageReady={ready} storages={roster ? [] : undefined} />
    <button id="clear" onClick={() => setParams({})}>Clear</button>
    <output>{params.toString()}</output>
  </>
}

async function render(search = '', columns = ['caption'], ready = true, roster = true) {
  await act(async () => root.render(
    <StrictMode>
      <MemoryRouter initialEntries={['/r/data/a/test.jsonl' + search]}>
        <Page columns={columns} ready={ready} roster={roster} />
      </MemoryRouter>
    </StrictMode>,
  ))
  return new URLSearchParams(container.querySelector('output')!.textContent!)
}

it('applies once on a bare route and keeps a cleared view explicit', async () => {
  expect(snapshotOf(await render())).toEqual(snapshot)
  await act(async () => container.querySelector<HTMLButtonElement>('#clear')!.click())
  expect(container.querySelector('output')!.textContent).toBe('layout=list')
})

it('waits for page data and skips a folder default with missing fields', async () => {
  expect((await render('', [], false)).size).toBe(0)
  expect((await render('', ['other'])).toString()).toBe('layout=list')
})

it.each(['layout=list', 'fields=[]', 'images=broken', 'rows=bad', 'page=2', 'row=7&viewer=1'])(
  'respects an existing URL even with a matching folder default (%s)', async search => {
    expect(await render('?' + search)).toEqual(new URLSearchParams(search))
  },
)

it('updates suggestions from other tabs without overriding the explicit view', async () => {
  await render('?layout=grid')
  expect(container.querySelector('[aria-label="1 recommended"]')).not.toBeNull()
  await act(async () => {
    localStorage.removeItem(viewsKey)
    window.dispatchEvent(new StorageEvent('storage', { key: viewsKey }))
  })
  expect(container.querySelector('[aria-label="1 recommended"]')).toBeNull()
  expect(container.querySelector('output')!.textContent).toBe('layout=grid')
})

it('preserves explicit settings in browsers without URLSearchParams.size', async () => {
  const getter = vi.spyOn(URLSearchParams.prototype, 'size', 'get').mockReturnValue(undefined as unknown as number)
  try {
    expect((await render('?layout=grid&row=21')).toString()).toBe('layout=grid&row=21')
  } finally {
    getter.mockRestore()
  }
})

it('applies the folder view after an initially unavailable roster becomes ready', async () => {
  expect((await render('', ['caption'], true, false)).toString()).toBe('')
  expect(snapshotOf(await render())).toEqual(snapshot)
})
