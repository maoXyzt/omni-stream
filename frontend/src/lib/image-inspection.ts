import { encodeKey } from './path'

export function folderLink(storage: string, key: string) {
  const parent = encodeKey(key.slice(0, key.lastIndexOf('/') + 1))
  return '/s/' + encodeURIComponent(storage) + '/' + (parent ? parent + '/' : '')
}

export function aspectRatio(w: number, h: number) {
  let a = w
  let b = h
  while (b) [a, b] = [b, a % b]
  return w / a + ':' + h / a
}

// Invert object-fit: contain and clockwise rotation. The bounding box
// already includes CSS pan and zoom. Ignore the letterbox margins.
export function imagePoint(rect: DOMRect, w: number, h: number, x: number, y: number, angle = 0) {
  const swap = angle === 90 || angle === 270
  const scale = Math.min(rect.width / (swap ? h : w), rect.height / (swap ? w : h))
  if (!w || !h || !scale) return
  const dx = (x - rect.left - rect.width / 2) / scale
  const dy = (y - rect.top - rect.height / 2) / scale
  const [u, v] = angle === 90 ? [dy, -dx] : angle === 180 ? [-dx, -dy] : angle === 270 ? [-dy, dx] : [dx, dy]
  const col = Math.floor(w / 2 + u)
  const row = Math.floor(h / 2 + v)
  if (col >= 0 && col < w && row >= 0 && row < h) return { col, row }
}

export async function copyPixels(image: HTMLImageElement) {
  const { naturalWidth: w, naturalHeight: h } = image
  if (!navigator.clipboard?.write || !window.ClipboardItem || !w || !h || w * h > 16_777_216) return false
  try {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const context = canvas.getContext('2d')
    if (!context) return false
    context.drawImage(image, 0, 0)
    const png = new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(), 'image/png'))
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    return true
  } catch {
    return false
  }
}
