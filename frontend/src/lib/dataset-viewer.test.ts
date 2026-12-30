import { expect, it } from 'vitest'
import { collectImages, imageOffset, pageParams, readPosition, rowParams, shareUrl } from './dataset-viewer'

const original = new URLSearchParams('page=5&rows=old%2Brules&images=mapping&layout=grid&size=s&fields=%5B%22a%22%5D')
const image = { field: '目标.a+b', index: 3 }

it('round trips an exact image and preserves independent controls without leaking cell values', () => {
  const item = { ...image, path: 'secret.png' }
  const url = new URL(shareUrl('https://example.invalid/r/data/a.jsonl?' + original, 21, item))
  expect(url.href).not.toContain('secret')
  expect(readPosition(url.searchParams)).toEqual({ row: 21, pageIndex: 1, viewer: true, ...image })
  expect(pageParams(url.searchParams, 4)).toEqual(original)
  expect(original.has('viewer')).toBe(false)
})

it('clears image selection on a row link and row selection on manual pagination', () => {
  const active = rowParams(original, 21, image)
  const closed = rowParams(active, 20)
  expect(readPosition(closed)).toEqual({ row: 20, pageIndex: 0, viewer: false, field: '', index: 1 })
  expect(closed.has('page')).toBe(false)
  expect(readPosition(pageParams(closed, 2))).toMatchObject({ row: null, pageIndex: 2 })
})

it('gives absolute rows priority over stale pages', () => {
  expect(readPosition(new URLSearchParams('page=1&row=107')).pageIndex).toBe(5)
})

it.each(['-1', '0', '1.5', '2x', '9007199254740992'])('ignores invalid row %s', (row) => {
  expect(readPosition(new URLSearchParams({ row, viewer: '1' }))).toMatchObject({ row: null, viewer: false })
})

it('retains original array positions, duplicate paths and literal field order', () => {
  const row = { 'source.img': 's', target: [null, { path: 'a' }, 'a', false, { url: 'b' }] }
  const fields = ['target', 'source.img', 'constructor']
  const { items, count } = collectImages(row, fields)
  expect(count).toBe(4)
  expect(items.map(({ field, index }) => [field, index])).toEqual([
    ['target', 2], ['target', 3], ['target', 5], ['source.img', 1],
  ])
  expect(collectImages(row, fields, 2)).toEqual({ items: items.slice(0, 2), count: 4 })
})

it('prefers the same field and index across rows, then the same field, then the first image', () => {
  const { items } = collectImages({ a: 'a', b: ['b1', 'b2'] }, ['a', 'b'])
  expect(imageOffset(items, { field: 'b', index: 2 })).toBe(2)
  expect(imageOffset(items, { field: 'b', index: 3 })).toBe(1)
  expect(imageOffset(items, { field: 'missing', index: 2 })).toBe(0)
})
