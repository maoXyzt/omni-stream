import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { DirectoryPager, FilterPageActions } from './DirectoryPager'

const props = {
  page: 1, total: null, count: 100, hasNext: true, loading: false, failed: false, onGoto: vi.fn(),
}

describe('directory pager', () => {
  it('signals an available next page without assuming a total from S3', () => {
    const html = renderToStaticMarkup(<DirectoryPager {...props} />)
    expect(html).toContain('More available')
    expect(html).toContain('Next ')
    expect(html).not.toContain('max=')
    expect(html).not.toContain('End of directory')
  })

  it('shows the known total and disables Next at the end', () => {
    const html = renderToStaticMarkup(<DirectoryPager {...props} page={2} total={2} hasNext={false} />)
    expect(html).toContain('End of directory')
    expect(html).toContain('/ 2')
    expect(html).toMatch(/aria-label="Next page"[^>]+disabled/)
  })

  it('keeps Previous enabled after a page failure without claiming EOF', () => {
    const html = renderToStaticMarkup(<DirectoryPager {...props} page={2} failed hasNext={false} />)
    expect(html).toContain('Page 2 unavailable')
    expect(html).toContain('aria-label="Previous page"')
    expect(html).not.toMatch(/aria-label="Previous page"[^>]+disabled/)
    expect(html).not.toContain('End of directory')
  })

  it('does not announce the previous count or end while the new page loads', () => {
    const html = renderToStaticMarkup(<DirectoryPager {...props} page={2} loading hasNext={false} />)
    expect(html).toContain('Loading page 2')
    expect(html).not.toContain('100 items')
    expect(html).not.toContain('End of directory')
    expect(html).toMatch(/aria-label="Previous page"[^>]+disabled/)
  })

  it('keeps navigation buttons focusable during a request without allowing tab entry', () => {
    const html = renderToStaticMarkup(<DirectoryPager {...props} page={2} loading />)
    const buttons = html.match(/<button[^>]*>/g) ?? []
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button).toContain('aria-disabled="true"')
      expect(button).toContain('tabindex="-1"')
      expect(button).not.toMatch(/\sdisabled=/)
    }
  })

  it('offers filtered navigation only when another page exists', () => {
    const render = (onNext?: () => void) => renderToStaticMarkup(
      <FilterPageActions loading={false} onClear={vi.fn()} onNext={onNext} />,
    )
    expect(render(vi.fn())).toContain('Next page with filters')
    expect(render()).not.toContain('Next page')
    expect(render()).toContain('Clear filters')
  })
})
