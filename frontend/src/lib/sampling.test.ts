import { expect, it } from 'vitest'
import { encodeSample, readSample, sampleRows } from './sampling'

const sample = { method: 'random' as const, start: 21, end: 40, count: 100, value: 42 }

it('replays a shared seed without replacement and bounds work independently of file size', () => {
  const rows = sampleRows(sample)
  expect(sampleRows(readSample(encodeSample(sample))!)).toEqual(rows)
  expect(rows.slice(0, 3)).toEqual([26, 23, 33])
  expect([...rows].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 21))
  expect(sampleRows({ ...sample, end: 1e12 })).toHaveLength(100)
})

it('keeps stride inside the selected range and rejects unbounded URL options', () => {
  expect(sampleRows({ ...sample, method: 'stride', value: 6 })).toEqual([21, 27, 33, 39])
  for (const raw of ['stride.1.10.4.0', 'random.1.50.101.5', 'random.2.1.2.3', 'random.1.Infinity.2.3']) {
    expect(readSample(raw)).toBeNull()
  }
})
