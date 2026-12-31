export interface Sample {
  start: number
  end: number
  count: number
  method: 'random' | 'stride'
  value: number
}

export function encodeSample(s: Sample) {
  return [s.method, s.start, s.end, s.count, s.value].join('.')
}

// Keep links independent of the browser's current streaming progress.
export function readSample(raw: string | null): Sample | null {
  const parts = raw?.split('.')
  if (!parts || parts.length !== 5) return null
  const method = parts[0]
  const [start, end, count, value] = parts.slice(1).map(Number)
  if ((method !== 'random' && method !== 'stride') ||
      ![start, end, count, value].every(n => Number.isSafeInteger(n) && n > 0) ||
      end < start || end > Number.MAX_SAFE_INTEGER - 20 || count > 100 || value > 0xffffffff) return null
  return { method, start, end, count, value }
}

// Partial Fisher-Yates shuffle with a sparse swap table. Work and memory
// are proportional to the requested sample, even for very large Parquet files.
export function sampleRows({ method, start, end, count, value }: Sample) {
  const result: number[] = []
  const swaps = new Map<number, number>()
  let state = value
  for (let i = 0; i < Math.min(count, 100, end - start + 1); i++) {
    const row = start + i
    if (method === 'stride') {
      const n = start + i * value
      if (n > end) break
      result.push(n)
    } else {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0
      const n = row + Math.floor((state / 4294967296) * (end - row + 1))
      result.push(swaps.get(n) ?? n)
      swaps.set(n, swaps.get(row) ?? row)
    }
  }
  return result
}

export function lastRowKey(storage: string | undefined, file: string) {
  return 'omni-stream:last-row:' + JSON.stringify([storage, file])
}
