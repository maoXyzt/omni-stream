import { describe, expect, it } from 'vitest'

import { resolveViewMode, validateGridSize, validateTypeViews } from './grid-layout'

describe('grid preferences', () => {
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
