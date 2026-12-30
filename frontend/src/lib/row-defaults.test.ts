import { describe, expect, it } from 'vitest'
import { inferWidget, isListType, rowCardKey, selectorFor } from './row-defaults'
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

it('resets card identity across samples, files and storages while keeping the same record stable', () => {
  const key = rowCardKey('demo', 'observations.jsonl', 0)
  expect(rowCardKey('demo', 'observations.jsonl', 0)).toBe(key)
  expect(rowCardKey('demo', 'observations.jsonl', 20)).not.toBe(key)
  expect(rowCardKey('demo', 'other.jsonl', 0)).not.toBe(key)
  expect(rowCardKey('archive', 'observations.jsonl', 0)).not.toBe(key)
})
