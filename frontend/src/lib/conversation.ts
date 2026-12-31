import { isRecord, nestedPrefix } from './nested-fields'
import { cellValueToPath } from './rows-paths'

type Part = { text: string } | { image: string; property: string }
export interface Turn {
  role: string
  parts: Part[]
  source: string
}

function parts(content: unknown): Part[] {
  if (typeof content === 'string') return [{ text: content }]
  if (!Array.isArray(content)) return []
  const result: Part[] = []
  for (const part of content) {
    if (typeof part === 'string') result.push({ text: part })
    if (!isRecord(part)) continue
    if (typeof part.text === 'string') result.push({ text: part.text })
    for (const property of ['image_url', 'image']) {
      const image = cellValueToPath(part[property])
      if (image) result.push({ image, property })
    }
  }
  return result
}

function turns(row: Record<string, unknown>, field: string, fallback = 'assistant'): Turn[] {
  const value = row[field]
  if (typeof value === 'string') return [{ role: fallback, parts: parts(value), source: field }]
  const messages = Array.isArray(value) ? value : [value]
  const result: Turn[] = []
  for (const item of messages) {
    if (!isRecord(item)) continue
    const raw = item.role ?? item.from
    const role = typeof raw === 'string' ? raw.toLowerCase() : fallback
    const key = item.content == null ? 'value' : 'content'
    const content = parts(item[key])
    if (content.length) result.push({
      role: role === 'human' ? 'user' : role === 'gpt' ? 'assistant' : role,
      parts: content,
      source: nestedPrefix + field + (Array.isArray(value) ? '[].' : '.') + key + '[].',
    })
  }
  return result
}

export function conversation(row: Record<string, unknown>) {
  const history = turns(row, 'messages')
  if (!history.length) history.push(...turns(row, 'conversations'))
  if (!history.length) {
    history.push(...turns(row, 'system', 'system'), ...turns(row, 'prompt', 'user'), ...turns(row, 'response'))
  }
  const chosen = turns(row, 'chosen')
  const rejected = turns(row, 'rejected')
  return { history, chosen, rejected, found: !!(history.length || chosen.length || rejected.length) }
}
