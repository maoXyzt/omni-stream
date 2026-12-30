import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { GridSkeleton } from './FileGrid'

it('reserves square thumbnails only for explicit gallery mode while loading', () => {
  for (const layout of ['compact', 'auto'] as const) {
    const html = renderToStaticMarkup(<GridSkeleton size="Large" layout={layout} />)
    expect(html).toContain('h-16')
    expect(html).not.toContain('aspect-square')
  }
  expect(renderToStaticMarkup(<GridSkeleton size="Large" layout="gallery" />)).toContain('aspect-square')
})
