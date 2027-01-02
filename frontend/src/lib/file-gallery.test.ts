import { expect, it } from 'vitest'
import { galleryFiles, galleryName, galleryParams, galleryStep, readPair } from './file-gallery'
import { readComparison, rowParams, type Comparison } from './dataset-viewer'

it('accepts image filenames without interpreting paths or URLs from shared parameters', () => {
  expect(galleryName('猫 #%.PNG')).toBe('猫 #%.PNG')
  for (const raw of [
    '../secret.jpg',
    'dir\\a.png',
    'x\0.jpg',
    'https://host/a.png',
    'report.txt',
    null,
  ])
    expect(galleryName(raw)).toBe('')
  const base = { size: 1, last_modified: null, is_dir: false, is_symlink: false }
  expect(
    galleryFiles([
      { ...base, key: 'a.png', is_dir: true },
      { ...base, key: 'a.md' },
      { ...base, key: 'a/b.jpg' },
    ]).map((x) => x.key),
  ).toEqual(['a/b.jpg'])
})
it('keeps B pinned, skips it in either direction and handles page boundaries', () => {
  const step = (name: string, delta: 1 | -1, page = 1) =>
    galleryStep(['a', 'b', 'c'], name, 'b', delta, page, page < 2)
  expect(step('a', 1)?.name).toBe('c')
  expect(step('c', -1)?.name).toBe('a')
  expect(step('a', -1)).toBeUndefined()
  expect(step('c', 1)).toEqual({ name: '', page: 2 })
  expect(step('a', -1, 2)).toEqual({ name: '', page: 1 })
  expect(step('c', 1, 2)).toBeUndefined()
  expect(galleryStep([], '', '', 1, 2, true)).toEqual({ name: '', page: 3 })
})
it('round-trips reference and settings while preserving unrelated directory parameters', () => {
  const original = new URLSearchParams('page=3&view=grid')
  const name = 'a b.png'
  const ref = '猫&?.jpg'
  const pair: Comparison = {
    mode: 'mask',
    analysis: { threshold: 16, inverse: true, outline: true },
    divider: 23,
    opacity: 0,
    color: '#11aaff',
    showB: true,
    second: { field: ref, index: 1 },
  }
  const p = new URLSearchParams(galleryParams(original, name, ref, pair).toString())
  expect(readPair(p, name)).toEqual(pair)
  expect(readPair(p, ref)).toBeUndefined()
  p.set('against', '../a.png')
  expect(readPair(p, name)).toBeUndefined()
  expect(galleryParams(p, null).toString()).toBe('page=3&view=grid')
})
it('preserves difference mode in both card and directory viewers', () => {
  const pair: Comparison = {
    mode: 'difference',
    divider: 50,
    showB: false,
    second: { field: 'b.png', index: 1 },
  }
  const a = 'a.png',
    b = 'b.png'
  expect(readPair(galleryParams(new URLSearchParams(), a, b, pair), a)).toEqual(pair)
  expect(
    readComparison(rowParams(new URLSearchParams(), 1, { field: a, index: 1 }, pair), [a, b]),
  ).toEqual(pair)
})

it('restores a region mask across pages without accepting paths', () => {
  const pair: Comparison = {
    mode: 'difference', second: { field: 'b.png', index: 1 }, divider: 50, showB: false,
    analysis: { threshold: 40, inverse: false, outline: false, region: { field: 'mask.png', index: 1 } },
  }
  const params = galleryParams(new URLSearchParams(), 'a.png', 'b.png', pair)
  expect(readPair(params, 'a.png')).toEqual(pair)
  expect(readPair(params, 'other.png')).toEqual(pair)
  for (const field of ['../mask.png', '/mask.png', 'bad.txt', 'https://example.org/mask.png']) {
    params.set('pixels', JSON.stringify([40, false, false, field, 1]))
    expect(readPair(params, 'other.png')?.analysis?.region).toBeUndefined()
  }
})
