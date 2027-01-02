// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { parseSimilar } from '@/lib/lance-similar'
import { SimilarRecords } from './SimilarRecords'

function Location() {
  return <output>{useLocation().search}</output>
}

it('submits the live reference when navigation changes the visible row', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    const render = (row: number) => act(async () => root.render(<MemoryRouter initialEntries={['/?version=5']}>
      <SimilarRecords row={row} vectors={[{ name: 'embedding', dimensions: 2 }]} />
      <Location />
    </MemoryRouter>))
    await render(3)
    await act(async () => host.querySelector('button')!.click())
    await render(9)
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('snapshot row 9')
    await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
    const params = new URLSearchParams(host.querySelector('output')!.textContent!)
    expect(parseSimilar(params.get('similar'))?.row).toBe(9)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
