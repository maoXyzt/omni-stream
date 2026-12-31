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
