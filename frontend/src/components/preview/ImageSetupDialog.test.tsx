// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ImageSetupDialog } from './ImageSetupDialog'

it('edits the repaired field independently, reorders it and drops deselected overrides', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const onApply = vi.fn()
  const storages = ['data', 'media'].map(name => ({ name, type: 'local' as const, valid: true, writeable: false }))
  const saved = {
    fields: ['input', 'output', 'mask'], root: '/photos/', storage: 'data',
    overrides: [{ field: 'output', root: '/out/' }, { field: 'mask', storage: 'media', root: '/masks/' }],
  }
  try {
    await act(async () => root.render(<ImageSetupDialog fileKey="train.jsonl" source="data"
      storages={storages} storageAlert={null} rows={[]} columns={[]} detected={[]} saved={saved}
      repair={{ field: 'mask', value: 'a.jpg' }} onApply={onApply} onClose={vi.fn()} />))
    const dialog = document.querySelector<HTMLElement>('[role=dialog]')!
    expect(dialog.textContent).toContain('media:/masks/a.jpg')
    const checkboxes = dialog.querySelectorAll<HTMLInputElement>('input[type=checkbox]')
    act(() => checkboxes[1].click())
    expect(dialog.textContent).toContain('media:/photos/a.jpg')
    act(() => dialog.querySelector<HTMLButtonElement>('[aria-label="Move mask up"]')!.click())
    function click(label: string) {
      const button = [...dialog.querySelectorAll('button')].find(b => b.textContent === label)!
      act(() => button.click())
    }
    click('output')
    click('Apply')
    expect(onApply).toHaveBeenCalledWith({
      ...saved, fields: ['input', 'mask'], overrides: [{ field: 'mask', storage: 'media' }],
    })
    expect(saved.overrides[1].root).toBe('/masks/')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})

it('uses a non-submitting button to select the field with an unavailable storage', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const ownKeys = vi.fn(Reflect.ownKeys)
  const rows = [new Proxy<Record<string, unknown>>({ photo: 'a.png' }, { ownKeys })]
  const saved = { fields: ['photo', 'mask'], root: '/', storage: 'data',
    overrides: [{ field: 'mask', storage: 'offline' }] }
  try {
    await act(async () => root.render(<ImageSetupDialog fileKey="train.jsonl" source="data"
      storages={[{ name: 'data', type: 'local', valid: true, writeable: false }]}
      storageAlert={null} rows={rows} columns={[]} detected={[]} saved={saved}
      repair={{}} onApply={vi.fn()} onClose={vi.fn()} />))
    const settings = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Field settings'))!
    expect(settings.getAttribute('aria-expanded')).toBe('false')
    act(() => settings.click())
    expect(document.body.textContent).toContain('Custom storage')
    const picker = document.querySelector<HTMLSelectElement>('[aria-label="Preview field"]')!
    function select(name: string) {
      act(() => { picker.value = name; picker.dispatchEvent(new Event('change', { bubbles: true })) })
    }
    select('mask')
    act(() => settings.click())
    select('photo')
    expect(settings.getAttribute('aria-expanded')).toBe('true')
    expect(ownKeys).toHaveBeenCalledOnce()
    const repair = document.querySelector<HTMLButtonElement>('[role=alert] button')!
    expect(repair.type).toBe('button')
    act(() => repair.click())
    expect(settings.getAttribute('aria-expanded')).toBe('true')
    expect(document.querySelector<HTMLSelectElement>('[aria-label="Preview field"]')!.value).toBe('mask')
    act(() => document.querySelector<HTMLInputElement>('input[type=checkbox]')!.click())
    expect(settings.getAttribute('aria-expanded')).toBe('true')
  } finally {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  }
})
