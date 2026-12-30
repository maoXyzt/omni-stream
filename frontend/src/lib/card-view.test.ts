import { describe, expect, it } from 'vitest'
import { defaultView, moveField, rankFields, readCardView, rowJson, withCardView } from './card-view'
import { withImageSetup } from './image-setup'

describe('shared card views', () => {
  it('restores layout, size and ordered literal keys from a fresh link and resets only those options', () => {
    const original = withImageSetup(new URLSearchParams('page=2&rows=a%2Bb'), {
      fields: ['image'], storage: 'media', root: '/photos/',
    })
    let params = withCardView(original, { layout: 'compact' })
    params = withCardView(params, { layout: 'grid' })
    params = withCardView(params, { size: 's' })
    const fields = ['a+b', '图片.说明', 'a&b', '']
    params = withCardView(params, { fields })
    const url = new URL('https://example.invalid/r/data/train.jsonl?' + params)
    expect(readCardView(url.searchParams)).toEqual({ layout: 'grid', size: 's', fields })
    expect(withCardView(params, { fields: null }).get('layout')).toBe('grid')
    expect(withCardView(params, defaultView).toString()).toBe(original.toString())
    expect(readCardView(original)).toEqual(defaultView)
  })

  it('preserves deliberate image-only views and deduplicates names', () => {
    expect(readCardView(new URLSearchParams('fields=[]')).fields).toEqual([])
    expect(readCardView(new URLSearchParams({ fields: '["b","a","b"]' })).fields).toEqual(['b', 'a'])
  })

  it.each(['{', 'null', '["a",1]', '{}'])('ignores malformed settings %s', (fields) => {
    expect(readCardView(new URLSearchParams({ fields, size: 'xl', layout: 'other' }))).toEqual(defaultView)
  })

  it('prioritizes narrative fields, keeps stable ties, and omits promoted images', () => {
    expect(rankFields(['metadata', 'b', 'id', 'image', 'a', 'caption', 'prompt'], ['image']))
      .toEqual(['caption', 'prompt', 'id', 'b', 'a', 'metadata'])
  })

  it('moves fields in both directions without mutating the draft', () => {
    const names = ['a', 'b', 'c']
    expect(moveField(names, 0, 2)).toEqual(['b', 'c', 'a'])
    expect(moveField(names, 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveField(names, 1, -1)).toBe(names)
    expect(names).toEqual(['a', 'b', 'c'])
  })

  it('keeps all nested values including bigint precision and binary bytes', () => {
    const row = { hidden: { id: 9007199254740993n, bytes: new Uint8Array([0, 255]) }, image: 'file.jpg' }
    expect(JSON.parse(rowJson(row))).toEqual({ hidden: { id: '9007199254740993', bytes: [0, 255] }, image: 'file.jpg' })
  })
})
