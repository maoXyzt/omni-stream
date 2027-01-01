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
    const retry = vi.fn()
    await act(async () => root.render(<TemplateTools current={null} name="" storage="local" file="a.jsonl"
      columns={[]} rows={[]} ready={false} pageFailure={{ message: 'Read failed', retry }} apply={apply} />))
    expect(host.textContent).toContain('Read failed')
    await act(async () => host.querySelector<HTMLButtonElement>('[role=alert] button')?.click())
    expect(retry).toHaveBeenCalledOnce()
    await act(async () => root.render(<TemplateTools current={null} name="" storage="local" file="a.jsonl"
      columns={['note', 'text']} rows={[{ note: 'first', text: 'second' }]} ready apply={apply} />))
    expect(select.value).toBe('text')
    expect(apply).not.toHaveBeenCalled()
    await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ fields: ['text'] }))
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('attaches the download link for activation and releases it even if the click fails', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const revoke = vi.fn()
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:template', revokeObjectURL: revoke })
  let connected = false
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    connected = this.isConnected
    throw new Error('Download blocked')
  })
  vi.useFakeTimers()
  try {
    const current = { layout: 'grid' as const, size: 'm' as const, images: null, fields: null, rules: [] }
    await act(async () => root.render(<TemplateTools current={current} name="Grid" storage="local" file="a.jsonl"
      columns={[]} rows={[]} ready apply={vi.fn()} />))
    await act(async () => host.querySelectorAll('button')[1].click())
    expect(connected).toBe(true)
    expect(document.querySelector('a[download]')).toBeNull()
    vi.advanceTimersByTime(1000)
    expect(revoke).toHaveBeenCalledWith('blob:template')
  } finally {
    act(() => root.unmount())
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
