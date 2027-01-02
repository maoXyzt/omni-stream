import { translate } from '@/i18n'
import { tooLarge } from './lance-source'
import type { CardView } from './card-view'
import { projectionRoot } from './nested-fields'
import type { RowsSource } from './rows-source'

export function cardColumns(source: RowsSource, view: CardView, images: string[] = []) {
  if (!source.lance && (source.kind !== 'parquet' || !view.fields || view.layout === 'conversation')) return
  const fields = view.fields && view.layout !== 'conversation' ? view.fields :
    source.columns.filter(c => !c.type.startsWith('FixedSizeList')).map(c => c.name)
  if (source.lance && !fields.length && !images.length && !view.pins?.length && view.fields) return []
  const columns = new Set(source.columns.map(c => c.name))
  const required = new Set([...fields, ...images, ...view.pins ?? []]
    .map(name => projectionRoot(name, columns)))
  const selected = [...columns].filter(name => required.has(name))
  return selected.length && selected.length < columns.size ? selected : undefined
}

export async function completeRow(source: RowsSource, index: number, signal?: AbortSignal) {
  const { rows } = source.lance ? await source.readRows(index, index + 1, undefined, signal)
    : await source.readRows(index, index + 1)
  if (!rows[0]) throw new Error(translate("Full record unavailable"))
  if (tooLarge(rows[0])) throw new Error(translate("Record too large. Select fewer fields."))
  return rows[0]
}
