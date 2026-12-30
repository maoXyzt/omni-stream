import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { imageBase } from '@/lib/image-setup'
import { DefaultRowCard } from './DefaultRowCard'
import { CardImages } from './CardImages'

const base = imageBase('/train', { name: 'media', type: 'local', valid: true, writeable: false }, 'data/test.jsonl', 'dataset')
const settings = { fields: ['image.path'], base, onRepair: vi.fn() }

it('shows configured fields outside the first eight and requests lazy thumbnails from the target storage', () => {
  const row = Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['column' + i, i]))
  const html = renderToStaticMarkup(<DefaultRowCard index={0} images={settings}
    row={{ ...row, 'image.path': ['a.jpg', { path: 'b.png' }] }}
    ctx={{ fileKey: 'data/test.jsonl', storage: 'dataset', storageRoster: { status: 'loading' } }} />)
  expect(html).toContain('/api/thumb/train/a.jpg?storage=media')
  expect(html).toContain('/api/thumb/train/b.png?storage=media')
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
