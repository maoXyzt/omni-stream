// Only marked selectors expand. Existing literal column names (including dots)
// always take precedence. Escape delimiters inside each property independently.
export const nestedPrefix = '↳ '
const escapeKey = (key: string) => key.replaceAll('~', '~0').replaceAll('.', '~1').replaceAll('[', '~2')
const property = (part: string) => part.replaceAll('~2', '[').replaceAll('~1', '.').replaceAll('~0', '~')
const maxDepth = 8
type Row = Record<string, unknown>

export function isRecord(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date) && !(value instanceof Uint8Array)
}

export function fieldValue(row: Row, field: string, limit = 4096) {
  if (Object.hasOwn(row, field)) return row[field]
  if (!field.startsWith(nestedPrefix)) return
  const parts = field.slice(nestedPrefix.length).split('.')
  if (parts.length > maxDepth) return
  let values: unknown[] = [row]
  let expanded = false
  for (const [depth, part] of parts.entries()) {
    const many = part.endsWith('[]')
    const key = property(many ? part.slice(0, -2) : part)
    const next: unknown[] = []
    for (const value of values) {
      const child = isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined
      // After fan-out, a leaf can itself be an image array. Keep each
      // original slot in traversal order, including null entries.
      if (many || (expanded && depth === parts.length - 1 && Array.isArray(child))) {
        if (Array.isArray(child)) {
          for (const item of child) {
            next.push(item)
            if (next.length >= limit) break
          }
        }
      } else next.push(child)
      if (next.length >= limit) break
    }
    expanded ||= many
    values = next
  }
  return expanded ? values : values[0]
}

// Bound discovery on embeddings, deeply nested objects and wide records.
// Missing scalar slots are retained during evaluation for stable image indices.
export function nestedFields(rows: Row[]) {
  const names = new Set<string>()
  const literal = new Set(rows.flatMap(Object.keys))
  let budget = 5000
  function visit(value: unknown, parts: string[]) {
    if (parts.length >= maxDepth || !isRecord(value) || budget <= 0) return
    for (const key of Object.keys(value)) {
      if (--budget < 0 || names.size >= 300) return
      if (!key) continue
      const path = [...parts, escapeKey(key)]
      const field = nestedPrefix + path.join('.')
      const child = value[key]
      if (parts.length && !literal.has(field)) names.add(field)
      if (Array.isArray(child)) {
        path[path.length - 1] += '[]'
        for (const item of child.slice(0, 24)) visit(item, path)
      } else visit(child, path)
    }
  }
  for (const row of rows.slice(0, 20)) visit(row, [])
  return [...names]
}

export function projectionRoot(name: string, columns: Set<string>) {
  if (columns.has(name) || !name.startsWith(nestedPrefix)) return name
  return property(name.slice(nestedPrefix.length).split('.')[0].replace(/\[\]$/, ''))
}
