import { matchedSample, parseFilter, scanMatches, type Condition } from './parquet-filter'
import { gunzipSync } from 'node:zlib'
import { Buffer } from 'node:buffer'
import { expect, it, vi } from 'vitest'
import { parquetMetadataAsync, rowIndex } from 'hyparquet'
import { cardColumns, completeRow } from './parquet-cards'
import { readCardView } from './card-view'
import { readParquetRows } from './parquet'

// DuckDB COPY (SELECT i::INTEGER id, 'hello' AS caption, repeat('x', 8192) AS embedding
// FROM range(4) t(i)) TO ... (FORMAT parquet, compression uncompressed, dictionary_size_limit 0)
const fixture = 'H4sIAAAAAAAA/+3az0oCQRzA8V/rahvUQWGWXfCwBC4GIklKHfZSeAwRka6h7pLSqpEpdpMeo2foUTr3PM1a0R+hq2TfDzu/ndnd38wyDHOa5mmrokSVVKmkLF3JqIyIISLWlg6ShKSV0kW/bav2ymdpHftRHI9/qeiMp4WZlNVRPJE5AAAAAAAAAAAAAAD48zgDAAAAAAAAAAAAAADAZuAMAAAAAAAAAAAAAAAAm4EzAAAAAAAAAAAAAAAAbAZluOc1cfbCae867F5Oev1o2FEZUUbBcIxBWNgXtaur273Ozd1gPCrIW3snGnajMByMrvQT23LzbuBLXvemxE3ylH5oN+yGbwWOmRIRx9RBbCl+aWWzOiRpu8u0jzGWuTN75l8ETrofxfH4/aazv7V/5H/+07KHl4WZFP95K3AWxrones3umYK5Xj7/fhJYB/N5LpfsRI8Ppm35VnKXYrGu97/6mTeLbid6B/JmlXKtXPWK3ekgDr3Dk+io2qtWj7sHbpAXebskSIs0T1uVV7saJEXVhQAA'

it('reads fewer actual bytes and preserves physical offsets without leaking them to JSON', async () => {
  const bytes = Uint8Array.from(gunzipSync(Buffer.from(fixture, 'base64')))
  const metadata = await parquetMetadataAsync(bytes.buffer)
  let count = 0
  const file = { byteLength: bytes.length, async slice(start: number, end = bytes.length) {
    count += end - start
    return bytes.slice(start, end).buffer
  } }
  const opts = { file, metadata, rowStart: 2, rowEnd: 3 }
  const [card] = await readParquetRows({ ...opts, columns: ['id'] })
  const projected = count
  count = 0
  const [full] = await readParquetRows(opts)
  expect(projected).toBeGreaterThan(0)
  expect(count - projected).toBeGreaterThan(30000)
  expect(JSON.stringify(card)).toBe('{"id":2}')
  expect(Reflect.get(card, rowIndex)).toBe(2)
  expect(full.embedding).toHaveLength(8192)
})

it('restores selectors, pins and image roots from a shared view and loads one complete row', async () => {
  const columns = ['a.b', 'id', 'image', 'extra'].map(name => ({ name, type: 'STRING' }))
  const readRows = vi.fn(async () => ({ rows: [{ extra: true }], totalRows: 50, hasMore: true }))
  const source = { kind: 'parquet' as const, columns, readRows, totalRows: 50 }
  const view = readCardView(new URLSearchParams({ fields: '["↳ a~1b.x"]', pins: '["id"]' }))
  expect(cardColumns(source, view, ['image'])).toEqual(['a.b', 'id', 'image'])
  expect(cardColumns(source, { ...view, fields: null })).toBeUndefined()
  expect(cardColumns(source, { ...view, layout: 'conversation' })).toBeUndefined()
  expect(await completeRow(source, 42)).toEqual({ extra: true })
  expect(readRows).toHaveBeenCalledWith(42, 43)
})

const columns = [{ name: 'id', type: 'INT32' }]
const filter: Condition = { field: 'id', op: '$gte', value: '2', start: 2, limit: 2 }
async function parquetFixture() {
  const file = Uint8Array.from(gunzipSync(Buffer.from(fixture, 'base64'))).buffer
  return { file, metadata: await parquetMetadataAsync(file) }
}

