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
    <ViewPresets storage="data" file="a/test.jsonl" columns={columns} pageReady={ready} storages={roster ? [{ name: 'data', type: 'local', valid: true, writeable: false }] : undefined} />
    <button id="pin" onClick={() => setParams({ ...Object.fromEntries(params), pins: '["caption"]' })}>Pin</button>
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

it('keeps the Lance snapshot while resolving a folder preset', async () => {
  const params = await render('?version=42')
  expect(params.get('version')).toBe('42')
  expect(snapshotOf(params)).toEqual(snapshot)
})

it('waits for page data and skips a folder default with missing fields', async () => {
  expect((await render('', [], false)).size).toBe(0)
  expect((await render('', ['other'])).toString()).toBe('layout=list')
})

it.each(['version=42&layout=list', 'layout=list', 'fields=[]', 'images=broken', 'rows=bad', 'page=2', 'row=7&viewer=1'])(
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

it('does not auto-apply a view with an unavailable field override', async () => {
  const images = { storage: 'data', root: '/', fields: ['photo', 'mask'],
    overrides: [{ field: 'mask', storage: 'missing' }] }
  localStorage.setItem(viewsKey, serializeViews([{
    name: 'Masks', snapshot: { ...snapshot, images }, folders: [folderKey('data', 'a/train.csv')],
  }]))
  expect((await render('', ['photo', 'mask', 'caption'])).toString()).toBe('layout=list')
  expect(container.querySelector('[aria-label="1 recommended"]')).toBeNull()
})

it.each(['data', 'missing'])('defers storage validation until the roster arrives (%s)', async storage => {
  const images = { storage: 'data', root: '/', fields: ['photo'], overrides: [{ field: 'photo', storage }] }
  localStorage.setItem(viewsKey, serializeViews([{ name: 'Photos', snapshot: { ...snapshot, images }, folders: [] }]))
  const columns = ['caption', 'photo']
  await render('?layout=list', columns, true, false)
  await act(async () => container.querySelector<HTMLButtonElement>('[title="Save or apply a card view"]')!.click())
  const dialog = document.querySelector('[role=dialog]')!
  expect(dialog.textContent).toContain('Photos')
  expect(dialog.textContent).not.toContain('Choose an available storage')
  expect(dialog.textContent).not.toContain('Recommended')
  await render('?layout=list', columns)
  expect(dialog.textContent?.includes('Choose an available storage')).toBe(storage === 'missing')
  expect(dialog.textContent?.includes('Recommended')).toBe(storage === 'data')
})

it('keeps the original view after editing a matching URL and reverts only its configuration', async () => {
  await render('?layout=compact&size=s&fields=["caption"]&row=9')
  expect(container.querySelector('[aria-label="Views: Caption"]')).not.toBeNull()
  await act(async () => container.querySelector<HTMLButtonElement>('#pin')!.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="Views: Caption (modified)"]')!.click())
  const revert = [...document.querySelectorAll('button')].find(b => b.textContent === 'Revert')!
  await act(async () => revert.click())
  const params = new URLSearchParams(container.querySelector('output')!.textContent!)
  expect(snapshotOf(params)).toEqual(snapshot)
  expect(params.get('row')).toBe('9')
})
