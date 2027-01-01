// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { CardShortcuts } from './CardShortcuts'

it('uses sample order, stays inside the sequence and respects editors and dialogs', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const visit = vi.fn()
  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  const input = document.createElement('input')
  document.body.append(input)
  function key(key: string, element: HTMLElement = document.body) {
    element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  }
  try {
    act(() => root.render(<CardShortcuts current={11} start={1} length={20} more sequence={[11, 42]} visit={visit} />))
    key('k')
    key('j', input)
    document.body.addEventListener('keydown', event => event.preventDefault(), { once: true })
    key('j')
    document.body.append(dialog)
    key('j')
    dialog.remove()
    expect(visit).not.toHaveBeenCalled()
    key('j')
    expect(visit).toHaveBeenCalledExactlyOnceWith(42)
  } finally {
    act(() => root.unmount())
    input.remove()
    dialog.remove()
    vi.unstubAllGlobals()
  }
})

it('allows navigation after dialog focus returns to a button and preserves native Enter', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const visit = vi.fn()
  const open = vi.fn()
  try {
    act(() => root.render(<>
      <CardShortcuts current={2} start={1} length={5} more={false} visit={visit} />
      <article id="dataset-row-2">
        <button id="raw">Raw JSON</button>
        <button data-card-action="focus" onClick={open}>Focus</button>
      </article>
    </>))
    const raw = container.querySelector<HTMLButtonElement>('#raw')!
    raw.focus()
    for (const key of ['j', 'k', 'Enter']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      raw.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(key !== 'Enter')
    }
    expect(visit.mock.calls).toEqual([[3], [1]])
    expect(open).not.toHaveBeenCalled()
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
  }
})
