import { describe, expect, it } from 'vitest'

import { resolveViewMode, showGalleryTiles, validateGridLayout, validateGridSize, validateTypeViews } from './grid-layout'

describe('grid preferences', () => {
  it('keeps mixed rows compact unless gallery is explicitly selected', () => {
    expect(showGalleryTiles('auto', false)).toBe(false)
    expect(showGalleryTiles('auto', true)).toBe(true)
    expect(showGalleryTiles('gallery', false)).toBe(true)
    expect(showGalleryTiles('compact', true)).toBe(false)
    expect(validateGridLayout('unknown')).toBeNull()
  })

  it('uses the selected type only until the filter is cleared', () => {
    const views = { Image: 'grid', Text: 'list' } as const
    expect(resolveViewMode('list', 'Image', views)).toBe('grid')
    expect(resolveViewMode('grid', 'Text', views)).toBe('list')
    expect(resolveViewMode('list', '', views)).toBe('list')
    expect(resolveViewMode('grid', 'CSV', views)).toBe('grid')
    expect(resolveViewMode('grid', 'constructor', views)).toBe('grid')
  })

  it('rejects malformed stored views', () => {
    expect(validateTypeViews({ Image: 'grid' })).toEqual({ Image: 'grid' })
    expect(validateTypeViews({ Image: 'gallery' })).toBeNull()
    expect(validateTypeViews(['grid'])).toBeNull()
    expect(validateTypeViews(null)).toBeNull()
  })

  it('accepts only supported thumbnail sizes', () => {
    expect(validateGridSize('Large')).toBe('Large')
    expect(validateGridSize('400px')).toBeNull()
    expect(validateGridSize('constructor')).toBeNull()
  })
})
