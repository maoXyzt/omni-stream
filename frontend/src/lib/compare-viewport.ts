// Offsets are fractions of one panel. Equal transforms on equally sized
// panels keep corresponding regions aligned when the dialog resizes.
export interface Viewport {
  actual?: boolean
  zoom: number
  x: number
  y: number
}

export const fit: Viewport = { zoom: 1, x: 0, y: 0 }

function clamp(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value))
}

export interface Extent {
  w: number
  h: number
}

export const unit: Extent = { w: 1, h: 1 }

export function pan(view: Viewport, dx: number, dy: number, extent = unit): Viewport {
  if (view.actual) {
    const limit = (size: number) => Math.max(0, (size * view.zoom - 1) / 2)
    return { ...view, x: clamp(view.x + dx, limit(extent.w)), y: clamp(view.y + dy, limit(extent.h)) }
  }
  if (view.zoom === 1) return fit
  const limit = (view.zoom - 1) / 2
  return { zoom: view.zoom, x: clamp(view.x + dx, limit), y: clamp(view.y + dy, limit) }
}

// Keep the point under the pointer stationary while zooming.
export function zoomAt(view: Viewport, factor: number, x = 0, y = 0, extent = unit): Viewport {
  const zoom = Math.max(view.actual ? 0.05 : 1, Math.min(16, view.zoom * factor))
  const shift = 1 - zoom / view.zoom
  return pan({ ...view, zoom }, (x - view.x) * shift, (y - view.y) * shift, extent)
}
