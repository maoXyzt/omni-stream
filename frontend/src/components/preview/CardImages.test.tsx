import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { imageBase } from '@/lib/image-setup'
import { DefaultRowCard } from './DefaultRowCard'
import { CardImages } from './CardImages'

const base = imageBase('/train', { name: 'media', type: 'local', valid: true, writeable: false }, 'data/test.jsonl', 'dataset')
const settings = { fields: ['image.path'], baseFor: () => base, onRepair: vi.fn() }

it('shows configured fields outside the first eight without fetching before viewport admission', () => {
  const row = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['column' + i, i]))
  const html = renderToStaticMarkup(<DefaultRowCard index={0} images={settings}
    row={{ ...row, 'image.path': ['a.jpg', { path: 'b.png' }] }}
    ctx={{ fileKey: 'data/test.jsonl', storage: 'dataset', storageRoster: { status: 'loading' } }} />)
  expect(html).toContain('alt="train/a.jpg"')
  expect(html).toContain('alt="train/b.png"')
  expect(html).not.toContain(' src=')
  expect(html).toContain('loading="lazy"')
  expect(html).toContain('Show 1 more fields')
})

it('does not request external images on opening a shared configuration', () => {
  const html = renderToStaticMarkup(<CardImages settings={settings} row={{ 'image.path': 'https://example.invalid/image.png' }} />)
  expect(html).toContain('Load external image')
  expect(html).not.toContain('<img')
})

it('offers a repair action on invalid paths without fetching them', () => {
  const html = renderToStaticMarkup(<CardImages settings={settings} row={{ 'image.path': '../../a.jpg' }} />)
  expect(html).toContain('Configure image root')
  expect(html).not.toContain('<img')
})

it('reserves the compact thumbnail height in an image-only card and keeps lazy loading', () => {
  const html = renderToStaticMarkup(<DefaultRowCard index={0} images={settings}
    row={{ 'image.path': 'test.png', caption: 'hidden caption' }}
    view={{ layout: 'compact', size: 's', fields: [] }}
    ctx={{ fileKey: 'data/test.jsonl', storage: 'dataset', storageRoster: { status: 'loading' } }} />)
  expect(html).toContain('--media-height:4rem')
  expect(html).toContain('object-contain')
  expect(html).toContain('loading="lazy"')
  expect(html).not.toContain('hidden caption')
})

it.each([[false, 4], [true, 1]] as const)('bounds visible media across fields (compact %s)', (compact, visible) => {
  const html = renderToStaticMarkup(<CardImages settings={{ ...settings, fields: ['b', 'a'] }}
    compact={compact} row={{ a: ['3.jpg', '4.jpg', '5.jpg'], b: ['1.jpg', '2.jpg'] }} onOpen={vi.fn()} />)
  expect(html.match(/<img /g)).toHaveLength(visible)
  expect(html).toContain('train/1.jpg')
  expect(html).not.toContain('train/5.jpg')
  expect(html).toContain('View ' + (5 - visible) + ' more images')
})

it('only associates record dimensions with an unambiguous single image', () => {
  const render = (paths: string[]) => renderToStaticMarkup(<CardImages compact settings={settings}
    row={{ 'image.path': paths, width: 1024, height: 768 }} />)
  expect(render(['a.jpg'])).toContain('1024 × 768')
  expect(render(['a.jpg', 'b.jpg'])).not.toContain('1024 × 768')
})

it.each([2, 3, 4])('uses the wide strip only for three visible tiles (%i)', count => {
  const paths = Array.from({ length: count }, (_, i) => i + '.png')
  const html = renderToStaticMarkup(<CardImages settings={settings} row={{ 'image.path': paths }} />)
  expect(html.includes('data-strip')).toBe(count === 3)
  expect(html.includes('@[54rem]:grid-cols-3')).toBe(count === 3)
  expect(html.match(/loading="lazy"/g)).toHaveLength(count)
})
