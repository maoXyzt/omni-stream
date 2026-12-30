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
