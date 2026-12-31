import { expect, it } from 'vitest'
import { collectImages } from './dataset-viewer'
import { detectImageFields, imageLocations, resolveImage } from './image-setup'
import { fieldValue, nestedFields } from './nested-fields'
import { applyView, matchView, snapshotOf } from './view-presets'
import { conversation } from './conversation'

const field = '↳ messages[].content[].image_url'
const row = {
  'info.score': 12,
  info: { score: 8, 'a.b': { '[]': 'brackets' } },
  messages: [
    { role: 'system', content: 'Describe an image.' },
    { role: 'user', content: [{ type: 'text', text: 'Look' }, { type: 'image_url', image_url: { url: 'x.jpg' } }] },
  ],
}

it('preserves literal columns, escapes delimiter keys and does not traverse prototypes', () => {
  const paths = nestedFields([row])
  expect(paths).toContain('↳ info.score')
  expect(fieldValue(row, 'info.score')).toBe(12)
  expect(fieldValue(row, '↳ info.score')).toBe(8)
  expect(fieldValue(row, '↳ info.a~1b.~2]')).toBe('brackets')
  expect(fieldValue(row, '↳ info.constructor.name')).toBeUndefined()
  expect(fieldValue({ ...row, '↳ info.score': 9 }, '↳ info.score')).toBe(9)
})

it('discovers one nested wrapper path and preserves original array positions', () => {
  expect(detectImageFields([row], nestedFields([row]))).toEqual([field])
  expect(collectImages(row, [field]).items).toEqual([{ field, index: 2, path: 'x.jpg' }])
  expect(fieldValue({}, field)).toEqual([])
})

it('round-trips conversation views, display fields and per-path storage roots', () => {
  const images = { fields: [field], storage: 'main', root: '', overrides: [{ field, storage: 'media', root: '/pics' }] }
  const options = { images, layout: 'conversation' as const, size: 's' as const, fields: ['↳ info.score'], rules: [] }
  const url = applyView(new URLSearchParams('row=10'), options)
  expect(snapshotOf(url)).toEqual(options)
  expect(url.get('row')).toBe('10')
  expect(matchView(options, nestedFields([row])).recommended).toBe(true)
  const { baseFor } = imageLocations(images, ['main', 'media'].map(name => ({
    name, type: 'local' as const, valid: true, writeable: false,
  })), 'meta/a.jsonl', 'main')
  expect(resolveImage(baseFor(field), 'x.jpg')).toMatchObject({ url: '/api/proxy/pics/x.jpg?storage=media' })
})

it('normalizes OpenAI, ShareGPT and preference pairs without changing role order', () => {
  expect(conversation(row).history[1].parts).toEqual([{ text: 'Look' }, { image: 'x.jpg', property: 'image_url' }])
  const chat = conversation({ conversations: [{ from: 'human', value: 'Q' }, { from: 'gpt', value: 'A' }] })
  expect(chat.history.map(turn => turn.role)).toEqual(['user', 'assistant'])
  const pair = conversation({ prompt: 'Q', chosen: 'Yes', rejected: [{ role: 'assistant', content: 'No' }] })
  expect(pair.chosen[0].parts).toEqual([{ text: 'Yes' }])
  expect(pair.rejected[0].parts).toEqual([{ text: 'No' }])
  expect(conversation({ other: 'data' }).found).toBe(false)
})

it('does not duplicate image suggestions for arrays of path wrappers', () => {
  const rows = [{ images: [{ path: '1.png' }, { path: '2.png' }] }]
  expect(detectImageFields(rows, nestedFields(rows))).toEqual(['images'])
})

it('bounds discovery and preserves positions across nested arrays', () => {
  const values = { a: [{ b: [{ x: 'a.jpg' }, {}] }, { b: [{ x: 'c.jpg' }] }] }
  const name = '↳ a[].b[].x'
  expect(fieldValue(values, name)).toEqual(['a.jpg', undefined, 'c.jpg'])
  expect(collectImages(values, [name]).items.map(item => item.index)).toEqual([1, 3])
  const wide = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [String(i), i]))
  expect(nestedFields([{ wide }])).toHaveLength(300)
})

it('expands image lists inside object arrays without shifting missing slots', () => {
  const album = { albums: [{ photos: ['a.jpg', null] }, { photos: ['b.jpg'] }] }
  const name = '↳ albums[].photos'
  expect(detectImageFields([album], nestedFields([album]))).toEqual([name])
  expect(collectImages(album, [name]).items).toEqual([
    { field: name, index: 1, path: 'a.jpg' }, { field: name, index: 3, path: 'b.jpg' },
  ])
})
