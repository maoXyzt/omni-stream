// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { TemplateTools } from './TemplateTools'
import { loadEntry, loadIndex } from '@/lib/template-gallery'

vi.mock('@/lib/template-gallery', async original => ({
  ...await original<typeof import('@/lib/template-gallery')>(), loadIndex: vi.fn(), loadEntry: vi.fn(),
}))

it('does not contact GitHub until requested and applies the mapped snapshot only after preview', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const client = new QueryClient()
  const apply = vi.fn()
  const summary = { name: 'Notes', fields: ['caption'], aliases: { caption: ['note'] } }
  vi.mocked(loadIndex).mockResolvedValue({ value: [{ path: 'general/notes.json', summary, version: '0123456789abcdef' }], stale: false })
  vi.mocked(loadEntry).mockResolvedValue({ value: summary, stale: false })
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
    expect(loadIndex).not.toHaveBeenCalled()
    await click('Browse online')
    expect(host.textContent).toContain('Recommended')
    expect(loadEntry).not.toHaveBeenCalled()
    await click('Preview')
    expect(host.textContent).toContain('Local content')
    expect(apply).not.toHaveBeenCalled()
    await click('Cancel')
    await click('Preview')
    expect(loadEntry).toHaveBeenCalledOnce()
    await click('Cancel')
    await click('Refresh')
    expect(loadIndex).toHaveBeenLastCalledWith(expect.anything(), true)
    await click('Back')
    await click('Browse online')
    expect(loadIndex).toHaveBeenCalledTimes(2)
    await click('Preview')
    await click('Apply template')
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ fields: ['note'] }))
  } finally {
    act(() => root.unmount())
    client.clear()
    vi.unstubAllGlobals()
  }
})
