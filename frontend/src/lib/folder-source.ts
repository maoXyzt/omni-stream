import { listFiles } from '@/api/storage'
import type { RowsSource } from './rows-source'
import { basenameOf } from './path'

let snapshot = 0
const maxFolders = 8
const maxPages = 2
const supported = /^([\s\S]*)\.(png|jpe?g|webp|avif|gif|bmp|svg|txt|json)$/i

// Keep the listing bounded even with repeated S3 tokens. Never fetch file bodies.
export async function folderSource(prefix: string, storage: string, signal: AbortSignal): Promise<RowsSource> {
  const folders = new Set<string>()
  const files = new Set<string>()
  let partial = false
  async function scan(dir: string) {
    let token: string | undefined
    for (let page = 0; page < maxPages; page++) {
      signal.throwIfAborted()
      const result = await listFiles(dir, token, storage, undefined, signal)
      for (const entry of result.entries) {
        if (!entry.key.startsWith(dir) || entry.is_symlink) continue
        const name = entry.key.slice(dir.length).replace(/\/$/, '')
        if (!name || name === '.' || name === '..' || name.includes('/')) continue
        if (entry.is_dir) {
          if (dir === prefix) folders.add(dir + name + '/')
        } else if (supported.test(name)) files.add(entry.key.slice(prefix.length))
      }
      if (!result.next_token) return
      token = result.next_token
    }
    partial = true
  }
  await scan(prefix)
  if (folders.size > maxFolders) partial = true
  for (const folder of [...folders].sort().slice(0, maxFolders)) await scan(folder)
  signal.throwIfAborted()
  const rows = new Map<string, Map<string, string[]>>()
  const images = new Set<string>()
  const text = new Set<string>()
  const stems = new Set([...files].map(path => path.slice(0, path.lastIndexOf('.'))))
  for (const path of [...files].sort()) {
    const [, stem, extension] = supported.exec(basenameOf(path))!
    const dir = path.slice(0, path.lastIndexOf('/') + 1)
    const suffix = /^(.+)_(mask|output|result)$/i.exec(stem)
    const paired = !dir && suffix && stems.has(suffix[1])
    const id = paired ? suffix[1] : stem
    const sidecar = /^(txt|json)$/i.test(extension)
    const name = dir ? 'folder:' + dir.slice(0, -1) : paired ? suffix[2].toLowerCase() : 'image'
    const field = sidecar ? 'file:' + name + '.' + extension.toLowerCase()
      : name
    if (sidecar) text.add(field)
    else images.add(field)
    const row = rows.get(id) ?? new Map<string, string[]>()
    const values = row.get(field) ?? []
    values.push('./' + path)
    row.set(field, values)
    rows.set(id, row)
  }
  if (!images.size) throw new Error('No supported images found in the scanned folders. Open a folder closer to the images.')
  const data = [...rows.keys()].sort().map(id => Object.fromEntries([
    ['id', id],
    ...Array.from(rows.get(id)!, ([field, paths]) => [field, paths.length === 1 ? paths[0] : paths]),
  ]))
  return {
    kind: 'folder',
    folder: { partial, images: [...images], snapshot: ++snapshot },
    columns: ['id', ...images, ...text].map(name => ({ name, type: 'string' })),
    totalRows: data.length,
    async readRows(start, end) {
      return { rows: data.slice(start, end), hasMore: end < data.length, totalRows: data.length }
    },
  }
}