it('filters a bounded physical range without indexes and returns original one-based row numbers', async () => {
  const source = await parquetFixture()
  const result = await scanMatches(source, columns, filter, new AbortController().signal)
  expect(result.matches).toEqual([3])
  expect(result.rowEnd).toBe(3)
  expect(result.bytes).toBeLessThan(8192)
  expect(result.pages).toBe(0)
  expect(result.requests).toBeGreaterThan(0)
})

it('rejects unsupported fields and unsafe URL conditions before scanning', () => {
  for (const patch of [{ field: '__proto__' }, { field: 'a.b' }, { op: '$not' },
    { value: '1.3' }, { value: '2147483648' }, { limit: 10001 }, { start: 5 }, { seed: -1 }]) {
    expect(parseFilter(JSON.stringify({ ...filter, ...patch }), columns, 4)).toBeNull()
  }
  const matches = Array.from({ length: 40 }, (_, i) => 2 * i + 1)
  const url = new URLSearchParams({ qf: JSON.stringify({ ...filter, seed: 17 }) })
  const restored = parseFilter(new URLSearchParams(url.toString()).get('qf'), columns, 4)
  expect(restored?.seed).toBe(17)
  const sample = matchedSample(matches, restored?.seed)
  expect(new Set(sample).size).toBe(10)
  expect(sample).toEqual(matchedSample(matches, 17))
  expect(sample.every(n => matches.includes(n))).toBe(true)
})

it('stops cancelled scans before starting HTTP reads', async () => {
  const source = await parquetFixture()
  const readRange = vi.fn()
  await expect(scanMatches({ ...source, readRange }, columns, filter, AbortSignal.abort())).rejects.toThrow()
  expect(readRange).not.toHaveBeenCalled()
})

it('rejects an oversized column chunk before issuing its range request', async () => {
  const { metadata } = await parquetFixture()
  const chunk = metadata.row_groups[0].columns[0].meta_data!
  chunk.total_compressed_size = 40_000_000n
  const file = { byteLength: 50_000_000, slice: vi.fn() }
  await expect(scanMatches({ file, metadata }, columns, filter, new AbortController().signal)).rejects.toThrow('32 MiB')
  expect(file.slice).not.toHaveBeenCalled()
})

it('uses a Bloom filter to skip an absent in-range value without losing matching rows', async () => {
  // DuckDB COPY (SELECT (2*(i%4))::INTEGER AS id FROM range(2048) t(i))
  // TO ... (FORMAT parquet, bloom_filter_false_positive_ratio 0.01)
  const file = Uint8Array.from(Buffer.from('UEFSMRUEFSAVJEwVCBUAAAAQPAAAAAACAAAABAAAAAYAAAAVABWgDBVsLBWAIBUEFQYVBgAAkAYsAwAAAIAgAQNBiIZo/gMAcgMA/mEA/mEA/mEA/mEA/mEA/mEA/mEA/mEA/mEA/mEAmmEAFUAcHAAAHBwAABwcAAAAAAAcIAAAoAgIgIEAAwCAIAQggIARIAIAACoQAACoQAAVAhksNQAYDWR1Y2tkYl9zY2hlbWEVAgAVAiUCGAJpZCUiABaAIBkcGRwmABwVAhkVBBkYAmlkFQIWgCAWgA0W0AEmRiYIHBgEBgAAABgEAAAAABYAFggYBAYAAAAYBAAAAAAREQAm2AEVXgAAFoANFoAgJggW0AEAKChEdWNrREIgdmVyc2lvbiB2MS41LjQgKGJ1aWxkIDA4ZTM0YzQ0N2IpGRwcAAAAqQAAAFBBUjE=', 'base64')).buffer
  const metadata = await parquetMetadataAsync(file)
  const run = (value: string) => scanMatches({ file, metadata }, columns,
    { field: 'id', op: '$eq', value, start: 2, limit: 9 }, new AbortController().signal)
  const miss = await run('3')
  const hit = await run('2')
  expect(miss.bloom).toBe(1)
  expect(miss.matches).toEqual([])
  expect(hit.matches).toEqual([2, 6, 10])
  expect(miss.bytes).toBeLessThan(hit.bytes)
})
