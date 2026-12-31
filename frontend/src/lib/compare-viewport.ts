// Offsets are fractions of one panel. Equal transforms on equally sized
// panels keep corresponding regions aligned when the dialog resizes.
export interface Viewport {
  zoom: number
  x: number
  y: number
}

export const fit: Viewport = { zoom: 1, x: 0, y: 0 }

function clamp(value: number, limit: number) {
  return Math.max(-limit, Math.min(limit, value))
}

export function pan(view: Viewport, dx: number, dy: number): Viewport {
  if (view.zoom === 1) return fit
  const limit = (view.zoom - 1) / 2
  return { zoom: view.zoom, x: clamp(view.x + dx, limit), y: clamp(view.y + dy, limit) }
}

// Keep the point under the pointer stationary while zooming.
export function zoomAt(view: Viewport, factor: number, x = 0, y = 0): Viewport {
  const zoom = Math.max(1, Math.min(16, view.zoom * factor))
  const shift = 1 - zoom / view.zoom
  return pan({ ...view, zoom }, (x - view.x) * shift, (y - view.y) * shift)
}
