// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { DefaultRowCard } from './DefaultRowCard'

it('hides only the requested field when automatic selection is collapsed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const names = Array.from({ length: 10 }, (_, i) => 'field' + i)
  const onChange = vi.fn()
  try {
    await act(async () => root.render(<DefaultRowCard index={0} onChange={onChange}
      row={Object.fromEntries(names.map(name => [name, 0]))}
      ctx={{ fileKey: 'demo.jsonl', storage: 'data', storageRoster: { status: 'loading' } }} />))
    expect(container.textContent).toContain('Show 2 more fields')
    const trigger = container.querySelector('[aria-label="Actions for field0"]')!
    await act(async () => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
    })
    const hide = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find(item => item.textContent === 'Hide field')!
    await act(async () => hide.click())
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ fields: names.slice(1) })
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
