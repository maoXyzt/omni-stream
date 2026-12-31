// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { imageLocations } from '@/lib/image-setup'
import { type Comparison, type CompareMode } from '@/lib/dataset-viewer'
import { DatasetViewer } from './DatasetViewer'

const first = { field: 'input', index: 1 }
const second = { field: 'mask', index: 2 }
const setup = { fields: ['input', 'mask', 'extra'], storage: 'data', root: '/images',
  overrides: [{ field: 'mask', storage: 'labels', root: '/masks' }] }
const storages = ['data', 'labels'].map(name => ({ name, type: 'local' as const, valid: true, writeable: false }))
const { baseFor } = imageLocations(setup, storages, 'train.jsonl', 'data')
const images = { fields: setup.fields, baseFor, onRepair: vi.fn() }
const go = vi.fn()
let root: Root
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  root = createRoot(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  vi.unstubAllGlobals()
  go.mockClear()
})

async function render(mode: CompareMode, mask: string | null = 'b.png') {
  const comparison: Comparison = { mode, second, divider: 45, showB: false }
  await act(async () => root.render(<DatasetViewer number={20} total={30} hasNext fields={null} error={null}
    retry={vi.fn()} close={vi.fn()} go={go} preferred={first} comparison={comparison} images={images}
    row={{ input: 'a.png', mask: ['wrong.png', mask], extra: 'extra.jpg' }} />))
  return comparison
}

function key(key: string, type = 'keydown') {
  act(() => { window.dispatchEvent(new KeyboardEvent(type, { key, cancelable: true })) })
}

it('uses independent storage roots and keeps both fields and mode on the next page', async () => {
  const comparison = await render('split')
  const srcs = [...document.querySelectorAll('img')].map(img => img.getAttribute('src'))
  expect(srcs).toEqual(['/api/proxy/images/a.png?storage=data', '/api/proxy/masks/b.png?storage=labels'])
  key('ArrowRight')
  expect(go).toHaveBeenCalledWith(21, first, comparison)
  key('ArrowDown')
  expect(go).toHaveBeenCalledTimes(1)
})

it('applies the same zoom to both layers and handles keyboard divider adjustment', async () => {
  const comparison = await render('slider')
  key('+')
  const imgs = document.querySelectorAll('img')
  expect(imgs[0].style.transform).toContain('scale(1.25)')
  expect(imgs[1].style.transform).toBe(imgs[0].style.transform)
  const slider = document.querySelector('[role=slider]')!
  act(() => { slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })) })
  expect(go).toHaveBeenCalledExactlyOnceWith(20, first, { ...comparison, divider: 44 })
})

it('temporarily shows the other image on Space and restores it on release or blur', async () => {
  await render('toggle')
  const b = document.querySelector('[data-panel=B]')!
  expect(b.getAttribute('aria-hidden')).toBe('true')
  key(' ')
  expect(b.getAttribute('aria-hidden')).toBe('false')
  key(' ', 'keyup')
  expect(b.getAttribute('aria-hidden')).toBe('true')
  key(' ')
  act(() => { window.dispatchEvent(new Event('blur')) })
  expect(b.getAttribute('aria-hidden')).toBe('true')
  expect(go).not.toHaveBeenCalled()
})

it('does not substitute another array element when the selected image is missing', async () => {
  const comparison = await render('slider', null)
  expect(document.body.textContent).toContain('Image missing')
  expect(document.querySelectorAll('img')).toHaveLength(1)
  key('ArrowRight')
  expect(go).toHaveBeenCalledWith(21, first, comparison)
  await render('slider')
  expect(document.querySelector('[role=slider]')).not.toBeNull()
})

it('does not load an external URL until approved or transfer approval to new URLs', async () => {
  await render('toggle', 'https://example.invalid/image.jpg')
  expect(document.querySelectorAll('img')).toHaveLength(1)
  const load = [...document.querySelectorAll('button')].find(b => b.textContent === 'Load external image B')!
  act(() => load.click())
  expect(document.querySelectorAll('img')).toHaveLength(2)
  await render('toggle', 'https://example.invalid/new.jpg')
  expect(document.querySelectorAll('img')).toHaveLength(1)
})

it('swaps exact positions and exits to a single image without comparison state', async () => {
  const comparison = await render('split')
  const swap = document.querySelector<HTMLButtonElement>('[aria-label="Swap images"]')!
  act(() => swap.click())
  expect(go).toHaveBeenCalledWith(20, second, { ...comparison, second: first })
  const exit = document.querySelector<HTMLButtonElement>('[title="Exit comparison"]')!
  act(() => exit.click())
  expect(go).toHaveBeenLastCalledWith(20, first, undefined)
})

it('exposes a retry for a failed hidden layer and restores toggle mode', async () => {
  await render('toggle')
  const b = document.querySelector('[data-panel=B]')!
  act(() => { b.querySelector('img')!.dispatchEvent(new Event('error')) })
  expect(b.getAttribute('aria-hidden')).toBe('false')
  const retry = b.querySelector('button')!
  expect(retry.textContent).toBe('Retry image B')
  act(() => retry.click())
  expect(b.querySelector('img')).not.toBeNull()
  expect(b.getAttribute('aria-hidden')).toBe('true')
})
