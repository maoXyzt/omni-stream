import { describe, expect, it } from 'vitest'
import type { StorageDescriptor } from '@/types/storage'
import { detectImageFields, imageBase, imageLocations, imageSummary, imagePaths, readImageSetup, resolveImage, withImageSetup } from './image-setup'

const local: StorageDescriptor = { name: 'data', type: 'local', valid: true, writeable: false, local: { root_path: '/mnt/data' } }
const media: StorageDescriptor = { name: 'media', type: 's3', valid: true, writeable: false, s3: { bucket: 'pics' } }
const file = 'runs/v1/train.jsonl'

describe('image setup', () => {
  it('uses literal keys, typed values and later records, skipping numeric metadata', () => {
    expect(detectImageFields([
      { 'frame.name': null, image_id: 'abc', image_width: 23, image: 'a/b', description: 'text' },
      { 'frame.name': 'A.JPEG', preview: { path: 'a.webp' }, images: [null, { uri: '1.png' }],
        any: 'https://example.invalid/img.jpg?q=2', photo: 0, image_height: '600' },
    ])).toEqual(['image', 'frame.name', 'preview', 'images', 'any'])
  })

  it('bounds array samples and accepts path wrappers', () => {
    expect(imagePaths([{ path: '1' }, null, { url: '2' }, { src: '3' }], 3)).toEqual(['1', '2'])
    expect(imagePaths(false, 6)).toEqual([])
  })

  it.each([
    ['', 'runs/v1/a.jpg'],
    ['./images/', 'runs/v1/images/a.jpg'],
    ['../images', 'runs/images/a.jpg'],
    ['/', 'a.jpg'],
    ['/static', 'static/a.jpg'],
  ])('resolves %s without exposing host paths', (root, key) => {
    expect(resolveImage(imageBase(root, local, file, 'data'), 'a.jpg')).toMatchObject({ ok: true, key })
  })

  it('maps absolute LocalFS field values against the target storage, independently of the picker', () => {
    const base = imageBase('/train', local, file, 'other')
    expect(resolveImage(base, '/mnt/data/cats/a.jpg')).toMatchObject({
      key: 'cats/a.jpg', url: '/api/proxy/cats/a.jpg?storage=data',
    })
    for (const value of ['/mnt/database/a.jpg', '/mnt/data/../a.jpg', '/mnt/data']) {
      expect(resolveImage(base, value)).toMatchObject({ ok: false })
    }
  })

  it('anchors relative roots in a different storage at its own root', () => {
    const base = imageBase('images', media, file, 'data')
    expect(resolveImage(base, 'a #1.jpg')).toMatchObject({
      key: 'images/a #1.jpg', url: '/api/proxy/images/a%20%231.jpg?storage=media',
    })
    expect(resolveImage(base, '/archive/b.jpg')).toMatchObject({ key: 'archive/b.jpg' })
  })

  it('handles pinned and multi-bucket S3 roots and absolute S3 values', () => {
    const base = imageBase('s3://pics/train', media, file, 'media')
    expect(resolveImage(base, '1.jpg')).toMatchObject({ key: 'train/1.jpg' })
    expect(resolveImage(base, 's3://pics/2.jpg')).toMatchObject({ key: '2.jpg' })
    expect(imageBase('s3://other/', media, file)).toMatchObject({ ok: false })
    expect(imageBase('s3://pics/train', { ...media, s3: { bucket: null } }, file)).toMatchObject({ prefix: 'pics/train/' })
  })

  it('rejects unavailable storages, root escapes, bad Unicode and unsupported schemes', () => {
    expect(imageBase('/', undefined, file)).toMatchObject({ ok: false })
    expect(imageBase('/', { ...local, valid: false }, file)).toMatchObject({ ok: false })
    for (const root of ['../../../', 'ftp://host/', 'https://host/', String.fromCharCode(0xd800)]) {
      expect(imageBase(root, local, file, 'data')).toMatchObject({ ok: false })
    }
    const base = imageBase('/train', local, file, 'data')
    expect(resolveImage(base, '../../a.png')).toMatchObject({ ok: false })
    expect(resolveImage(base, 'file:///tmp/1.png')).toMatchObject({ ok: false })
  })

  it('restores a share in a fresh URL while preserving the page, rules and unrelated params', () => {
    const original = new URLSearchParams('page=3&rows=a%2Bb&view=compact')
    const setup = { fields: ['meta.file', '图像', 'a+b'], root: '/目录/+ & #/', storage: 'media' }
    const url = new URL('https://example.invalid/r/data/train.parquet?' + withImageSetup(original, setup))
    expect(readImageSetup(url.searchParams.get('images'))).toEqual(setup)
    expect(withImageSetup(url.searchParams, null).toString()).toBe(original.toString())
    expect(original.has('images')).toBe(false)
  })

  it('rejects damaged links and unknown versions', () => {
    for (const raw of [null, '{', 'null', '{}', '{"v":1,"fields":[false],"storage":"a","root":""}',
      '{"v":2,"fields":["image"],"storage":"data","root":"/"}']) {
      expect(readImageSetup(raw)).toBeNull()
    }
  })
})

