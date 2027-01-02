// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { apiClient, setStoredToken } from '@/api/client'
import { CardImageContext, useCardImages } from '@/hooks/use-card-images'
import { imageLocations } from '@/lib/image-setup'
import { CardImages } from './CardImages'
import { RowImage } from './RowImage'
import { ImageRetryBanner } from './RowsView'

vi.mock('@/hooks/use-storage', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-storage')>(),
  useServerInfo: () => ({ isPending: false }),
}))

let root: Root
let container: HTMLElement
const observers = new Map<Element, (visible: boolean) => void>()

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('IntersectionObserver', class {
    callback: IntersectionObserverCallback
    constructor(callback: IntersectionObserverCallback) { this.callback = callback }
    observe(target: Element) {
      observers.set(target, isIntersecting => this.callback(
        [{ target, isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver,
      ))
    }
    disconnect() {}
  })
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  observers.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function Cards({ count, ext }: { count: number; ext: string }) {
  const loading = useCardImages()
  return (
    <CardImageContext.Provider value={loading.context}>
      <ImageRetryBanner count={loading.count} retryAll={loading.retryAll} />
      {Array.from({ length: count }, (_, i) => {
        const key = 'train/' + i + '.' + ext
        return <RowImage key={key} framed storage="media" onOpen={vi.fn()}
          image={{ ok: true, key, rendered: key, url: '/original/' + key }} />
      })}
    </CardImageContext.Provider>
  )
}

it('waits for viewport admission before requesting a cross-storage thumbnail', async () => {
  await act(async () => root.render(<Cards count={1} ext="jpg" />))
  const img = container.querySelector('img')!
  await act(async () => observers.get(img)!(false))
  expect(img.hasAttribute('src')).toBe(false)
  await act(async () => observers.get(img)!(true))
  expect(img.getAttribute('src')).toBe('/api/thumb/train/0.jpg?storage=media&w=320')
})

it('aborts stalled authenticated embedded requests before handing back the slot', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  const get = vi.spyOn(apiClient, 'get').mockImplementation(() => new Promise(() => {}))
  setStoredToken('test')
  function Tile() {
    const loading = useCardImages()
    return <CardImageContext.Provider value={loading.context}>
      <RowImage framed onOpen={vi.fn()} image={{ ok: true, key: 'a.lance', rendered: 'a',
        url: '/api/lance/a.lance', embeddedThumbnail: '/api/lance/a.lance?thumbnail=true' }} />
    </CardImageContext.Provider>
  }
  try {
    await act(async () => root.render(<Tile />))
    await act(async () => observers.forEach(show => show(true)))
    const signal = get.mock.calls[0][1]?.signal
    expect(signal?.aborted).toBe(false)
    await act(async () => { vi.advanceTimersByTime(60_000) })
    expect(signal?.aborted).toBe(true)
  } finally {
    get.mockRestore()
    setStoredToken(null)
  }
})

it('aborts stalled originals, admits the next card and retries only failures', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await act(async () => root.render(<Cards count={7} ext="svg" />))
  const images = [...container.querySelectorAll('img')]
  await act(async () => observers.forEach(show => show(true)))
  expect(images[6].hasAttribute('src')).toBe(false)
  await act(async () => { vi.advanceTimersByTime(60_000) })
  expect(images[0].hasAttribute('src')).toBe(false)
  expect(images[6].getAttribute('src')).toBe('/original/train/6.svg')
  expect(container.textContent).toContain('6 images failed to load')
  expect(container.textContent).toContain('Request timed out')
  await act(async () => { images[6].dispatchEvent(new Event('load')) })
  await act(async () => container.querySelector('button')!.click())
  expect(container.querySelector('[role=status]')).toBeNull()
  expect(container.querySelectorAll('img')).toHaveLength(7)
  expect(container.contains(images[6])).toBe(true)
})

it('shows a singular retry banner and unregisters a removed failure', async () => {
  await act(async () => root.render(<Cards count={1} ext="jpg" />))
  const img = container.querySelector('img')!
  await act(async () => observers.get(img)!(true))
  await act(async () => { img.dispatchEvent(new Event('error')) })
  expect(container.textContent).toContain('1 image failed to load')
  await act(async () => root.render(<Cards count={0} ext="jpg" />))
  expect(container.querySelector('[role=status]')).toBeNull()
})

it('routes identical keys to the correct storage and isolates unavailable fields', async () => {
  const setup = {
    fields: ['input', 'mask', 'missing'], storage: 'media', root: '/train',
    overrides: [{ field: 'mask', storage: 'labels' }, { field: 'missing', storage: 'offline' }],
  }
  const storages = ['media', 'labels'].map(name => ({ name, type: 'local' as const, valid: true, writeable: false }))
  const { baseFor } = imageLocations(setup, storages, 'file.jsonl', 'data')
  const onRepair = vi.fn()
  await act(async () => root.render(<CardImages settings={{ fields: setup.fields, baseFor, onRepair }}
    row={{ input: 'a.jpg', mask: 'a.jpg', missing: 'a.jpg' }} />))
  await act(async () => observers.forEach(show => show(true)))
  expect([...container.querySelectorAll('img')].map(img => img.getAttribute('src'))).toEqual([
    '/api/thumb/train/a.jpg?storage=media&w=320',
    '/api/thumb/train/a.jpg?storage=labels&w=320',
  ])
  const repair = [...container.querySelectorAll('button')].find(button => button.textContent === 'Configure image root')
  repair!.click()
  expect(onRepair).toHaveBeenCalledWith('missing', 'a.jpg')
})
