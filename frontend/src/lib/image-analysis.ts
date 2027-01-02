import type { ImagePosition } from './dataset-viewer'

export interface Analysis {
  threshold: number
  inverse: boolean
  outline: boolean
  region?: ImagePosition
}

export const initialAnalysis: Analysis = { threshold: 16, inverse: false, outline: false }

export function readAnalysis(params: URLSearchParams, accept: (field: string, index: number) => boolean = () => false): { analysis?: Analysis } {
  try {
    const v = JSON.parse(params.get('pixels') ?? 'null')
    if (!Array.isArray(v)) return {}
    const [threshold, inverse, outline, field, index] = v
    if (!Number.isInteger(threshold) || threshold < 0 || threshold > 255) return {}
    const region = typeof field === 'string' && Number.isSafeInteger(index) && index > 0 && accept(field, index) ? { field, index } : undefined
    return { analysis: { threshold, inverse: inverse === true, outline: outline === true, ...(region && { region }) } }
  } catch { return {} }
}

export function writeAnalysis(params: URLSearchParams, analysis?: Analysis) {
  if (!analysis) return
  const { threshold, inverse, outline, region } = analysis
  params.set('pixels', JSON.stringify([threshold, inverse, outline, region?.field, region?.index]))
}

export function analysisSize(width: number, height: number) {
  if (!(width > 0 && height > 0)) throw new Error('No image pixels available.')
  const scale = Math.min(1, 2048 / Math.max(width, height), Math.sqrt(2_000_000 / (width * height)))
  return { w: Math.max(1, Math.floor(width * scale)), h: Math.max(1, Math.floor(height * scale)) }
}

export function percent(count: number, total: number) {
  return total ? (count * 100 / total).toFixed(1) + '%' : '—'
}

// A is the destination buffer. Compare premultiplied RGB over the black viewer
// background. An alpha-weighted luminance of 128 is the binary mask boundary.
export function analyzePixels(a: Uint8ClampedArray, b: Uint8ClampedArray | undefined, width: number,
  mask: Uint8ClampedArray | undefined, settings: Analysis, color: string, opacity: number) {
  const n = a.length / 4
  const maskOnly = !b
  const flag = new Uint8Array(n)
  let covered = 0
  let inside = 0
  let changed = 0
  if (mask) {
    for (let p = 0; p < n; p++) {
      const i = 4 * p
      const luma = (mask[i] * 2126 + mask[i + 1] * 7152 + mask[i + 2] * 722) * mask[i + 3] / 2550000
      if ((luma >= 128) !== settings.inverse) {
        flag[p] = 1
        covered++
      }
    }
  }
  const tint = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16))
  for (let p = 0; p < n; p++) {
    const i = p * 4
    const alpha = a[i + 3]
    const beta = b ? b[i + 3] : 0
    let delta = 0
    for (let c = 0; c < 3; c++) {
      const base = a[i + c] * alpha
      if (b) delta = Math.max(delta, Math.abs(base - b[i + c] * beta))
      a[i + c] = base / 255
    }
    a[i + 3] = 255
    const edge = flag[p] && (p < width || p >= n - width || p % width === 0 || p % width === width - 1 ||
      !flag[p - 1] || !flag[p + 1] || !flag[p - width] || !flag[p + width])
    if (!maskOnly && delta > settings.threshold * 255) {
      changed++
      inside += flag[p]
      // Yellow to red as the absolute channel difference grows.
      a[i] += (255 - a[i]) * opacity
      a[i + 1] += (255 - delta / 255 - a[i + 1]) * opacity
      a[i + 2] *= 1 - opacity
    }
    if (maskOnly ? (settings.outline ? edge : flag[p]) : edge) {
      const weight = maskOnly ? opacity : 1
      for (let c = 0; c < 3; c++) a[i + c] += (tint[c] - a[i + c]) * weight
    }
  }
  return { covered, changed, inside, total: n }
}
