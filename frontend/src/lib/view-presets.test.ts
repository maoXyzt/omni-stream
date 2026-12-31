import { expect, it } from 'vitest'
import { defaultView } from './card-view'
import { withImageSetup } from './image-setup'
import { encodeRules } from './rows-url'
import { parseRules } from './rows-schema'
import { applyView, assignFolder, folderKey, matchView, parseViews, serializeViews, snapshotOf } from './view-presets'

const params = withImageSetup(new URLSearchParams('layout=grid&size=l&fields=["x.y","caption"]'), {
  storage: 'media', root: '/photos/猫 & dog/', fields: ['photo'],
})
params.set('rows', encodeRules(parseRules(['prompt']).rules))
const snapshot = snapshotOf(params)!
const folder = folderKey('data', 'samples/train.jsonl')
const preset = { name: 'Pairs', folders: [folder], snapshot }

it('round trips the complete view without persisting record data or unrelated parameters', () => {
  const source = new URLSearchParams(params)
  source.set('token', 'secret')
  source.set('row', '63')
  const saved = serializeViews([{ ...preset, snapshot: snapshotOf(source)! }])
  expect(saved).not.toContain('secret')
  expect(parseViews(saved)).toEqual([preset])
  const next = applyView(new URLSearchParams('page=3&row=45&other=1'), parseViews(saved)[0].snapshot)
  expect(snapshotOf(next)).toEqual(snapshot)
  expect(next.get('row')).toBe('45')
  expect(next.get('page')).toBe('3')
  expect(next.get('other')).toBe('1')
  expect(next.toString()).not.toContain('Pairs')
})

it('clears stale controls, distinguishes image-only fields and makes reset shareable', () => {
  const reset = applyView(params, { ...defaultView, rules: [], images: null })
  expect(reset.toString()).toBe('layout=list')
  expect(snapshotOf(applyView(params, { ...snapshot, fields: [] }))?.fields).toEqual([])
  expect(snapshotOf(params)).toEqual(snapshot)
})

it('matches literal field names, image columns and rule selectors together', () => {
  expect(matchView(snapshot, ['caption', 'photo']).missing.sort()).toEqual(['prompt', 'x.y'])
  expect(matchView(snapshot, ['caption', 'prompt', 'x.y']).missing).toEqual(['photo'])
  expect(matchView(snapshot, ['caption', 'prompt', 'photo', 'x.y']).recommended).toBe(true)
  expect(matchView({ ...defaultView, images: null, rules: [] }, []).recommended).toBe(false)
})

it('binds one default per exact storage and directory and supports removing it', () => {
  const other = folderKey('another', 'samples/train.jsonl')
  expect(folderKey('data', 'samples/valid.parquet')).toBe(folder)
  expect(folderKey('data', 'samples/sub/train.jsonl')).not.toBe(folder)
  const views = [preset, { ...preset, name: 'Second', folders: [other] }]
  const moved = assignFolder(views, folder, 'Second')
  expect(moved.map(v => v.folders)).toEqual([[], [other, folder]])
  expect(assignFolder(moved, folder, null).map(v => v.folders)).toEqual([[], [other]])
})

it('rejects corrupted settings and skips invalid stored entries', () => {
  for (const raw of ['images=bad', 'rows=bad', 'size=huge', 'fields={}', 'layout=unknown']) {
    expect(snapshotOf(new URLSearchParams(raw))).toBeNull()
  }
  const valid = JSON.parse(serializeViews([preset]))
  expect(parseViews(JSON.stringify([null, {}, { ...valid[0], config: 'layout=list&images=bad' }, ...valid]))).toEqual([preset])
})

it('checks storage overrides inside nested rules before recommending a view', () => {
  const rules = parseRules([[{ from: 'photo', show: 'image', storage: 'archive' }]]).rules
  const view = { ...defaultView, images: null, rules }
  expect(matchView(view, ['photo'], ['data']).unavailable).toBe('archive')
  expect(matchView(view, ['photo'], ['archive']).recommended).toBe(true)
})

it('normalizes nested shorthand selectors before walking rule storages', () => {
  const rules = parseRules([['prompt']]).rules
  expect(rules).toEqual([{ kind: 'flow', children: [{ from: 'prompt' }] }])
  expect(matchView({ ...defaultView, images: null, rules }, ['prompt']).recommended).toBe(true)
})

it('shares a saved override without relying on the local preset or replacing the viewer position', () => {
  const images = { storage: 'media', root: '/photos/', fields: ['photo', 'mask'],
    overrides: [{ field: 'mask', storage: 'annotations', root: '/labels/' }] }
  const saved = serializeViews([{ ...preset, snapshot: { ...snapshot, images } }])
  const view = parseViews(saved)[0].snapshot
  const link = applyView(new URLSearchParams('viewer=1&row=5&field=mask&index=2'), view)
  expect(snapshotOf(new URLSearchParams(link.toString()))).toEqual({ ...snapshot, images })
  expect(link.get('field')).toBe('mask')
  expect(link.get('index')).toBe('2')
})

it('shares up to three header pins, matches their columns and clears pins with older presets', () => {
  const pinned = { ...snapshot, pins: ['score', 'split', 'id'] }
  const link = applyView(new URLSearchParams('row=21'), pinned)
  expect(snapshotOf(link)).toEqual(pinned)
  expect(parseViews(serializeViews([{ ...preset, snapshot: pinned }]))[0].snapshot).toEqual(pinned)
  expect(matchView(pinned, []).missing).toContain('score')
  expect(applyView(link, snapshot).has('pins')).toBe(false)
  expect(applyView(link, snapshot).get('row')).toBe('21')
  link.set('pins', '["a","b","c","d"]')
  expect(snapshotOf(link)).toBeNull()
})
