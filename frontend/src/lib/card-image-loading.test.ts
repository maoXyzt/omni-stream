import { expect, it } from 'vitest'
import { cardImageSource, defaultWidths, ImageQueue, recordDimensions } from './card-image-loading'

const image = { ok: true, key: 'train/a b.jpg', rendered: 'train/a b.jpg', url: '/original' } as const

it('selects a cache tier for display pixels and preserves the target storage', () => {
  expect(cardImageSource(image, 'media', defaultWidths, 160, 1).src)
    .toBe('/api/thumb/train/a%20b.jpg?storage=media&w=160')
  expect(cardImageSource(image, 'media', defaultWidths, 160, 2).width).toBe(320)
  expect(cardImageSource(image, 'media', [240, 480], 241, 1).width).toBe(480)
  expect(cardImageSource(image, 'media', [240, 480], 800, 2).width).toBe(480)
  expect(cardImageSource(image, 'media', [640, 1280], 800, 2).width).toBe(640)
})

it('skips the thumbnail endpoint for disabled, unsupported and external sources', () => {
  expect(cardImageSource(image, undefined, [], 100, 1).src).toBe(image.url)
  expect(cardImageSource({ ...image, key: 'a.svg' }, undefined, defaultWidths, 100, 1).thumbnail).toBe(false)
  const url = 'https://example.org/a.jpg'
  expect(cardImageSource({ ok: true, url, rendered: url }, undefined, defaultWidths, 100, 1).src).toBe(url)
})

it('requires two valid dimensions', () => {
  expect(recordDimensions({ width: 1200, height: 800 })).toBe('1200 × 800')
  for (const height of [undefined, '800', 0, -1, 1.5, Infinity]) {
    expect(recordDimensions({ width: 1200, height })).toBeUndefined()
  }
})

it('bounds concurrency and rechecks visibility before admitting pending images', async () => {
  const queue = new ImageQueue()
  const started: number[] = []
  let visible = -1
  const release = Array.from({ length: 9 }, (_, i) => queue.add(() => started.push(i), () => i === visible))
  await Promise.resolve()
  expect(started).toEqual([0, 1, 2, 3, 4, 5])
  visible = 8
  release[6]()
  release[0]()
  release[0]()
  await Promise.resolve()
  expect(started.slice(6)).toEqual([8])
  release[1]()
  await Promise.resolve()
  expect(started.slice(6)).toEqual([8, 7])
})

it('does not start stale requests when a page unmounts', async () => {
  const queue = new ImageQueue(1)
  const started: number[] = []
  const release = [0, 1, 2].map(i => queue.add(() => started.push(i), () => true))
  await Promise.resolve()
  release.forEach(cancel => cancel())
  await Promise.resolve()
  expect(started).toEqual([0])
})

it('pauses scheduled and newly queued cards without restarting active images', async () => {
  const queue = new ImageQueue(1)
  const starts: string[] = []
  const add = (name: string) => queue.add(() => starts.push(name), () => true)
  const finish = add('active')
  await Promise.resolve()
  const remove = add('old page')
  finish()
  queue.setPaused(true)
  remove()
  add('new page')
  await Promise.resolve()
  expect(starts).toEqual(['active'])
  queue.setPaused(false)
  await Promise.resolve()
  expect(starts).toEqual(['active', 'new page'])
})
