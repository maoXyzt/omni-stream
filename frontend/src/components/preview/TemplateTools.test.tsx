// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TemplateTools } from './TemplateTools'

it('previews local data, lets users resolve ambiguous fields and applies only on confirmation', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const apply = vi.fn()
  try {
    await act(async () => root.render(<TemplateTools current={null} name="" storage="local" file="a.jsonl"
      columns={['note', 'text']} rows={[{ note: 'first', text: 'second' }]} ready apply={apply} />))
    const input = host.querySelector('input')!
    const content = { name: 'Example', fields: ['caption'], aliases: { caption: ['note', 'text'] } }
    Object.defineProperty(input, 'files', { value: [{ size: 100, text: async () => JSON.stringify(content) }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    const button = host.querySelector('button:last-child')!
    expect(button.hasAttribute('disabled')).toBe(true)
    const select = host.querySelector('select')!
    await act(async () => {
      select.value = 'text'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.textContent).toContain('second')
    expect(apply).not.toHaveBeenCalled()
    await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ fields: ['text'] }))
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
