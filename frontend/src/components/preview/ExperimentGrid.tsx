import { useTr } from '@/i18n'
import { useRef, useState } from 'react'
import { Loader2, Pin } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { fit } from '@/lib/compare-viewport'
import type { Comparison, ImagePosition } from '@/lib/dataset-viewer'
import { gridOptions, gridPng, matrix, scalarAxes, type Cell, type GridOptions } from '@/lib/experiment-grid'
import { resolveImage } from '@/lib/image-setup'
import { SetupImage, type CardImageSettings } from './CardImages'
import { ImageCompare } from './ImageCompare'

export function ExperimentGrid({ rows, names, start, images, raw, update }: {
  rows: Record<string, unknown>[]
  names: string[]
  start: number
  images: CardImageSettings
  raw: string
  update: (value: string | null) => void
}) {
  const tr = useTr()
  const [exporting, setExporting] = useState(false)
  const axes = scalarAxes(rows, names)
  const options = gridOptions(raw, axes, images.fields)
  const { table, columns, labels, page } = matrix(rows, start, images.fields, options)
  const [pin, setPin] = useState('')
  const [reference, setReference] = useState<Cell>()
  const [pair, setPair] = useState<{ first: ImagePosition, comparison: Comparison }>()
  const grid = useRef<HTMLTableElement>(null)
  const items = Array.from(table.values()).flatMap(line => [...line.values()].flat())
  const change = (patch: Partial<GridOptions>) => {
    setReference(undefined)
    setPair(undefined)
    if ('row' in patch) setPin('')
    const next = { ...options, page: 0, ...patch }
    update(JSON.stringify([next.row, next.column, next.image, next.group, next.page]))
  }
  function select(label: string, key: 'row' | 'column' | 'image' | 'group', empty?: string) {
    return <label className="grid min-w-0 gap-1 text-xs text-muted-foreground">{label}
      <select className="h-8 pointer-coarse:min-h-11 min-w-0 rounded-md border bg-background px-2 text-foreground" value={options[key]}
        onChange={e => change({ [key]: e.target.value })}>
        {empty && <option value="">{empty}</option>}
        {(key === 'image' ? images.fields : axes).filter(Boolean).map(name => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>
  }
  function choose(item: Cell) {
    if (!reference || reference.field === item.field) setReference(reference ? undefined : item)
    else setPair({ first: reference, comparison: { second: item, mode: 'split', divider: 50, showB: false } })
  }
  const lines = [...table.keys()].sort((a, b) => Number(b === pin) - Number(a === pin))
  const exportButton = (
    <Button className="ml-auto self-end" size="sm" variant="outline" disabled={exporting || !items.length} onClick={async () => {
      setExporting(true)
      try { if (grid.current) await gridPng(grid.current) }
      catch (e) { toast.error(e instanceof Error ? e.message : tr("Cannot export grid")) }
      finally { setExporting(false) }
    }}>{exporting && <Loader2 className="animate-spin" />}{tr("Export PNG")}</Button>
  )
  return <Dialog open onOpenChange={open => { if (!open) update(null) }}>
    <DialogContent className="flex h-dvh max-h-dvh max-w-full flex-col gap-2 max-sm:rounded-none max-sm:p-3 sm:h-[92dvh] sm:max-w-[95vw]" onEscapeKeyDown={e => {
      if (pair) { e.preventDefault(); setPair(undefined) }
    }}>
      <div className="flex h-7 shrink-0 items-center gap-2 pr-10 pointer-coarse:h-11">
        <DialogTitle className="shrink-0">{tr("Experiment grid")}</DialogTitle>
        {reference && !pair && <Button size="xs" variant="secondary" className="min-w-0 max-w-52 shrink"
          aria-label={tr("Clear reference") + ' ' + reference.field} title={reference.field} onClick={() => setReference(undefined)}>
          <span className="truncate">A · {reference.field}</span> ×
        </Button>}
      </div>
      <DialogDescription className={pair ? "sr-only" : "text-xs"}>
        {rows.length} {tr("rows on page · First image per field. Pick two to compare.")}
      </DialogDescription>
      {pair ? <>
        <Button className="self-start" variant="outline" size="sm" onClick={() => setPair(undefined)}>{tr("Back to grid")}</Button>
        <ImageCompare ready items={items} first={pair.first} comparison={pair.comparison} initialView={fit}
          saveView={() => {}} immersive={false}
          fileSource={item => resolveImage(images.baseFor((item as Cell).source), item.path)}
          change={(first, comparison) => setPair(comparison ? { first, comparison } : undefined)} />
      </> : <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {select(tr("Rows"), 'row', tr("Record number"))}
          {select(tr("Columns"), 'column', tr("Image fields"))}
          {options.column && select(tr("Image"), 'image')}
          {select(tr("Group by"), 'group', tr("All records"))}
          {!options.column && exportButton}
        </div>
        <div className="flex flex-wrap items-center gap-1 text-xs empty:hidden">
          {options.group && <>
            <Button size="xs" variant="outline" disabled={!page} onClick={() => change({ page: page - 1 })}>{tr("Previous")}</Button>
            <span className="max-w-48 truncate" title={labels[page]}>{page + 1}/{labels.length} · {labels[page]}</span>
            <Button size="xs" variant="outline" disabled={page + 1 >= labels.length} onClick={() => change({ page: page + 1 })}>{tr("Next")}</Button>
          </>}
          {options.column && exportButton}
        </div>
        <div className="min-h-40 overflow-auto rounded-lg border">
          <table ref={grid} className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-20 bg-muted"><tr>
              <th title={options.row || tr("Record")} className="h-9 max-w-[20vw] truncate px-2 sm:max-w-40">{options.row || tr("Record")}</th>
              {columns.map(x => <th key={x} title={x} className="h-9 w-[36vw] min-w-[36vw] max-w-[36vw] truncate px-2 sm:w-auto sm:min-w-40 sm:max-w-64">{x}</th>)}
            </tr></thead>
            <tbody>{lines.map(y => <tr key={y} className={y === pin ? 'sticky top-9 z-10 bg-muted' : 'bg-popover'}>
              <th title={y} className="sticky left-0 z-10 max-w-[20vw] sm:max-w-40 bg-inherit p-1">
                <Button size="xs" className="max-w-full" variant={pin === y ? 'secondary' : 'ghost'} aria-pressed={y === pin}
                  onClick={() => setPin(pin === y ? '' : y)}><Pin /><span className="truncate">{y}</span></Button>
              </th>
              {columns.map(x => <td key={x} className="border-l border-t p-1 text-center">
                {table.get(y)?.get(x)?.map(item => {
                  const base = images.baseFor(item.source)
                  return <div data-grid-tile key={item.field} role="group" aria-label={item.field}
                    className={cn('mx-auto max-w-[calc(36vw-10px)] [--tile-height:6.375rem] sm:max-w-64 sm:[--tile-height:10rem]',
                      !options.column && !options.row && 'has-[button>img]:[&>button]:hidden',
                      reference?.field === item.field && 'rounded-md ring-2 ring-primary')}>
                    <SetupImage framed resolution={resolveImage(base, item.path)} storage={base.ok ? base.target.name : ''}
                      onOpen={() => choose(item)} />
                    <Button variant={reference?.field === item.field ? 'secondary' : 'ghost'} size="xs" className="max-w-full"
                      onClick={() => choose(item)}><span className="truncate">{item.field}</span></Button>
                  </div>
                }) ?? '—'}
              </td>)}
            </tr>)}</tbody>
          </table>
        </div>
      </>}
    </DialogContent>
  </Dialog>
}
