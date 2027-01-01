import { selectedForExport } from './file-export'
import { expect, it } from 'vitest'
import { fileCopies, manifest, pathLists, pathTargets, previewLink } from './file-export'
import type { StorageDescriptor } from '@/types/storage'

const single: StorageDescriptor = {
  name: 'remote',
  valid: true,
  type: 's3',
  s3: { bucket: 'photos' },
  writeable: false,
}
const multi = { ...single, name: 'all', s3: { bucket: null } }
const entry = { key: 'a #/雪?.jpg', size: 5, last_modified: null, is_dir: false, is_symlink: false }

it('offers valid matching buckets, pinned first, only for URI navigation', () => {
  const roster = [multi, { ...single, valid: false }, single]
  expect(pathTargets('s3a://photos/key', undefined, roster)).toEqual([single, multi])
  expect(pathTargets('s3://other/', single, roster)).toEqual([multi])
  expect(pathTargets('https://photos/x', single, roster)).toEqual([])
  expect(pathTargets('relative', single, roster)).toEqual([single])
})
it('encodes preview routes separately from raw file snippets', () => {
  expect(previewLink('https://host', 'a b', entry)).toBe(
    'https://host/s/a%20b/a%20%23/?preview=%E9%9B%AA%3F.jpg',
  )
  const copies = Object.fromEntries(
    fileCopies('remote', entry, 'https://host', "https://host/raw/a'b"),
  )
  expect(copies.curl).toContain("a'\\''b")
  expect(copies['Storage path']).toBe('remote:/' + entry.key)
  expect(fileCopies('remote', { ...entry, is_dir: true }, '', '').flat()).not.toContain('curl')
})
it('exports exact JSON keys in visible order and guards spreadsheet formulas', () => {
  const rows = [entry, { ...entry, key: '=a,"b"\n' }]
  const lists = Object.fromEntries(pathLists(rows, single))
  expect(JSON.parse(lists['JSON / Python list'])).toEqual(rows.map((e) => e.key))
  expect(lists['S3 URIs']).toMatch(/^s3:\/\/photos\/a /)
  expect(manifest('test', rows)).toContain('"\'=a,""b""\n",file,5')
})

it('keeps hidden selections in page order while a visible manifest stays filtered', () => {
  const hidden = { ...entry, key: 'hidden.csv' }
  const page = [hidden, entry, { ...entry, key: 'other.txt' }]
  const picked = selectedForExport(page, new Set([entry.key, hidden.key]))
  expect(picked).toEqual([hidden, entry])
  expect(manifest('local', picked)).toContain(hidden.key)
  expect(manifest('local', page.filter(e => e.key.endsWith('.jpg')))).not.toContain(hidden.key)
})
