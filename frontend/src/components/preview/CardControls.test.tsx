// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { defaultView } from '@/lib/card-view'
import { CardControls } from './CardControls'

it.each(['Apply', 'Cancel'])('previews fields without changing the link before %s', async action => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const preview = vi.fn()
  const change = vi.fn()
  try {
    await act(async () => root.render(<CardControls names={['score', 'caption']} custom={false}
      view={defaultView} onChange={change} preview={preview} />))
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-haspopup=dialog]')!.click())
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Pin score to header"]')!.click())
    act(() => dialog.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[1].click())
    const layout = dialog.querySelector('select')!
    act(() => {
      layout.value = 'grid'
      layout.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const draft = { ...defaultView, layout: 'grid', pins: ['score'], fields: ['caption'] }
    expect(preview).toHaveBeenLastCalledWith(draft)
    expect(change).not.toHaveBeenCalled()
    await act(async () => [...dialog.querySelectorAll('button')].find(b => b.textContent === action)!.click())
    expect(preview).toHaveBeenLastCalledWith(null)
    if (action === 'Apply') expect(change).toHaveBeenCalledWith(draft)
    else expect(change).not.toHaveBeenCalled()
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
