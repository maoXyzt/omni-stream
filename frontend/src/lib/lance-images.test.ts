import { afterEach, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { cardImageSource } from './card-image-loading'
import { collectImages } from './dataset-viewer'
import { resolveImage } from './image-setup'
import { detectEmbedded, embeddedSelection, embeddedUrl } from './lance-images'
import { lanceSource } from './lance-source'
import { loadLanceMedia } from '@/hooks/use-lance-media'

const signal = new AbortController().signal
const field = { name: 'image', id: 9 }
const column = { ...field, type: 'Binary', omitted: true, embedded: true, nullable: true }
const schema = { version: 3, total: 22, columns: [column] }
afterEach(() => vi.restoreAllMocks())

it('keeps absolute positions for binary-only cards without requesting or serializing bytes', async () => {
  const get = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: schema })
  const source = await lanceSource('x.lance/', 'data', '3', signal)
  const page = await source.readRows(20, 40)
  expect(get).toHaveBeenCalledTimes(1)
  expect(page.hasMore).toBe(false)
  expect(page.rows[1].image).toBeUndefined()
  expect(JSON.stringify(page.rows)).toBe('[{},{}]')
  expect(collectImages(page.rows[1], ['image']).items[0].path).toBe('21')
  expect(source.lance?.omitted).toEqual([])
})

it('pins thumbnail and original URLs to the same field, storage, row and dataset', () => {
  const base = {
    ok: true as const, prefix: 'a#b.lance',
    target: { name: 'a b', type: 'local' as const, valid: true, writeable: false },
    embedded: (row: number) => embeddedUrl('a#b.lance/', 'a b', 3, field.id, row),
  }
  const result = resolveImage(base, '21')
  if (!result.ok) throw new Error(result.reason)
  expect(result.url).toBe('/api/lance/a%23b.lance?storage=a+b&image_field=9&offset=21&version=3')
  expect(cardImageSource(result, 'a b', [], 300, 2).src).toBe(result.url + '&thumbnail=true')
  expect(embeddedUrl('part.lance', 's', undefined, 1, 0)).toMatch(/offset=0&physical=true$/)
  expect(resolveImage(base, 'https://example.org').ok).toBe(false)
})

it('bounds inference and accepts only schema fields from explicit links', async () => {
  const fields = Array.from({ length: 9 }, (_, id) => ({ id, name: 'img' + id }))
  const get = vi.spyOn(apiClient, 'head').mockResolvedValue({ status: 400 })
    .mockResolvedValueOnce({ status: 400 })
    .mockResolvedValueOnce({ status: 200, headers: { 'content-type': 'image/png' } })
  expect(await detectEmbedded(fields, 'a.lance', 's', 3, 99, signal)).toEqual(['img0'])
  expect(get).toHaveBeenCalledTimes(8)
  expect(embeddedSelection(fields, '["img6","unknown","img6"]')).toEqual([fields[6]])
  expect(embeddedSelection(fields, '[]', ['img1'])).toEqual([])
  expect(embeddedSelection(fields, 'oops')).toEqual([])
})

it('rejects external and non-Lance URLs before loading authenticated media', async () => {
  const get = vi.spyOn(apiClient, 'get')
  for (const path of ['https://example.org/api/lance/foo', '//example.org/test', '/api/proxy/foo']) {
    await expect(loadLanceMedia(path, signal)).rejects.toThrow()
  }
  expect(get).not.toHaveBeenCalled()
})
