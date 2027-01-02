// @vitest-environment jsdom
import { setLanguage } from '@/i18n'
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

it('searches beyond the option limit and inherits the current image locations', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const apply = vi.fn()
  const images = { fields: ['photo'], storage: 'media', root: '/base', overrides: [{ field: 'photo', root: '/custom' }] }
  const columns = ['photo', ...Array.from({ length: 2000 }, (_, i) => 'col' + i)]
  try {
    await act(async () => root.render(<TemplateTools current={{ layout: 'list', size: 'm', fields: null, rules: [], images }}
      storage="data" file="rows.jsonl" name="" columns={columns} rows={[{ col1999: 'hit' }]} ready
      storages={[{ name: 'media', type: 'local', valid: true, writeable: false }]} apply={apply} />))
    const input = host.querySelector('input[type=file]')!
    const content = { name: 'Image', images: ['photo'], fields: ['caption'] }
    Object.defineProperty(input, 'files', { value: [{ size: 100, text: async () => JSON.stringify(content) }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    const select = host.querySelector<HTMLSelectElement>('select[aria-label=caption]')!
    expect(select.options.length).toBeLessThan(55)
    const search = host.querySelector('input[aria-label="Search columns for caption"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '1999')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(select.options.length).toBe(2)
    await act(async () => {
      select.value = 'col1999'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(host.textContent).toContain('Custom locations')
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Apply template')?.click())
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ images, fields: ['col1999'] }))
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('inherits late folder settings without replacing a manually cleared image root', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const apply = vi.fn()
  const storages = ['data', 'media', 'other'].map(name => ({ name, type: 'local' as const, valid: true, writeable: false }))
  function render(storage?: string) {
    const images = storage ? { fields: ['photo'], storage, root: '/shared' } : null
    return act(async () => root.render(<TemplateTools current={{ layout: 'grid', size: 'm', fields: null, rules: [], images }}
      storage="data" file="rows.jsonl" name="" columns={['photo']} rows={[]} ready={!!storage}
      storages={storages} apply={apply} />))
  }
  try {
    await render()
    const input = host.querySelector('input[type=file]')!
    const file = { size: 100, text: async () => '{"name":"Gallery","images":["photo"]}' }
    Object.defineProperty(input, 'files', { value: [file] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await render('media')
    const path = host.querySelector<HTMLInputElement>('input[aria-label="Image root"]')!
    expect(path.value).toBe('/shared')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(path, '')
      path.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await render('other')
    await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Apply template')?.click())
    expect(apply).toHaveBeenCalledWith(expect.objectContaining({ images: { fields: ['photo'], storage: 'other', root: '' } }))
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('translates template validation failures again without reading the file twice', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const text = vi.fn(async () => '{}')
  try {
    await act(async () => root.render(<TemplateTools current={null} name="" storage="local" file="a.jsonl"
      columns={[]} rows={[]} ready apply={vi.fn()} />))
    const input = host.querySelector('input')!
    Object.defineProperty(input, 'files', { value: [{ size: 2, text }] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    expect(host.textContent).toContain('Expected a named template')
    act(() => setLanguage('zh-CN'))
    expect(host.textContent).toContain('模板必须包含名称')
    expect(text).toHaveBeenCalledTimes(1)
  } finally {
    act(() => root.unmount())
    setLanguage('auto')
    vi.unstubAllGlobals()
  }
})
