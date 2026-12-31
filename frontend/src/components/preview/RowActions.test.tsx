// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { copyText } from '@/lib/clipboard'
import { RowActions } from './RowActions'

vi.mock('@/lib/clipboard', () => ({ copyText: vi.fn() }))

it('acknowledges link and JSON copies on the specific row and clears feedback', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  const node = document.createElement('div')
  const root = createRoot(node)
  try {
    vi.mocked(copyText).mockResolvedValue(true)
    act(() => root.render(<RowActions index={2} row={{ id: 3 }} />))
    const status = node.querySelector('[role=status]')!
    const click = async (label: string) => act(async () => {
      node.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')!.click()
    })
    await click('Copy link to row 3')
    expect(status.textContent).toBe('Row link copied')
    await click('Copy row 3 JSON')
    expect(status.textContent).toBe('Row JSON copied')
    expect(copyText).toHaveBeenLastCalledWith(JSON.stringify({ id: 3 }, null, 2))
    act(() => { vi.advanceTimersByTime(1500) })
    expect(status.textContent).toBe('')
    await click('Copy link to row 3')
    expect(status.textContent).toBe('Row link copied')
    vi.mocked(copyText).mockResolvedValue(false)
    await click('Copy row 3 JSON')
    expect(status.textContent).toBe('')
  } finally {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})
