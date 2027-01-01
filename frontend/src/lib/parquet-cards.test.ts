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