describe('per-field image locations', () => {
  const setup = {
    fields: ['input', 'result.path', 'mask', '__proto__'], storage: 'data', root: 'raw',
    overrides: [
      { field: 'result.path', root: '' },
      { field: 'mask', storage: 'media' },
      { field: '__proto__', storage: 'media', root: '/labels/+ 猫/' },
    ],
  }

  it('resolves both independent overrides, including a deliberately empty root', () => {
    const { baseFor, problem } = imageLocations(setup, [local, media], file, 'data')
    expect(problem).toBeUndefined()
    const paths = setup.fields.map(field => resolveImage(baseFor(field), 'a.jpg'))
    expect(paths[0]).toMatchObject({ url: '/api/proxy/runs/v1/raw/a.jpg?storage=data' })
    expect(paths[1]).toMatchObject({ url: '/api/proxy/runs/v1/a.jpg?storage=data' })
    expect(paths[2]).toMatchObject({ url: '/api/proxy/raw/a.jpg?storage=media' })
    expect(paths[3]).toMatchObject({ key: 'labels/+ 猫/a.jpg' })
    expect(imageSummary(setup)).toContain('mask → media:raw')
  })

  it('inherits changed defaults after reordering and never falls back from a missing storage', () => {
    const changed = { ...setup, root: '/new', fields: [...setup.fields].reverse() }
    const { baseFor, problem } = imageLocations(changed, [local], file, 'data')
    expect(problem?.field).toBe('__proto__')
    expect(resolveImage(baseFor('input'), 'a.jpg')).toMatchObject({ key: 'new/a.jpg' })
    expect(resolveImage(baseFor('mask'), 'a.jpg')).toMatchObject({ ok: false })
    expect(resolveImage(baseFor('result.path'), 'a.jpg')).toMatchObject({ key: 'runs/v1/a.jpg' })
    expect(baseFor('unknown').ok).toBe(false)
  })

  it('validates S3 roots against the effective storage', () => {
    const config = { ...setup, overrides: [{ field: 'mask', storage: 'media', root: 's3://pics/labels' }] }
    expect(imageLocations(config, [local, media], file).baseFor('mask')).toMatchObject({ prefix: 'labels/' })
    config.overrides[0].root = 's3://wrong/labels'
    expect(imageLocations(config, [local, media], file).problem?.field).toBe('mask')
  })

  it('round-trips literal field names and keeps the original format for shared defaults', () => {
    const params = new URLSearchParams('row=43&field=mask&viewer=1&index=2')
    const shared = withImageSetup(params, setup)
    expect(readImageSetup(shared.get('images'))).toEqual(setup)
    expect(withImageSetup(shared, null).toString()).toBe(params.toString())
    const legacy = withImageSetup(shared, { ...setup, overrides: [] })
    expect(JSON.parse(legacy.get('images')!)).toEqual({ v: 1, fields: setup.fields, storage: 'data', root: 'raw' })
  })

  it('rejects ambiguous or malformed overrides', () => {
    const valid = setup.overrides[0]
    for (const overrides of [[], null, {}, [null], [valid, valid], [{ field: 'unknown', root: '/' }],
      [{ field: 'mask' }], [{ field: 'mask', storage: '' }], [{ field: 'mask', root: null }]]) {
      expect(readImageSetup(JSON.stringify({ ...setup, v: 2, overrides }))).toBeNull()
    }
    expect(readImageSetup(JSON.stringify({ ...setup, v: 1 }))).toBeNull()
  })
})
