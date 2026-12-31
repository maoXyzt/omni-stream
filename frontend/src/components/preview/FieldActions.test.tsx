// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { FieldTree } from './FieldTree'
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

it('expands nested fields on demand and pages long arrays without loading URLs', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  try {
    await act(async () => root.render(<DefaultRowCard index={0}
      row={{ metadata: { items: [...Array(20).fill('item'), 'https://example.invalid/21.jpg'] } }}
      ctx={{ fileKey: 'demo.jsonl', storage: 'data', storageRoster: { status: 'loading' } }} />))
    const expand = [...container.querySelectorAll('button')].find(b => b.textContent === 'Expand')!
    act(() => expand.click())
    const details = container.querySelector('details')!
    expect(details.textContent).not.toContain('0 item')
    act(() => {
      details.open = true
      details.dispatchEvent(new Event('toggle'))
    })
    expect(details.textContent).toContain('19 item')
    expect(details.textContent).not.toContain('21.jpg')
    act(() => details.querySelector('button')!.click())
    expect(details.textContent).toContain('21.jpg')
    expect(container.querySelector('img')).toBeNull()
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('reuses the object keys across batches and refreshes them for a new record', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  const root = createRoot(container)
  const ownKeys = vi.fn(Reflect.ownKeys)
  const value = new Proxy<Record<string, number>>(Object.fromEntries(Array.from({ length: 21 }, (_, i) => ['field' + i, i])), { ownKeys })
  try {
    act(() => root.render(<FieldTree value={value} />))
    expect(container.textContent).not.toContain('field20')
    const calls = ownKeys.mock.calls.length
    act(() => container.querySelector('button')!.click())
    expect(container.textContent).toContain('field20')
    expect(ownKeys).toHaveBeenCalledTimes(calls)
    act(() => root.render(<FieldTree value={{ different: true }} />))
    expect(container.textContent).toContain('different')
    expect(container.textContent).not.toContain('field20')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
