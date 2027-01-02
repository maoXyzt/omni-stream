// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setLanguage, useTr } from '@/i18n'
import { DataTable } from './DataTable'

it('preserves sorting and an expanded unnamed cell when its display label changes', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const rows = [{ '': 'z'.repeat(80) }, { '': 'a'.repeat(80) }]
  function Table() {
    const tr = useTr()
    return <TooltipProvider>
      <DataTable columns={[{ name: '', type: 'string' }]} rows={rows}
        unnamed={tr('Unnamed column #{0}', 4)} pageIndex={0} pageSize={10} loading={false} />
    </TooltipProvider>
  }

  try {
    act(() => root.render(<Table />))
    const sort = host.querySelector<HTMLButtonElement>('thead button')!
    expect(sort.textContent).toContain('Unnamed column #4')
    expect(sort.getAttribute('aria-label')).toBe('Sort by Unnamed column #4')
    act(() => sort.click())
    expect(sort.getAttribute('aria-label')).toContain('Sorted ascending by Unnamed column #4')
    act(() => host.querySelector<HTMLElement>('tbody [role=button]')!.click())
    const dialog = document.querySelector('[role=dialog]')!
    expect(dialog.textContent).toContain('Unnamed column #4')
    expect(dialog.textContent).toContain(rows[1][''])
    act(() => setLanguage('zh-CN'))
    expect(sort.textContent).toContain('未命名列 #4')
    expect(sort.getAttribute('aria-label')).toContain('已按 未命名列 #4 升序排列')
    expect(dialog.textContent).toContain('未命名列 #4')
    expect(dialog.textContent).toContain(rows[1][''])
    expect(host.querySelector('tbody tr')?.textContent).toContain(rows[1][''])
  } finally {
    act(() => root.unmount())
    setLanguage('auto')
    host.remove()
    vi.unstubAllGlobals()
  }
})
