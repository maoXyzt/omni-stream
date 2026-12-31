// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { parseViews, snapshotOf, viewsKey } from '@/lib/view-presets'
import { useViewPresets } from './use-view-presets'

function Library() {
  const { write, error } = useViewPresets()
  const snapshot = snapshotOf(new URLSearchParams('layout=grid'))!
  return <button onClick={() => write([{ name: 'New', folders: [], snapshot }])}>{error}</button>
}

afterEach(() => {
  localStorage.removeItem(viewsKey)
  vi.unstubAllGlobals()
})

it.each(['{', '{}'])('recovers from malformed storage (%s) without overwriting another tab', raw => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.setItem(viewsKey, raw)
  const container = document.createElement('div')
  const root = createRoot(container)
  act(() => root.render(<Library />))
  const button = container.querySelector('button')!
  expect(button.textContent).toContain('damaged')
  localStorage.setItem(viewsKey, raw + ' ')
  act(() => button.click())
  expect(localStorage.getItem(viewsKey)).toBe(raw + ' ')
  act(() => button.click())
  expect(parseViews(localStorage.getItem(viewsKey))[0].name).toBe('New')
  expect(button.textContent).toBe('')
  act(() => root.unmount())
})
