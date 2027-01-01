import { parseTemplate, type ViewTemplate } from './view-template.ts'

export const indexLimit = 128 * 1024
export const templatePath = /^[a-z0-9-]+\/[a-z0-9-]+\.json$/
export interface Entry {
  path: string
  version: string
  summary: ViewTemplate
}

export function summarize(t: ViewTemplate) {
  return {
    name: t.name, description: t.description, layout: t.layout,
    fields: t.fields, images: t.images, pins: t.pins, aliases: t.aliases,
  }
}

export function parseIndex(raw: string): Entry[] {
  if (new TextEncoder().encode(raw).length > indexLimit) throw new Error('Catalog too large.')
  const items: unknown = JSON.parse(raw)
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) throw new Error('Invalid catalog.')
  const paths = new Set<string>()
  const names = new Set<string>()
  return items.map(({ path, version, summary }) => {
    if (typeof path !== 'string' || path.length > 120 || !templatePath.test(path) || paths.has(path) ||
        typeof version !== 'string' || !/^[a-f0-9]{16}$/.test(version)) throw new Error('Invalid template entry.')
    const parsed = parseTemplate(JSON.stringify(summary))
    if (names.has(parsed.name)) throw new Error('Duplicate template name.')
    paths.add(path)
    names.add(parsed.name)
    return { path, version, summary: parsed }
  })
}
