// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { parseConditions } from '@/lib/lance-filter'
import { LanceFilter } from './LanceFilter'

function Location() {
  return <output>{useLocation().search}</output>
}

it('chooses the field by name even if the options are reordered', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<MemoryRouter initialEntries={['/?version=5&layout=grid']}>
      <LanceFilter raw={null} columns={[{ name: 'score', type: 'Int32' }, { name: 'valid', type: 'Boolean' }]} />
      <Location />
    </MemoryRouter>))
    await act(async () => host.querySelector('button')!.click())
    const field = document.querySelector<HTMLSelectElement>('select[aria-label="Filter column"]')!
    field.prepend(field.options[1])
    field.value = 'valid'
    await act(async () => { field.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
    const params = new URLSearchParams(host.querySelector('output')!.textContent!)
    expect(parseConditions(params.get('lf'))).toEqual([{ field: 'valid', op: 'eq', value: 'true' }])
    expect(params.get('version')).toBe('5')
    expect(params.get('layout')).toBe('grid')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
