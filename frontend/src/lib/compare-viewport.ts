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

export function pan(view: Viewport, dx: number, dy: number, extent: Extent | Extent[] = unit): Viewport {
  if (view.actual) {
    const limit = (size: number) => Math.max(0, (size * view.zoom - 1) / 2)
    const x = view.x + dx
    const y = view.y + dy
    // Project onto the nearest valid panel, never the bounding box of
    // the union (which includes empty corners for opposing aspect ratios).
    let best = { ...view, x: 0, y: 0 }
    let distance = Infinity
    for (const size of Array.isArray(extent) ? extent : [extent]) {
      const px = clamp(x, limit(size.w))
      const py = clamp(y, limit(size.h))
      const delta = Math.hypot(px - x, py - y)
      if (delta < distance) {
        best = { ...view, x: px, y: py }
        distance = delta
      }
    }
    return best
  }
  if (view.zoom === 1) return fit
  const limit = (view.zoom - 1) / 2
  return { zoom: view.zoom, x: clamp(view.x + dx, limit), y: clamp(view.y + dy, limit) }
}

// Keep the point under the pointer stationary while zooming.
export function zoomAt(view: Viewport, factor: number, x = 0, y = 0, extent: Extent | Extent[] = unit): Viewport {
  view = pan(view, 0, 0, extent)
  const zoom = Math.max(view.actual ? 0.05 : 1, Math.min(16, view.zoom * factor))
  const shift = 1 - zoom / view.zoom
  return pan({ ...view, zoom }, (x - view.x) * shift, (y - view.y) * shift, extent)
}
