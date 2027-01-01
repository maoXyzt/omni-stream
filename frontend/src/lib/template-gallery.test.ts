import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadEntry, loadIndex, recommendations, previewEntry, TemplateChanged } from './template-gallery'
import { indexLimit, parseIndex } from './template-index'

const summary = { name: 'Gallery', images: ['image'], aliases: { image: ['photo'] } }
const entry = { path: 'general/gallery.json', version: createHash('sha256').update(JSON.stringify(summary)).digest('hex').slice(0, 16), summary }
const catalog = JSON.stringify([entry])
const signal = new AbortController().signal
const request = vi.fn<typeof fetch>()

beforeEach(() => {
  const cache = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => cache.get(k), setItem: (k: string, v: string) => cache.set(k, v) })
  vi.stubGlobal('fetch', request.mockReset())
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('fetches the public index and selected entry only, with no credentials or referrer', async () => {
  request.mockResolvedValueOnce(new Response(catalog)).mockResolvedValueOnce(new Response(JSON.stringify(summary)))
  const list = await loadIndex(signal)
  expect(recommendations(list.value, ['photo'], 'gal')[0].recommended).toBe(true)
  expect(recommendations(list.value, ['photo'], 'unknown')).toEqual([])
  expect(request).toHaveBeenCalledTimes(1)
  expect((await loadEntry(entry, signal)).value).toEqual(summary)
  const base = 'https://raw.githubusercontent.com/maoXyzt/omni-stream/main/templates/'
  expect(request.mock.calls.map(([url]) => url)).toEqual([base + 'index.json', base + entry.path + '?v=' + entry.version])
  for (const [, init] of request.mock.calls) {
    expect(init).toMatchObject({ credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' })
    expect(init?.headers).toBeUndefined()
  }
  await loadIndex(signal)
  await loadEntry(entry, signal)
  expect(request).toHaveBeenCalledTimes(2)
})

it('refreshes, falls back offline, and never substitutes a different version', async () => {
  vi.useFakeTimers()
  request.mockResolvedValueOnce(new Response(catalog)).mockResolvedValueOnce(new Response(JSON.stringify(summary)))
    .mockRejectedValue(new Error('offline'))
  await loadIndex(signal)
  await loadEntry(entry, signal)
  expect((await loadIndex(signal, true)).stale).toBe(true)
  vi.advanceTimersByTime(86400001)
  expect((await loadEntry(entry, signal)).stale).toBe(true)
  await expect(loadEntry({ ...entry, version: 'aaaaaaaaaaaaaaaa' }, signal)).rejects.toThrow('offline')
  await expect(loadIndex(AbortSignal.abort(), true)).rejects.toThrow()
})

it('rejects oversized streams, duplicate entries, unsafe paths and unsupported template settings', async () => {
  request.mockResolvedValueOnce(new Response('x'.repeat(indexLimit + 1)))
  await expect(loadIndex(signal)).rejects.toThrow('too large')
  expect(() => parseIndex(JSON.stringify([entry, entry]))).toThrow()
  for (const path of ['../other.json', 'https://invalid.test/x.json', 'x/a.json?foo', 'x/%2e.json']) {
    expect(() => parseIndex(JSON.stringify([{ ...entry, path }]))).toThrow()
  }
  request.mockResolvedValueOnce(new Response(JSON.stringify({ ...summary, rules: ['code'] })))
  await expect(loadEntry(entry, signal)).rejects.toThrow()
})

it('rejects a changed body with the same name before caching and refreshes only once', async () => {
  const changed = JSON.stringify({ ...summary, layout: 'grid' })
  const refresh = vi.fn(async () => [entry])
  request.mockResolvedValueOnce(new Response(changed)).mockResolvedValueOnce(new Response(changed))
  await expect(previewEntry(entry, signal, refresh)).rejects.toThrow(TemplateChanged)
  expect(refresh).toHaveBeenCalledOnce()
  expect(request).toHaveBeenCalledTimes(2)
  expect(localStorage.getItem('omni-stream:gallery:v1:' + entry.path)).toBeUndefined()
})

it('rejects inconsistent legacy cache entries and normalizes CRLF over HTTP without Web Crypto', async () => {
  vi.stubGlobal('crypto', undefined)
  const text = JSON.stringify(summary, null, 2)
  const version = createHash('sha256').update(text).digest('hex').slice(0, 16)
  localStorage.setItem('omni-stream:gallery:v1:' + entry.path, JSON.stringify({
    version, time: Date.now(), text: JSON.stringify({ ...summary, layout: 'grid' }),
  }))
  request.mockResolvedValueOnce(new Response(text.replaceAll('\n', '\r\n')))
  expect((await loadEntry({ ...entry, version }, signal)).value).toEqual(summary)
  expect(request).toHaveBeenCalledOnce()
})
