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

it('links each Raw JSON trigger to its open dialog and restores focus to that row', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const node = document.body.appendChild(document.createElement('div'))
  const root = createRoot(node)
  try {
    act(() => root.render(<>
      <RowActions index={0} row={{ id: 1 }} />
      <RowActions index={1} row={{ id: 2 }} />
    </>))
    const triggers = node.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="dialog"]')
    expect(triggers).toHaveLength(2)
    const ids = new Set<string>()
    for (const trigger of triggers) {
      await act(async () => trigger.click())
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
      expect(dialog.id).toBeTruthy()
      expect(trigger.getAttribute('aria-controls')).toBe(dialog.id)
      ids.add(dialog.id)
      await act(async () => {
        dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      await vi.waitFor(() => expect(document.activeElement).toBe(trigger))
    }
    expect(ids.size).toBe(2)
  } finally {
    act(() => root.unmount())
    node.remove()
    vi.unstubAllGlobals()
  }
})
