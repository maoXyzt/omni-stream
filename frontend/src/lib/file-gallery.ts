import { readAnalysis, writeAnalysis } from './image-analysis'
import type { FileEntry } from '@/types/storage'
import { previewableKind } from '@/components/preview/registry'
import { basenameOf } from './path'
import type { Comparison } from './dataset-viewer'

export function galleryName(value: string | null) {
  if (!value || /[/\\\0]/.test(value) || previewableKind(value) !== 'image') return ''
  return value
}

export function galleryFiles(entries: FileEntry[]) {
  return entries.filter((e) => !e.is_dir && galleryName(basenameOf(e.key)))
}

export function readPair(params: URLSearchParams, first: string): Comparison | undefined {
  const name = galleryName(params.get('against'))
  if (!first || !name || first === name) return
  const mode = params.get('blend')
  const divider = Number(params.get('splitAt'))
  const opacity = params.get('alpha')
  const color = params.get('tint')
  return {
    ...readAnalysis(params, (field, index) => index === 1 && !!galleryName(field)),
    second: { field: name, index: 1 },
    mode:
      mode === 'toggle' ||
      mode === 'slider' ||
      mode === 'overlay' ||
      mode === 'mask' ||
      mode === 'difference'
        ? mode
        : 'split',
    divider: Number.isInteger(divider) && divider > 0 && divider < 100 ? divider : 50,
    showB: params.get('flip') === '1',
    ...(opacity && /^(100|[1-9]?[0-9])$/.test(opacity) && { opacity: Number(opacity) }),
    ...(color && /^#[a-fA-F0-9]{6}$/.test(color) && { color }),
  }
}

export function galleryParams(
  original: URLSearchParams,
  name: string | null,
  ref?: string,
  settings?: Comparison,
) {
  const p = new URLSearchParams(original)
  for (const k of ['gallery', 'against', 'blend', 'splitAt', 'flip', 'alpha', 'tint', 'lastImage', 'pixels'])
    p.delete(k)
  if (name === null) return p
  p.set('gallery', name)
  if (ref) {
    p.set('against', ref)
    if (settings) {
      writeAnalysis(p, settings.analysis)
      p.set('blend', settings.mode)
      p.set('splitAt', String(settings.divider))
      if (settings.showB) p.set('flip', '1')
      if (settings.opacity !== undefined) p.set('alpha', String(settings.opacity))
      if (settings.color) p.set('tint', settings.color)
    }
  }
  return p
}

// Return a neighboring image on this page or an explicit page transition.
export function galleryStep(
  names: string[],
  current: string,
  reference: string,
  delta: -1 | 1,
  page: number,
  hasNext: boolean,
) {
  const index = names.indexOf(current)
  let i = index < 0 ? (delta > 0 ? 0 : names.length - 1) : index + delta
  if (reference && names[i] === reference) i += delta
  if (names[i]) return { name: names[i], page }
  if (delta > 0 ? hasNext : page > 1) return { name: '', page: page + delta }
}
