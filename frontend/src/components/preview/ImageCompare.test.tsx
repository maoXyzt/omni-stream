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

it('leaves Space activation to focused buttons but supports holding Space on the surface', async () => {
  await render('toggle')
  const b = document.querySelector('[data-panel=B]')!
  const button = document.querySelector<HTMLButtonElement>('[aria-label="Show B"]')!
  const surface = document.querySelector<HTMLElement>('[aria-label="Comparison surface"]')!
  function press(target: HTMLElement) {
    const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    act(() => { target.focus(); target.dispatchEvent(event) })
    return event.defaultPrevented
  }
  expect(press(button)).toBe(false)
  expect(b.getAttribute('aria-hidden')).toBe('true')
  expect(press(surface)).toBe(true)
  expect(b.getAttribute('aria-hidden')).toBe('false')
  key(' ', 'keyup')
})

it.each(['missing', 'failed', 'external'])('allows panning A when B is %s', async condition => {
  await render('split', condition === 'missing' ? null : condition === 'failed' ? 'bad.png' : 'https://example.invalid/b.png')
  const a = document.querySelector<HTMLElement>('[data-panel=A]')!
  const b = document.querySelector<HTMLElement>('[data-panel=B]')!
  const img = a.querySelector('img')!
  act(() => {
    img.dispatchEvent(new Event('load'))
    if (condition === 'failed') b.querySelector('img')!.dispatchEvent(new Event('error'))
  })
  expect(a.classList.contains('touch-none')).toBe(true)
  expect(b.classList.contains('touch-none')).toBe(false)
  key('+')
  a.setPointerCapture = vi.fn()
  a.getBoundingClientRect = () => new DOMRect(0, 0, 200, 200)
  function pointer(type: string, clientX: number) {
    act(() => {
      a.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, isPrimary: true, clientX }))
    })
  }
  pointer('pointerdown', 10)
  pointer('pointermove', 30)
  expect(img.style.transform).toContain('translate(10%, 0%)')
})

it('tints only B in mask mode and restores both recovery panels on error', async () => {
  await render('mask')
  expect(document.querySelector('[role=slider]')).toBeNull()
  const panel = document.querySelector<HTMLElement>('[data-panel=B]')!
  const img = panel.querySelector('img')!
  act(() => { img.dispatchEvent(new Event('load')) })
  expect(panel.style.opacity).toBe('0.5')
  expect(img.style.opacity).toBe('0')
  expect(panel.querySelector<HTMLElement>('[aria-hidden=true]')?.style.maskImage).toContain('/api/proxy/masks/b.png')
  act(() => { img.dispatchEvent(new Event('error')) })
  expect(panel.style.opacity).toBe('')
  expect(panel.textContent).toContain('Retry image B')
})

it('does not fetch external masks through CSS', async () => {
  await render('mask', 'https://example.invalid/mask.png')
  expect(document.querySelector('[data-panel=B] img')).toBeNull()
  expect(document.body.textContent).toContain('Choose a storage image')
  expect(document.querySelector('[style*="mask-image"]')).toBeNull()
})

it('toggles immersive controls and shortcut help without changing the comparison link', async () => {
  await render('overlay')
  key('?')
  expect(document.body.textContent).toContain('Actual size')
  key('?')
  key('v')
  expect(document.querySelector('header')!.hidden).toBe(true)
  key('v')
  expect(document.querySelector('header')!.hidden).toBe(false)
  expect(go).not.toHaveBeenCalled()
})

it('keeps zoom through the loading gap only when locked', async () => {
  const comparison = await render('split')
  const lock = document.querySelector<HTMLButtonElement>('[aria-label="Lock viewport"]')!
  act(() => lock.click())
  key('+')
  const navigate = async (number: number) => {
    await act(async () => root.render(<DatasetViewer number={number} total={30} hasNext fields={null} error={null}
      retry={vi.fn()} close={vi.fn()} go={go} preferred={first} comparison={comparison} images={images}
      row={{ input: number + '.png', mask: [null, 'mask.png'] }} />))
    await act(async () => { vi.advanceTimersByTime(101) })
    return document.querySelector('img')!.style.transform
  }
  vi.useFakeTimers()
  try {
    expect(await navigate(21)).toContain('scale(1.25)')
    act(() => lock.click())
    expect(await navigate(22)).toContain('scale(1)')
  } finally {
    vi.useRealTimers()
  }
})

it('keeps comparison zoom updates local to the stage', async () => {
  const resolve = vi.spyOn(images, 'baseFor')
  try {
    await render('split')
    resolve.mockClear()
    key('+')
    key('+')
    expect(document.querySelector('img')!.style.transform).toContain('scale(1.5625)')
    expect(resolve).not.toHaveBeenCalled()
  } finally {
    resolve.mockRestore()
  }
})

it('samples only the visible Toggle panel while both originals are mounted', async () => {
  const { PixelInspector } = await import('./ViewerTools')
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), getImageData: () => ({ data: [1, 2, 3] }) }
  const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const surface = document.createElement('div')
  surface.innerHTML = '<div data-panel="A"><img data-original="A" src="/api/proxy/a"></div><div data-panel="B" aria-hidden="true"><img data-original="B" src="/api/proxy/b"></div>'
  for (const el of surface.querySelectorAll('*')) {
    el.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
    Object.defineProperties(el, { naturalWidth: { value: 100 }, naturalHeight: { value: 100 } })
  }
  try {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1 })
    act(() => root.render(<PixelInspector surface={{ current: surface }} />))
    act(() => { surface.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 5 })) })
    expect(context.drawImage).toHaveBeenCalledTimes(1)
    expect(context.drawImage.mock.calls[0][0]).toBe(surface.querySelector('img'))
    const image = surface.querySelector('img')!
    const sample = () => act(() => { surface.dispatchEvent(new PointerEvent('pointermove', { clientX: 5, clientY: 5 })) })
    image.src = '/api/lance/a?image_field=1'
    sample()
    expect(context.drawImage).toHaveBeenCalledTimes(2)
    image.src = 'blob:test'
    sample()
    expect(context.drawImage).toHaveBeenCalledTimes(2)
    image.dataset.lance = 'true'
    sample()
    expect(context.drawImage).toHaveBeenCalledTimes(3)
    image.src = 'https://example.org/image'
    sample()
    expect(context.drawImage).toHaveBeenCalledTimes(3)
  } finally {
    canvas.mockRestore()
  }
})

