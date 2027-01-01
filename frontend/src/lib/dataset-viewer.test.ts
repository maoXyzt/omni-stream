import { expect, it } from 'vitest'
import { sampleReturn, cardPair, collectImages, imageOffset, pageParams, readComparison, readPosition, rowParams, shareUrl } from './dataset-viewer'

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

const comparison = { mode: 'slider' as const, second: { field: 'mask & label', index: 2 }, divider: 37, showB: true }
const fields = [image.field, comparison.second.field]

it.each(['split', 'slider', 'toggle'] as const)('shares %s by field and original array index across pages', mode => {
  const second = { ...comparison.second, path: 'private.jpg' }
  const link = shareUrl('https://example.invalid/r/data/a.jsonl?' + original, 21, image, { ...comparison, mode, second })
  expect(link).not.toContain('private.jpg')
  const next = new URL(link).searchParams
  expect(next.get('page')).toBe('2')
  expect(readComparison(next, fields)).toEqual({ ...comparison, mode })
  expect(readPosition(next)).toMatchObject({ row: 21, ...image })
  expect(pageParams(next, 4)).toEqual(original)
  expect(rowParams(next, 21, image)).toEqual(rowParams(original, 21, image))
})

it('allows distinct entries of the same array and ignores duplicate and invalid selections', () => {
  const sameField = { ...comparison, second: { ...image, index: 1 } }
  const params = rowParams(original, 1, image, sameField)
  expect(readComparison(params, fields)).toEqual(sameField)
  for (const [key, value] of [['fieldB', 'unknown'], ['indexB', '3'], ['indexB', '0'], ['compare', 'unknown'], ['viewer', '0']]) {
    const invalid = new URLSearchParams(params)
    invalid.set(key, value)
    expect(readComparison(invalid, fields)).toBeUndefined()
  }
  params.set('divider', '101')
  expect(readComparison(params, fields)?.divider).toBe(50)
})

it.each(['mask', 'overlay'] as const)('restores %s settings and removes them on exit', mode => {
  const options = { ...comparison, mode, opacity: 0, color: '#aa01ff' }
  const url = new URL(shareUrl('https://example.org/?' + original, 42, image, options))
  expect(readComparison(url.searchParams, fields)).toEqual(options)
  expect(rowParams(url.searchParams, 42, image)).toEqual(rowParams(original, 42, image))
  url.searchParams.set('opacity', '101')
  url.searchParams.set('maskColor', 'url(https://example.org)')
  expect(readComparison(url.searchParams, fields)).toEqual({ ...comparison, mode })
})

it('preserves focus within a viewer and drops it on exit or pagination', () => {
  const start = new URLSearchParams('viewer=1&focus=1&row=1')
  const link = rowParams(start, 22, image)
  expect(link.get('focus')).toBe('1')
  expect(rowParams(link, 22).has('focus')).toBe(false)
  expect(pageParams(link, 2).has('focus')).toBe(false)
})

it('prefers a distinct comparison field, preserving holes in image arrays', () => {
  const row = { a: [null, 'a.jpg', 'b.jpg'], b: [null, 'mask.png'] }
  const pair = cardPair(row, ['a', 'b'])
  expect(pair.first).toMatchObject({ field: 'a', index: 2 })
  expect(pair.second).toMatchObject({ field: 'b', index: 2 })
  expect(cardPair(row, ['a']).second?.index).toBe(3)
})

it('retains the sample origin across temporary navigation, sharing and reload', () => {
  const start = new URLSearchParams('sample=stride.1.24.3.10&row=11')
  const sequence = [1, 11, 21]
  expect(rowParams(start, 21, image).has('sampleReturn')).toBe(false)
  const temporary = rowParams(start, 12, image)
  const url = new URL(shareUrl('https://example.org/?' + temporary, 21, image))
  expect(sampleReturn(url.searchParams, sequence)).toBe(11)
  expect(sampleReturn(url.searchParams, [1, 21])).toBeNull()
  expect(rowParams(url.searchParams, 11)).toEqual(start)
  expect(pageParams(temporary, 0).has('sampleReturn')).toBe(false)
})
