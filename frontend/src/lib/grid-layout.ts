import type { ViewMode } from '@/hooks/use-view-mode'

export const gridSizes = { Small: 132, Medium: 168, Large: 240 }
export type GridSize = keyof typeof gridSizes

export function validateGridSize(value: unknown): GridSize | null {
  return value === 'Small' || value === 'Medium' || value === 'Large' ? value : null
}

export function gridColumns(size: GridSize) {
  return `repeat(auto-fill, minmax(min(${gridSizes[size]}px, 100%), 1fr))`
}

export function validateTypeViews(value: unknown): Record<string, ViewMode> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const views: Record<string, ViewMode> = {}
  for (const [type, mode] of Object.entries(value)) {
    if (mode !== 'grid' && mode !== 'list') return null
    views[type] = mode
  }
  return views
}

// A type filter is transient. Never replace the underlying directory view.
export function resolveViewMode(
  base: ViewMode,
  type: string,
  preferences: Record<string, ViewMode>,
): ViewMode {
  return type && Object.hasOwn(preferences, type) ? preferences[type] : base
}

export type GridLayout = 'auto' | 'compact' | 'gallery'

export function validateGridLayout(value: unknown): GridLayout | null {
  return value === 'auto' || value === 'compact' || value === 'gallery' ? value : null
}

// In a mixed grid even a single square image stretches every tile in its row.
// Preserve the original sort order and keyboard geometry by using equal heights.
export function showGalleryTiles(layout: GridLayout, onlyImages: boolean) {
  return layout === 'gallery' || (layout === 'auto' && onlyImages)
}
