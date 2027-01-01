// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { TemplateTools } from './TemplateTools'
import { createHash } from 'node:crypto'

it('does not contact GitHub until requested and applies the mapped snapshot only after preview', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const client = new QueryClient()
  const apply = vi.fn()
  const summary = { name: 'Notes', fields: ['caption'], aliases: { caption: ['note'] } }
  const text = JSON.stringify(summary)
  const version = createHash('sha256').update(text).digest('hex').slice(0, 16)
  const path = 'general/notes.json'
  const index = (version: string) => new Response(JSON.stringify([{ path, summary, version }]))
  const fetch = vi.fn()
    .mockResolvedValueOnce(index('0123456789abcdef'))
    .mockResolvedValueOnce(new Response(text))
    .mockResolvedValueOnce(index(version))
    .mockResolvedValueOnce(new Response(text))
    .mockResolvedValueOnce(index(version))
  vi.stubGlobal('fetch', fetch)
  localStorage.clear()
  async function click(label: string) {
    const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes(label))
    expect(button).toBeDefined()
    await act(async () => button?.click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
  }
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <TemplateTools storage="local" file="samples.jsonl" columns={['note']} name="" current={null}
        ready rows={[{ note: 'Local content' }]} apply={apply} />
    </QueryClientProvider>))
    expect(fetch).not.toHaveBeenCalled()
    await click('Browse online')
    expect(host.textContent).toContain('Recommended')
    expect(fetch).toHaveBeenCalledOnce()
    await click('Preview')
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
      expect(host.textContent).toContain('Local content')
    })
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(fetch.mock.calls[3][0]).toContain('?v=' + version)
    expect(client.getQueryData(['online-template', path, '0123456789abcdef'])).toBeUndefined()
    expect(host.textContent).not.toContain('Refresh')
    expect(host.querySelector('article')).toBeTruthy()
    expect(host.querySelector('[id^=dataset-row-]')).toBeNull()
    expect(apply).not.toHaveBeenCalled()
    await click('Cancel')
    await click('Preview')
    expect(fetch).toHaveBeenCalledTimes(4)
    await click('Cancel')
    await click('Refresh')
    expect(fetch.mock.calls[4][0]).toContain('index.json')
    await click('Back')
    await click('Browse online')
    expect(fetch).toHaveBeenCalledTimes(5)
    await click('Preview')
    await click('Apply template')
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ fields: ['note'] }))
  } finally {
    act(() => root.unmount())
    client.clear()
    localStorage.clear()
    vi.unstubAllGlobals()
  }
})
