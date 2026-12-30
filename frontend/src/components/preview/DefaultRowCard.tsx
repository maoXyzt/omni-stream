import { useState } from 'react'
import { formatCell, formatCellExpanded } from '@/lib/parquet'
import { inferWidget } from '@/lib/row-defaults'
import { RowAtom } from './rows-render'
import { CardImages, type CardImageSettings, type RepairImage } from './CardImages'
import { WidgetImage, type RenderContext } from './rows-widgets'

const FIELD_LIMIT = 8

// Use the actual keys of each record. Schemaless files can gain new fields
// after the initial sample, and a literal column name need not be a selector.
export function DefaultRowCard({ index, row, ctx, images, onRepair }: {
  index: number
  row: Record<string, unknown>
  ctx: RenderContext
  images?: CardImageSettings
  onRepair?: RepairImage
}) {
  const [expanded, setExpanded] = useState(false)
  const keys = Object.keys(row).filter((key) => !images?.fields.includes(key))
  return (
    <article className="flex items-start gap-3 rounded-lg border bg-card px-3 py-2">
      <span className="mt-0.5 min-w-6 text-right font-mono text-xs text-muted-foreground">
        <span className="sr-only">Row </span>#{(index + 1).toLocaleString()}
      </span>
      <div className="min-w-0 flex-1 border-l pl-3">
        {images && <div className="mb-2"><CardImages row={row} settings={images} /></div>}
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-4 gap-y-2">
          {(expanded ? keys : keys.slice(0, FIELD_LIMIT)).map((name) => (
            <Field key={name} name={name} value={row[name]} ctx={ctx} onRepair={onRepair} />
          ))}
        </dl>
        {!keys.length && !images && <span className="text-xs text-muted-foreground">Empty record</span>}
        {keys.length > FIELD_LIMIT && (
          <button type="button" className="mt-2 text-xs text-primary hover:underline" aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            {expanded ? 'Show fewer fields' : `Show ${keys.length - FIELD_LIMIT} more fields`}
          </button>
        )}
      </div>
    </article>
  )
}

function Field({ name, value, ctx, onRepair }: { name: string; value: unknown; ctx: RenderContext; onRepair?: RepairImage }) {
  const [open, setOpen] = useState(false)
  const widget = typeof value === 'string' && value ? inferWidget(name) : undefined
  const composite = value !== null && typeof value === 'object' && !(value instanceof Date)
  const text = value == null ? '—' : value === '' ? '""' : formatCell(value)
  const long = text.length > 56 || text.includes('\n')
  const expandable = long || composite || !!widget || text.length > 26
  return (
    <div className={open || long ? 'col-span-full min-w-0' : 'min-w-0'}>
      <dt className="truncate text-xs text-muted-foreground" title={name}>{name || '(unnamed)'}</dt>
      <dd className="text-sm whitespace-pre-wrap tabular-nums [overflow-wrap:anywhere]">
        {/* Never fetch URLs found in an unconfigured file until requested. */}
        {open && widget === 'image' && typeof value === 'string' && onRepair ? (
          <WidgetImage value={value} src="{value}" ctx={ctx} onRepair={() => onRepair(name, value)} />
        ) : open && widget ? (
          <RowAtom node={{ from: 'value', show: widget }} row={{ value }} ctx={ctx} />
        ) : (
          <span className={open ? 'block max-h-64 overflow-auto' : expandable ? 'line-clamp-2' : 'block'}>
            {open && composite ? formatCellExpanded(value) : text}
          </span>
        )}
        {expandable && (
          <button type="button" className="text-xs text-primary hover:underline pointer-coarse:min-h-9" aria-expanded={open}
            onClick={() => setOpen(!open)}>
            {open ? 'Collapse' : widget ? `Preview ${widget}` : 'Expand'}
          </button>
        )}
      </dd>
    </div>
  )
}
