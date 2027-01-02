// @vitest-environment jsdom
import { setLanguage } from '@/i18n'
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
    await act(() => setLanguage('zh-CN'))
    expect(dialog.textContent).toContain('显示字段')
    expect(layout.value).toBe('grid')
    expect(layout.selectedOptions[0].text).toBe('网格')
    expect(dialog.querySelector('[aria-label="将 score 固定到顶部"]')).toBeTruthy()
    expect(change).not.toHaveBeenCalled()
    await act(() => setLanguage('en'))
    const draft = { ...defaultView, layout: 'grid', pins: ['score'], fields: ['caption'] }
    expect(preview).toHaveBeenLastCalledWith(draft)
    expect(change).not.toHaveBeenCalled()
    await act(async () => [...dialog.querySelectorAll('button')].find(b => b.textContent === action)!.click())
    expect(preview).toHaveBeenLastCalledWith(null)
    if (action === 'Apply') expect(change).toHaveBeenCalledWith(draft)
    else expect(change).not.toHaveBeenCalled()
  } finally {
    act(() => root.unmount())
    setLanguage("en")
    vi.unstubAllGlobals()
  }
})

it('profiles loaded values and applies nested fields only on confirmation', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const change = vi.fn()
  try {
    const rows = [{ a: 0, meta: { id: false }, list: [] }, { a: null }, { a: '' }, {}, { a: 'x'.repeat(500) }]
    await act(async () => root.render(<CardControls names={['a', 'meta', 'list', '↳ literal[].id']} nested={['↳ meta.id', '↳ list[].id']}
      rows={rows} custom={false} view={{ ...defaultView, fields: ['a'] }} onChange={change} />))
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-haspopup=dialog]')!.click())
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!
    const click = (name: string) => act(async () => [...dialog.querySelectorAll('button')].find(b => b.textContent === name)!.click())
    await click('Schema')
    const section = dialog.querySelector('section[aria-label="Dataset schema"]')!
    expect(section.textContent).toContain('3/5')
    expect(section.textContent).toContain('number 1 · string 2 · null 1 · missing 1')
    expect(section.textContent).toContain('boolean 1 · missing 4')
    expect(section.textContent).not.toContain('list[].id')
    expect(section.textContent).toContain('array 1 · missing 4')
    expect(section.querySelector('[aria-label="↳ literal[].id"]')?.closest('label')?.textContent).toContain('missing 5')
    expect(section.querySelector('code')!.textContent).toBe('0')
    await act(async () => section.querySelector<HTMLInputElement>('[aria-label="↳ meta.id"]')!.click())
    expect(change).not.toHaveBeenCalled()
    await click('Apply')
    expect(change).toHaveBeenCalledWith(expect.objectContaining({ fields: ['a', '↳ meta.id'] }))
  } finally {
    act(() => root.unmount())
    setLanguage("en")
    vi.unstubAllGlobals()
  }
})

it('distinguishes loading, failure with retry, and empty schema without closing Fields', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const retry = vi.fn()
  const render = (rows: Record<string, unknown>[] | null, failed = false) => act(async () =>
    root.render(<CardControls names={[]} rows={rows} custom={false} view={defaultView} onChange={vi.fn()}
      pageFailure={failed ? { message: 'Read failed', retry } : undefined} />))
  try {
    await render(null)
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-haspopup=dialog]')!.click())
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!
    await act(async () => [...dialog.querySelectorAll('button')].find(b => b.textContent === 'Schema')!.click())
    expect(dialog.querySelector('[aria-label="Loading schema"] [data-slot=skeleton]')).toBeTruthy()
    await render(null, true)
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('Read failed')
    await act(async () => dialog.querySelector<HTMLButtonElement>('[role=alert] button')!.click())
    expect(retry).toHaveBeenCalledOnce()
    await render([])
    expect(dialog.textContent).toContain('No records to inspect')
  } finally {
    act(() => root.unmount())
    setLanguage("en")
    vi.unstubAllGlobals()
  }
})
