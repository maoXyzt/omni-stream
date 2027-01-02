import { expect, it } from 'vitest'
import { analysisSize, analyzePixels, initialAnalysis, percent, readAnalysis } from './image-analysis'
import { pageParams, readComparison, rowParams, type Comparison } from './dataset-viewer'

function gray(...values: number[]) {
  return new Uint8ClampedArray(values.flatMap(v => [v, v, v, 255]))
}

it('counts significant RGB changes separately inside and outside a binary luminance mask', () => {
  const a = gray(0, 0, 0, 0)
  const b = gray(0, 16, 17, 0)
  b[2] = 255
  const mask = gray(128, 127, 255, 255)
  mask[11] = 0
  const result = analyzePixels(a, b, 2, mask, initialAnalysis, '#ff0000', 1)
  expect(result).toEqual({ total: 4, changed: 2, inside: 1, covered: 2 })
  expect(a.slice(8, 11)).toEqual(new Uint8ClampedArray([255, 238, 0]))
  expect(percent(result.inside, result.covered)).toBe('50.0%')
  expect(percent(0, 0)).toBe('—')
})

it('ignores invisible RGB and keeps full coverage when showing only outlines', () => {
  const a = gray(0)
  const b = gray(255)
  b[3] = 0
  expect(analyzePixels(a, b, 1, undefined, initialAnalysis, '#ffffff', 1).changed).toBe(0)
  const image = gray(...Array(9).fill(0))
  const mask = gray(...Array(9).fill(0))
  const stats = analyzePixels(image, undefined, 3, mask, { ...initialAnalysis, outline: true, inverse: true }, '#ffffff', 1)
  expect(stats.covered).toBe(9)
  expect(image[0]).toBe(255)
  expect(image[16]).toBe(0)
  expect(image[32]).toBe(255)
})

it('limits memory on both extremely wide and large images', () => {
  expect(analysisSize(1600, 1000)).toEqual({ w: 1600, h: 1000 })
  expect(analysisSize(99999, 1)).toEqual({ w: 2048, h: 1 })
  const { w, h } = analysisSize(9000, 8000)
  expect(w * h).toBeLessThanOrEqual(2_000_000)
})

it('shares analysis options and discards unconfigured mask inputs', () => {
  const first = { field: 'a', index: 1 }
  const settings: Comparison = {
    mode: 'difference', second: { field: 'b', index: 1 }, divider: 50, showB: false,
    analysis: { threshold: 0, inverse: true, outline: false, region: { field: 'mask', index: 2 } },
  }
  const params = rowParams(new URLSearchParams(), 3, first, settings)
  expect(readComparison(params, ['a', 'b', 'mask'])).toEqual(settings)
  expect(readComparison(params, ['a', 'b'])?.analysis?.region).toBeUndefined()
  expect(pageParams(params, 0).has('pixels')).toBe(false)
  expect(readAnalysis(new URLSearchParams('pixels=[999]'))).toEqual({})
})

it('excludes an exact threshold after alpha compositing in either order', () => {
  const a = new Uint8ClampedArray([51, 0, 0, 140, 51, 0, 0, 140])
  const b = new Uint8ClampedArray([12, 0, 0, 255, 11, 0, 0, 255])
  for (const [x, y] of [[a, b], [b, a]]) {
    expect(analyzePixels(x.slice(), y, 2, undefined, initialAnalysis, '#ffffff', 1).changed).toBe(1)
  }
})
