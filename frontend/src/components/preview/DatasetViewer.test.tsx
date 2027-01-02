// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CardImageContext } from '@/hooks/use-card-images'
import { ImageQueue } from '@/lib/card-image-loading'
import { imageLocations } from '@/lib/image-setup'
import { DatasetViewer } from './DatasetViewer'

vi.mock('@/hooks/use-storage', () => ({ useFileStat: () => ({}) }))

const setup = { fields: ['mask'], storage: 'labels', root: '/masks' }
const { baseFor } = imageLocations(setup, [{ name: 'labels', type: 'local', valid: true, writeable: false }], 'train.jsonl', 'labels')
const images = { fields: setup.fields, baseFor, onRepair: vi.fn() }
let root: Root
let preloads: HTMLImageElement[]
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  preloads = []
  vi.stubGlobal('Image', class {
    constructor() {
      const img = document.createElement('img')
      preloads.push(img)
      return img
    }
  })
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function render(number: number, next = 'next.png') {
  act(() => root.render(<DatasetViewer number={number} total={30} hasNext fields={null} error={null}
    retry={vi.fn()} close={vi.fn()} go={vi.fn()} preferred={{ field: 'mask', index: 2 }} images={images}
    row={{ mask: [null, number + '.png'] }} nextRow={{ mask: ['wrong.png', next] }} />))
}
const original = () => document.querySelector<HTMLImageElement>('img[src^="/api/proxy/"]')
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

it('keeps embedded filmstrip images when storage thumbnails are disabled', () => {
  const base = baseFor('mask')
  const embedded = { ...images, baseFor: () => ({ ...base, embedded: (row: number) => '/api/lance/train.lance?offset=' + row }) }
  act(() => root.render(<CardImageContext.Provider value={{ queue: new ImageQueue(), sizes: [], register: () => () => {} }}>
    <DatasetViewer number={1} total={1} hasNext={false} fields={null} error={null}
      retry={vi.fn()} close={vi.fn()} go={vi.fn()} preferred={{ field: 'mask', index: 1 }} images={embedded}
      row={{ mask: ['0', '1'] }} />
  </CardImageContext.Provider>))
  expect(document.querySelectorAll('img[src*="thumbnail=true"]')).toHaveLength(2)
})

it('loads a direct link immediately and skips intermediate records during rapid navigation', () => {
  render(2)
  expect(original()?.getAttribute('fetchpriority')).toBe('high')
  act(() => { original()!.dispatchEvent(new Event('load')) })
  render(3)
  tick(80)
  render(4)
  tick(80)
  expect(original()).toBeNull()
  tick(100)
  expect(original()?.src).toContain('/masks/4.png')
  expect(preloads.some(img => img.src)).toBe(false)
})

it('warms only the matching next thumbnail after success and reuses it as a placeholder', () => {
  render(2, '3.png')
  tick(500)
  expect(preloads).toHaveLength(0)
  act(() => { original()!.dispatchEvent(new Event('load')) })
  tick(250)
  expect(preloads).toHaveLength(1)
  const img = preloads[0]
  expect(img.fetchPriority).toBe('low')
  expect(img.getAttribute('src')).toBe('/api/thumb/masks/3.png?storage=labels&w=160')
  act(() => { img.dispatchEvent(new Event('load')) })
  render(3)
  tick(100)
  expect(document.querySelector('img[src^="/api/thumb/masks/3.png"]')).toBeTruthy()
})

it.each(['https://other.example/a.png', 'a.svg', ''])('never speculates on %s', next => {
  render(2, next)
  act(() => { original()!.dispatchEvent(new Event('load')) })
  tick(500)
  expect(preloads).toHaveLength(0)
})

it('does not sample zoomed image pixels behind the details panel', () => {
  render(1)
  const image = original()!
  expect(image.closest('[data-image-viewport]')).toBeTruthy()
  expect(image.closest('[data-image-viewport]')!.textContent).not.toContain('Raw JSON')
})

it('saves locked numeric zoom even before the first original loads', () => {
  render(1)
  act(() => document.querySelector<HTMLButtonElement>('[aria-label="Lock viewport"]')!.click())
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })) })
  render(2)
  tick(120)
  expect(original()?.closest('.cursor-grab')).toBeTruthy()
})

it('keeps a readable, non-interactive row title without a navigation callback', () => {
  render(2)
  const title = document.querySelector('[data-slot="dialog-title"]')!
  expect(title.textContent).toContain('#2 / 30')
  expect(title.querySelector('button')).toBeNull()
})

it('focuses text-only rows with selected fields first and steps through the sample without fetching media', () => {
  const go = vi.fn()
  act(() => root.render(<DatasetViewer focus number={21} total={30} hasNext fields={['note']} error={null}
    sample={{ sequence: [21, 4], cursor: 0 }} retry={vi.fn()} close={vi.fn()} go={go}
    preferred={{ field: '', index: 1 }} images={{ ...images, fields: [] }}
    row={{ caption: 'second', note: 'first' }} />))
  const details = document.querySelector('[aria-label="Record fields"]')!
  expect([...details.querySelectorAll('dt')].map(e => e.textContent)).toEqual(['note', 'caption'])
  expect(document.querySelector('img')).toBeNull()
  expect(preloads).toHaveLength(0)
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' })) })
  expect(go).toHaveBeenCalledWith(4, { field: '', index: 1 }, undefined)
})

it('respects locally prevented viewer shortcuts without blocking the next keypress', () => {
  const go = vi.fn()
  const preferred = { field: 'mask', index: 1 }
  act(() => root.render(<DatasetViewer focus number={2} total={3} hasNext fields={null} error={null}
    retry={vi.fn()} close={vi.fn()} go={go} preferred={preferred} images={images} row={{ mask: '2.png' }} />))
  const target = document.querySelector('[role=dialog]')!
  function press(key: string, prevent = false) {
    if (prevent) target.addEventListener('keydown', event => event.preventDefault(), { once: true })
    act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })) })
  }

  for (const key of ['j', 'k', 'i', '?', 'v']) press(key, true)
  expect(go).not.toHaveBeenCalled()
  expect(target.querySelector('[aria-label="Record fields"]')).not.toBeNull()
  expect(target.querySelector('[aria-label="Hide shortcuts"]')).toBeNull()
  expect(target.querySelector('[aria-label="Exit immersive view"]')).toBeNull()

  press('j')
  press('k')
  expect(go.mock.calls).toEqual([[3, preferred, undefined], [1, preferred, undefined]])
  press('i')
  expect(target.querySelector('[aria-label="Record fields"]')).toBeNull()
  press('?')
  expect(target.querySelector('[aria-label="Hide shortcuts"]')).not.toBeNull()
  press('v')
  expect(target.querySelector('[aria-label="Exit immersive view"]')).not.toBeNull()
})

it('switches a single image between fit and original resolution on double-click', () => {
  render(3)
  act(() => { original()!.dispatchEvent(new Event('load')) })
  const toggle = () => act(() => { original()!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
  toggle()
  expect(document.querySelector('[aria-label="Original resolution"]')?.getAttribute('aria-pressed')).toBe('true')
  toggle()
  expect(document.querySelector('[aria-label="Fit to window"]')?.getAttribute('aria-pressed')).toBe('true')
})
