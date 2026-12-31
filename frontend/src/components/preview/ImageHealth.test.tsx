// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { ImageHealth } from './ImageHealth'

it('aborts a superseded run and ignores its late result', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  let finish!: () => void
  const head = vi.spyOn(apiClient, 'head').mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 404 } as Awaited<ReturnType<typeof apiClient.head>>)
  })).mockResolvedValue({ status: 200 })
  const images = { fields: ['photo'], baseFor: () => ({ ok: true as const, prefix: '',
    target: { name: 'media', type: 'local' as const, valid: true, writeable: false } }), onRepair: vi.fn() }
  try {
    act(() => root.render(<ImageHealth images={images} rows={[{ photo: 'a.png' }]} pageStart={1}
      source={{ kind: 'jsonl', columns: [], totalRows: 1, readRows: vi.fn() }} sample={[1]} visit={vi.fn()} />))
    const [page, sample] = container.querySelectorAll('button')
    await act(async () => { page.click(); sample.click() })
    expect(head.mock.calls[0][1]?.signal?.aborted).toBe(true)
    await act(async () => finish())
    expect(container.textContent).toContain('1/1 accessible')
    expect(container.textContent).not.toContain('Not found')
  } finally {
    act(() => root.unmount())
    head.mockRestore()
    vi.unstubAllGlobals()
  }
})
