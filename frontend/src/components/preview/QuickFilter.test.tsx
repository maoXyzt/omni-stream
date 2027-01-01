// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import type { ParquetSource } from '@/lib/parquet'
import { scanMatches } from '@/lib/parquet-filter'
import { QuickFilter } from './QuickFilter'

vi.mock('@/lib/parquet-filter', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/parquet-filter')>(), scanMatches: vi.fn(),
}))

function Location() {
  return <output>{useLocation().search}</output>
}

afterEach(() => vi.unstubAllGlobals())

it('restores matching physical rows, shares a sample and clears only the filter', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  const client = new QueryClient()
  const visit = vi.fn()
  const condition = { field: 'id', op: '$eq', value: '7', start: 11, limit: 20 }
  const query = new URLSearchParams({ qf: JSON.stringify(condition), fields: '["id"]', row: '12' })
  const matches = Array.from({ length: 12 }, (_, i) => i + 11)
  const result = { matches, bytes: 50, requests: 1, groups: 1, bloom: 1, pages: 0, rowEnd: 30 }
  vi.mocked(scanMatches).mockResolvedValue(result)
  client.setQueryData(['parquet-filter', 'local', 'a.parquet', condition], result)
  const source = {
    kind: 'parquet' as const, columns: [{ name: 'id', type: 'INT32' }], totalRows: 40,
    parquet: {} as ParquetSource, readRows: vi.fn(),
  }
  const params = () => new URLSearchParams(host.querySelector('output')?.textContent ?? '')
  const click = (label: string) => act(async () => {
    const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === label)
    expect(button).toBeDefined()
    button?.click()
  })
  try {
    await act(async () => root.render(<QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/?' + query]}>
        <QuickFilter file="a.parquet" storage="local" source={source} visit={visit} />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>))
    expect(host.querySelector('strong')?.textContent).toContain('id = 7')
    await click('#15')
    expect(visit).toHaveBeenCalledWith(15)
    await click('Sample up to 10')
    expect(JSON.parse(params().get('qf') ?? '{}').seed).toBeGreaterThan(0)
    expect(scanMatches).not.toHaveBeenCalled()
    await click('Clear')
    expect(params().has('qf')).toBe(false)
    expect(params().get('fields')).toBe('["id"]')
    expect(params().get('row')).toBe('12')
  } finally {
    act(() => root.unmount())
    client.clear()
  }
})
