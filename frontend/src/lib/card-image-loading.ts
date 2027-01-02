import { thumbUrl } from '@/api/storage'
import { extensionOf } from './path'
import { canThumbnail } from './thumbnail'
import type { SrcResolution } from './rows-paths'

export type Resolved = Extract<SrcResolution, { ok: true }>

// Older servers did not advertise widths. An explicit empty list means disabled.
export const defaultWidths = [160, 320, 640]

export function cardImageSource(image: Resolved, storage: string | undefined, sizes: readonly number[],
  cssWidth: number, density: number) {
  if (image.embeddedThumbnail) return { src: image.embeddedThumbnail, thumbnail: true, width: 512 }
  if (!image.key || !sizes.length || !canThumbnail(extensionOf(image.key))) {
    return { src: image.url, thumbnail: false, width: 0 }
  }
  const requested = Math.min(640, Math.ceil(cssWidth * density))
  const width = sizes.find((size) => size >= requested) ?? sizes[sizes.length - 1]
  return { src: thumbUrl(image.key, { storage, width }), thumbnail: true, width }
}

export function recordDimensions(row: Record<string, unknown>) {
  const { width, height } = row
  if (typeof width === 'number' && Number.isSafeInteger(width) && width > 0 &&
      typeof height === 'number' && Number.isSafeInteger(height) && height > 0) {
    return width + ' × ' + height
  }
}

// One queue per rows view. Re-evaluate visibility when a slot opens, since
// scrolling can change priority while requests are pending.
export class ImageQueue {
  private pending = new Map<() => void, () => boolean>()
  private active = new Set<() => void>()

  private paused = false
  private scheduled = false
  private readonly limit: number

  constructor(limit = 6) {
    this.limit = limit
  }

  setPaused(paused: boolean) {
    this.paused = paused
    if (!paused) this.schedule()
  }

  add(start: () => void, visible: () => boolean) {
    this.pending.set(start, visible)
    this.schedule()
    return () => {
      this.pending.delete(start)
      if (this.active.delete(start)) this.schedule()
    }
  }

  // Batch releases during a page change. Unmounting a grid must not start
  // more requests for the page React is removing.
  private schedule() {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.drain()
    })
  }

  private drain() {
    while (!this.paused && this.active.size < this.limit && this.pending.size) {
      const jobs = [...this.pending]
      const [start] = jobs.find(([, visible]) => visible()) ?? jobs[0]
      this.pending.delete(start)
      this.active.add(start)
      start()
    }
  }
}
