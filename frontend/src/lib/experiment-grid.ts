import { downloadBlob } from './file-export'
import { imageValue } from './dataset-viewer'
import { fieldValue } from './nested-fields'
import { imagePaths } from './image-setup'

export type GridOptions = { row: string, column: string, image: string, group: string, page: number }
export type Cell = { field: string, path: string, index: number, source: string }

export function gridOptions(raw: string, names: string[], images: string[]): GridOptions {
  let input: unknown
  try { input = JSON.parse(raw) } catch { input = null }
  const [row, column, image, group, page] = Array.isArray(input) ? input : []
  return {
    row: names.includes(row) ? row : '',
    column: names.includes(column) ? column : '',
    image: images.includes(image) ? image : images[0],
    group: names.includes(group) ? group : '',
    page: Number.isSafeInteger(page) && page >= 0 ? page : 0,
  }
}

type Row = Record<string, unknown>
export function scalarAxes(rows: Row[], names: string[]) {
  return names.filter(name => name && rows.every(row => {
    const value = fieldValue(row, name, 1)
    return value == null || ['string', 'number', 'boolean', 'bigint'].includes(typeof value)
  }))
}

function axis(row: Row, key: string) {
  const value = fieldValue(row, key)
  if (value === undefined) return '(missing)'
  if (value === null) return 'null'
  if (typeof value === 'bigint') return String(value) + 'n'
  if (typeof value === 'number' && !Number.isFinite(value)) return String(value)
  return JSON.stringify(value)
}

// Each bucket retains all records, even with duplicate coordinates.
export function matrix(rows: Row[], start: number, fields: string[], options: GridOptions) {
  const groups = rows.map(row => options.group ? axis(row, options.group) : '')
  const labels = [...new Set(groups)]
  const page = Math.min(options.page, Math.max(0, labels.length - 1))
  const columns = new Set<string>()
  const table = new Map<string, Map<string, Cell[]>>()
  rows.forEach((row, i) => {
    if (groups[i] !== labels[page]) return
    const y = options.row ? axis(row, options.row) : '#' + (start + i)
    const line = table.get(y) ?? new Map<string, Cell[]>()
    table.set(y, line)
    for (const source of options.column ? [options.image] : fields) {
      const x = options.column ? axis(row, options.column) : source
      columns.add(x)
      const [path] = imagePaths(imageValue(row, source), 1)
      if (!path) continue
      const bucket = line.get(x) ?? []
      bucket.push({ field: '#' + (start + i) + ' · ' + source, index: 1, source, path })
      line.set(x, bucket)
    }
  })
  return { table, columns: [...columns], labels, page }
}

// Export only already decoded previews. No extra requests or full-resolution reads.
export function gridPng(table: HTMLTableElement) {
  const canvas = document.createElement('canvas')
  const size = 128
  canvas.width = table.rows[0].cells.length * size
  canvas.height = table.rows.length * size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#20252b'
  ctx.font = '13px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  Array.from(table.rows).forEach((row, y) => Array.from(row.cells).forEach((cell, x) => {
    const cx = (x + 0.5) * size
    const cy = (y + 0.5) * size
    if (cell.tagName === 'TH') {
      ctx.fillText(cell.title, cx, cy, size - 6)
      return
    }
    const tiles = cell.querySelectorAll('[data-grid-tile]')
    if (tiles.length > 1) throw new Error('Multiple records per cell. Choose a group or a different axis.')
    if (!tiles.length) return
    const img = cell.querySelector('img')
    if (!img?.complete || !img.naturalWidth) throw new Error('Scroll through the grid to load all images before exporting.')
    const scale = (size - 4) / Math.max(img.naturalWidth, img.naturalHeight)
    const w = img.naturalWidth * scale
    const h = img.naturalHeight * scale
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h)
  }))
  return new Promise<void>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob) return reject(new Error('Unable to encode the grid as PNG.'))
      try {
        downloadBlob(blob, 'experiment.png')
        resolve()
      } catch (error) {
        reject(error)
      }
    })
  })
}
