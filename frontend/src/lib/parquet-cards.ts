import type { CardView } from './card-view'
import { projectionRoot } from './nested-fields'
import type { RowsSource } from './rows-source'

export function cardColumns(source: RowsSource, view: CardView, images: string[] = []) {
  if (source.kind !== 'parquet' || !view.fields || view.layout === 'conversation') return
  const columns = new Set(source.columns.map(c => c.name))
  const required = new Set([...view.fields, ...images, ...view.pins ?? []]
    .map(name => projectionRoot(name, columns)))
  const selected = [...columns].filter(name => required.has(name))
  return selected.length && selected.length < columns.size ? selected : undefined
}

export async function completeRow(source: RowsSource, index: number) {
  const { rows } = await source.readRows(index, index + 1)
  if (!rows[0]) throw new Error('Full record unavailable')
  return rows[0]
}