it('follows sample order instead of adjacent records while preserving the comparison', async () => {
  const comparison: Comparison = { mode: 'mask', second, divider: 50, showB: false, opacity: 30 }
  await act(async () => root.render(<DatasetViewer number={20} total={20} hasNext={false} fields={null} error={null}
    sample={{ sequence: [20, 3, 14], cursor: 0 }}
    retry={vi.fn()} close={vi.fn()} go={go} preferred={first} comparison={comparison} images={images}
    row={{ input: 'a.png', mask: [null, 'b.png'] }} />))
  key('ArrowLeft')
  expect(go).not.toHaveBeenCalled()
  key('ArrowRight')
  expect(go).toHaveBeenCalledExactlyOnceWith(3, first, comparison)
})

it('flags different image dimensions and double-clicks between fit and actual pixels', async () => {
  await render('overlay')
  document.querySelectorAll('img').forEach((img, i) => {
    Object.defineProperties(img, { naturalWidth: { value: i ? 200 : 400 }, naturalHeight: { value: 100 } })
    act(() => { img.dispatchEvent(new Event('load')) })
  })
  expect(document.body.textContent).toContain('A 400×100 · B 200×100')
  const panel = document.querySelector('[data-panel=A]')!
  const toggle = () => act(() => { panel.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
  toggle()
  expect(document.querySelector('[aria-label="Original resolution"]')?.getAttribute('aria-pressed')).toBe('true')
  toggle()
  expect(document.querySelector('[aria-label="Fit both images"]')?.getAttribute('aria-pressed')).toBe('true')
})

it('enables heatmaps only for storage images and sends the settings to the viewer', async () => {
  const comparison = await render('difference')
  const toggle = () => [...document.querySelectorAll('button')].find(b => b.textContent === 'Heatmap')
  expect(toggle()).toBeTruthy()
  act(() => toggle()!.click())
  expect(go).toHaveBeenCalledWith(20, first, { ...comparison, analysis: { threshold: 16, inverse: false, outline: false } })
  await render('difference', 'https://example.invalid/image.png')
  expect(toggle()).toBeUndefined()
})

it.each([1, 2])('measures a third mask and rejects mismatched dimensions (width %i)', async width => {
  const comparison: Comparison = {
    mode: 'difference', second, divider: 50, showB: false,
    analysis: { threshold: 16, outline: false, inverse: false, region: { field: 'extra', index: 1 } },
  }
  const context = {
    drawImage: vi.fn(), clearRect: vi.fn(), putImageData: vi.fn(),
    getImageData: vi.fn().mockReturnValueOnce({ data: new Uint8ClampedArray([0, 0, 0, 255]) })
      .mockReturnValue({ data: new Uint8ClampedArray([255, 255, 255, 255]) }),
  }
  const spy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  function load(img: HTMLImageElement, w = 1) {
    Object.defineProperties(img, { naturalWidth: { value: w }, naturalHeight: { value: 1 } })
    img.dispatchEvent(new Event('load'))
  }
  try {
    await act(async () => root.render(<DatasetViewer number={20} total={30} hasNext fields={null} error={null}
      retry={vi.fn()} close={vi.fn()} go={go} preferred={first} comparison={comparison} images={images}
      row={{ input: 'a.png', mask: [null, 'b.png'], extra: 'extra.jpg' }} />))
    act(() => document.querySelectorAll<HTMLImageElement>('img[data-original]').forEach(img => load(img)))
    const region = document.querySelector<HTMLImageElement>('img[hidden]')!
    expect(region.src).toContain('/images/extra.jpg')
    act(() => region.dispatchEvent(new Event('error')))
    const retry = document.querySelector<HTMLButtonElement>('[role=status] button')!
    act(() => retry.click())
    const replacement = document.querySelector<HTMLImageElement>('img[hidden]')!
    expect(replacement).not.toBe(region)
    expect(replacement.src).toBe(region.src)
    act(() => load(replacement, width))
    await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
    if (width === 1) {
      expect(document.body.textContent).toContain('Inside 100.0% · Outside —')
      expect(context.putImageData).toHaveBeenCalledOnce()
      await act(async () => root.render(<DatasetViewer number={20} total={30} hasNext fields={null} error={null}
        retry={vi.fn()} close={vi.fn()} go={go} preferred={first} comparison={{ ...comparison, opacity: 75 }} images={images}
        row={{ input: 'a.png', mask: [null, 'b.png'], extra: 'extra.jpg' }} />))
      await act(async () => { await new Promise(resolve => requestAnimationFrame(resolve)) })
      expect(context.putImageData).toHaveBeenCalledTimes(2)
      expect(context.getImageData).toHaveBeenCalledTimes(3)
      expect(document.body.textContent).toContain('Inside 100.0%')
    } else {
      expect(document.body.textContent).toContain('requires identical image dimensions')
      expect(context.drawImage).not.toHaveBeenCalled()
    }
  } finally {
    spy.mockRestore()
  }
})
