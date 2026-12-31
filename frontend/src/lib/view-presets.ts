import { readCardView, withCardView, type CardView } from './card-view'
import { readImageSetup, withImageSetup, type ImageSetup } from './image-setup'
import { presetMatch } from './rows-applicability'
import { decodeRules, encodeRules } from './rows-url'
import type { Node } from './rows-schema'

export interface Snapshot extends CardView {
  images: ImageSetup | null
  rules: Node[]
}

export interface SavedView {
  name: string
  snapshot: Snapshot
  folders: string[]
}

export const viewsKey = 'omni-stream:card-views:v1'

export function folderKey(storage: string, file: string) {
  return JSON.stringify([storage, file.slice(0, file.lastIndexOf('/') + 1)])
}

// Keep only the view, never a record, source file, or unrelated query values.
export function snapshotOf(params: URLSearchParams): Snapshot | null {
  const view = readCardView(params)
  const images = readImageSetup(params.get('images'))
  const { rules, decodeError } = decodeRules(params.get('rows'))
  if (decodeError || (params.has('images') && !images) ||
      (params.has('pins') && !view.pins) ||
      (params.has('fields') && !view.fields) ||
      (params.has('layout') && params.get('layout') !== view.layout) ||
      (params.has('size') && params.get('size') !== view.size)) return null
  return { ...view, images, rules }
}

export function applyView(params: URLSearchParams, view: Snapshot) {
  const next = withImageSetup(withCardView(params, { ...view, pins: view.pins ?? [] }), view.images)
  // Explicitly mark even the default view so a recipient's folder default cannot override it.
  next.set('layout', view.layout)
  if (view.rules.length) next.set('rows', encodeRules(view.rules))
  else next.delete('rows')
  return next
}

function ruleStorages(rules: Node[]): string[] {
  return rules.flatMap(rule => 'kind' in rule ? ruleStorages(rule.children) : rule.storage ? [rule.storage] : [])
}

export function matchView(view: Snapshot, columns: string[], storages: readonly string[] = []) {
  const { referenced } = presetMatch(view.rules, columns)
  for (const name of view.fields ?? []) referenced.add(name)
  for (const name of view.pins ?? []) referenced.add(name)
  for (const name of view.images?.fields ?? []) referenced.add(name)
  const available = new Set(columns)
  const missing = [...referenced].filter(name => !available.has(name))
  const unavailable = ruleStorages(view.rules).find(name => !storages.includes(name))
  return { missing, unavailable, recommended: referenced.size > 0 && !missing.length && !unavailable }
}

export function assignFolder(views: SavedView[], folder: string, name: string | null) {
  return views.map(view => {
    const folders = view.folders.filter(key => key !== folder)
    if (view.name === name) folders.push(folder)
    return { ...view, folders }
  })
}

export function serializeViews(views: SavedView[]) {
  return JSON.stringify(views.map(({ name, folders, snapshot }) => ({
    name, folders, config: applyView(new URLSearchParams(), snapshot).toString(),
  })))
}

export function parseViews(raw: string | null): SavedView[] {
  if (!raw) return []
  const data: unknown = JSON.parse(raw)
  if (!Array.isArray(data)) throw new Error('Invalid view library')
  const views: SavedView[] = []
  for (const item of data) {
    if (!item || typeof item.name !== 'string' || !item.name.trim() ||
        !Array.isArray(item.folders) || !item.folders.every((key: unknown) => typeof key === 'string') ||
        typeof item.config !== 'string') continue
    const params = new URLSearchParams(item.config)
    if (!params.has('layout')) continue
    const snapshot = snapshotOf(params)
    if (snapshot) views.push({ name: item.name, folders: item.folders, snapshot })
  }
  return views
}
