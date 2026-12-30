import { describe, expect, it } from 'vitest'
import { clampEditorWidth, editorWidthForKey, insertSnippet } from './rows-editor'
import { selectorFor } from './row-defaults'
import { selectorRootColumn } from './rows-selector'

describe('rule insertion', () => {
  it.each(['photo', 'camera.id', 'a"b', 'a`b'])('replaces the quoted placeholder with %s', (name) => {
    const template = insertSnippet('[]', 1, 1, '{ "image": "column_name" }')
    const start = template.value.indexOf('column_name')
    const result = insertSnippet(template.value, start, start + 'column_name'.length, JSON.stringify(selectorFor(name)))
    expect(selectorRootColumn(JSON.parse(result.value)[0].image)).toBe(name)
    expect(result.value.slice(result.start)).toMatch(/^"/)
  })

  it('retains quotes when inserting into an empty array', () => {
    expect(insertSnippet('[]', 1, 1, '"photo"').value).toBe('["photo"]')
  })
})

describe('editor split', () => {
  it('rounds and clamps dragging', () => {
    expect([-1, 45.8, 105].map(clampEditorWidth)).toEqual([30, 46, 70])
  })

  it('steps, clamps and resets with the keyboard', () => {
    expect(editorWidthForKey(52, 'ArrowLeft')).toBe(47)
    expect(editorWidthForKey(32, 'ArrowLeft')).toBe(30)
    expect(editorWidthForKey(69, 'ArrowRight')).toBe(70)
    expect(editorWidthForKey(70, 'Enter')).toBe(52)
    expect(editorWidthForKey(52, 'Tab')).toBeNull()
  })
})
