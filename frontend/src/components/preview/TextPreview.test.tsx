// @vitest-environment jsdom
import { setLanguage } from '@/i18n'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { apiClient, ApiError } from '@/api/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TextPreview } from './TextPreview'

vi.mock('@/components/TokenPrompt', () => ({
  TokenPrompt: ({ onSubmit }: { onSubmit: () => void }) => <button onClick={onSubmit}>Authenticate</button>,
}))

vi.mock('@/hooks/use-storage', () => ({
  useServerInfo: () => ({ data: { sql_enabled: true } }),
  useStorages: () => ({ data: { storages: [] } }),
}))

it('offers a full scan for a schema failure and asks before overwriting on retry', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const client = new QueryClient()
  const router = createMemoryRouter([{ path: '/', element: <TextPreview fileKey="x.jsonl" storage="data" src="/x" /> }])
  const post = vi.spyOn(apiClient, 'post')
    .mockResolvedValueOnce({ data: { job_id: 'first' } })
    .mockRejectedValueOnce(new ApiError(409, 'Conflict'))
    .mockRejectedValueOnce(new ApiError(401, 'Unauthorized'))
    .mockResolvedValueOnce({ data: { job_id: 'second' } })
  vi.spyOn(apiClient, 'get').mockImplementation(async url => ({
    data: url === '/x' ? '{}\n' : { state: 'failed', summary: 'Failed', retry_full_scan: url.endsWith('/first') },
    headers: {}, status: 200,
  }) as Awaited<ReturnType<typeof apiClient.get>>)
  const button = (name: string) => [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === name)
  async function click(name: string) {
    await vi.waitFor(async () => {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
      expect(button(name)).toBeTruthy()
    })
    await act(async () => button(name)!.click())
  }
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <TooltipProvider><RouterProvider router={router} /></TooltipProvider>
    </QueryClientProvider>))
    await click('JSONL → Parquet')
    await act(() => setLanguage('zh-CN'))
    await click('使用全量扫描重试')
    expect(button('覆盖')).toBeTruthy()
    await act(() => setLanguage('en'))
    expect(post).toHaveBeenNthCalledWith(1, '/api/convert', { storage: 'data', key: 'x.jsonl', overwrite: false })
    expect(post).toHaveBeenNthCalledWith(2, '/api/convert', { storage: 'data', key: 'x.jsonl', overwrite: false, full_scan: true })
    await click('Overwrite')
    expect(post).toHaveBeenNthCalledWith(3, '/api/convert', { storage: 'data', key: 'x.jsonl', overwrite: true, full_scan: true })
    await click('Authenticate')
    expect(post).toHaveBeenNthCalledWith(4, '/api/convert', { storage: 'data', key: 'x.jsonl', overwrite: true, full_scan: true })
    await click('Close')
    expect(post).toHaveBeenCalledTimes(4)
  } finally {
    act(() => root.unmount())
    setLanguage('auto')
    host.remove()
    router.dispose()
    client.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
