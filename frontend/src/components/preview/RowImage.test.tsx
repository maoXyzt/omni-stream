// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CardImageContext, useCardImages } from '@/hooks/use-card-images'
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
