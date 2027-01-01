import { expect, it } from 'vitest'
import { applyView, snapshotOf } from './view-presets'
import { serializeTemplate, exportTemplate, matchTemplate, parseTemplate, resolveTemplate } from './view-template'

const t = parseTemplate(JSON.stringify({ name: 'Pairs', layout: 'grid', images: ['source', 'target'],
  fields: ['caption'], pins: ['caption'], aliases: { source: ['photo'], caption: ['text', 'note'] } }))

it('prefers exact fields, requires disambiguation and handles nested selections', () => {
  const mapping = matchTemplate(t, ['source', 'photo', 'text', 'note', 'target'])
  expect(mapping.get('source')).toBe('source')
  expect(mapping.has('caption')).toBe(false)
  expect(resolveTemplate(t, mapping, 's', '')).toBeNull()
  mapping.set('caption', '↳ meta.text')
  const view = resolveTemplate(t, mapping, 'media', '/images')!
  expect(view.pins).toEqual(['↳ meta.text'])
  const url = applyView(new URLSearchParams('row=42&sample=random.1.90.5.1&qf=demo'), view)
  expect(snapshotOf(new URLSearchParams(url.toString()))).toEqual(view)
  expect(url.get('row')).toBe('42')
  expect(url.get('sample')).toBe('random.1.90.5.1')
  expect(url.get('qf')).toBe('demo')
  expect(url.toString()).not.toContain('Pairs')
})

it('never silently binds two image fields to the same column', () => {
  const pair = { ...t, aliases: { source: ['photo'], target: ['photo'] } }
  expect(matchTemplate(pair, ['photo']).size).toBe(0)
  expect(resolveTemplate(pair, new Map([['source','p'], ['target','p'], ['caption','c']]), 's', '')).toBeNull()
})

it('exports portable settings without location or data and refuses lossy advanced rules', () => {
  const view = resolveTemplate(t, matchTemplate(t, ['photo', 'target', 'note']), 'private', '/secret')!
  const portable = exportTemplate(view, 'Example')
  expect(portable.images).toEqual(['photo', 'target'])
  expect(JSON.stringify(portable)).not.toMatch(/private|secret/)
  expect(() => exportTemplate({ ...view, rules: [{ from: 'note', show: 'text' }] }, 'x')).toThrow()
})

it.each([{ root: '/x' }, { rules: [] }, { images: ['x', 'x'] }, { fields: [42] },
  { pins: ['a','b','c','d'] }, { aliases: { missing: ['x'] } }, { layout: 'html' }])('rejects unsupported options %j', bad => {
  expect(() => parseTemplate(JSON.stringify({ name: 'x', ...bad }))).toThrow()
})

it('falls back to compact JSON if indentation alone exceeds the import limit', () => {
  const fields = Array.from({ length: 64 }, (_, i) => '猫'.repeat(155) + i)
  const images = Array.from({ length: 5 }, (_, i) => '狗'.repeat(155) + i)
  const large = { name: 'large', fields, images }
  expect(new TextEncoder().encode(JSON.stringify(large, null, 2)).length).toBeGreaterThan(32768)
  expect(parseTemplate(serializeTemplate(large))).toEqual(large)
})
