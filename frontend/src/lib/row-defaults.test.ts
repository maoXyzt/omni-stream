import { describe, expect, it } from 'vitest'
import { inferWidget, isListType, selectorFor } from './row-defaults'
import { selectorRootColumn } from './rows-selector'

describe('inferred row layouts', () => {
  it.each(['name', 'station.id', 'first name', 'a`b', '标签', 'a"b'])('preserves the literal column %s', (name) => {
    expect(selectorRootColumn(selectorFor(name))).toBe(name)
  })

  it('only suggests widgets for recognizable field names', () => {
    expect(inferWidget('cover_image')).toBe('image')
    expect(inferWidget('clip')).toBe('video')
    expect(inferWidget('description')).toBeUndefined()
    expect(isListType('LIST<STRING>')).toBe(true)
    expect(isListType('string')).toBe(false)
  })
})
