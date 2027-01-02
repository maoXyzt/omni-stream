import { useTr } from '@/i18n'
import { FieldActions } from './FieldActions'
import { FieldTree } from './FieldTree'
import { fieldValue, isRecord } from '@/lib/nested-fields'
import { conversation } from '@/lib/conversation'
import { Conversation } from './Conversation'
import { type CSSProperties, type ReactNode, useState } from 'react'
import { formatCell, formatCellExpanded } from '@/lib/parquet'
import { inferWidget } from '@/lib/row-defaults'
import { RowAtom } from './rows-render'
import { CardImages, type CardImageSettings, type RepairImage } from './CardImages'
import { WidgetImage, type RenderContext } from './rows-widgets'
import { defaultView, fieldLimits, isNarrative, rankFields, type CardView } from '@/lib/card-view'
import { cn } from '@/lib/utils'
import type { DatasetImage } from '@/lib/dataset-viewer'
import { PinnedFields, RowActions, type RowFocus } from './RowActions'

// Use the actual keys of each record. Schemaless files can gain new fields
// after the initial sample, and a literal column name need not be a selector.
export function DefaultRowCard({ similarity, preview, loadFull, index, row, ctx, images, onRepair, view = defaultView, children, onOpen, selected, onFocusRecord, onChange }: {
  similarity?: ReactNode
  preview?: boolean
  selected?: boolean
  onFocusRecord?: RowFocus
  onChange?: (change: Partial<CardView>) => void
  onOpen?: (image: DatasetImage) => void
  view?: CardView
  children?: ReactNode
  loadFull?: () => Promise<Record<string, unknown>>
  index: number
  row: Record<string, unknown>
  ctx: RenderContext
  images?: CardImageSettings
  onRepair?: RepairImage
}) {
  const tr = useTr()
  const [expanded, setExpanded] = useState(false)
  const parsed = view.layout === 'conversation' ? conversation(row) : null
  const chat = parsed?.found
  const auto = view.fields === null
  const keys = view.fields ?? (children || chat ? [] : rankFields(Object.keys(row), images?.fields))
  const limit = fieldLimits[view.layout]
  const visibleKeys = expanded || !auto ? keys : keys.slice(0, limit)
  const compact = view.layout === 'compact'
  const grid = view.layout === 'grid'
  const width = compact ? { s: '6rem', m: '8rem', l: '11rem' } : { s: '14rem', m: '21rem', l: '28rem' }
  const height = compact ? { s: '4rem', m: '5.5rem', l: '8rem' } : { s: '9rem', m: '14rem', l: '20rem' }
  const hasContent = keys.length > 0 || !!children
  return (
    <article id={preview ? undefined : 'dataset-row-' + (index + 1)} tabIndex={-1} aria-current={selected ? 'true' : undefined}
      className={cn(selected && 'border-primary/60 shadow-[inset_3px_0_var(--primary)]', '@container min-w-0 rounded-lg border bg-card px-3', compact ? 'py-1' : 'py-2')}>
      {preview ? <PinnedFields pins={view.pins} row={row} /> :
        <RowActions similarity={similarity} loadFull={loadFull} onFocusRecord={onFocusRecord} pins={view.pins} row={row} index={index} images={images} />}
      {chat && <div className="mt-1 pb-1" style={{ '--media-height': height[view.size] } as CSSProperties}>
        <Conversation parsed={parsed} row={row} images={images} onOpen={onOpen} />
      </div>}
      <div className={cn('mt-1 flex min-w-0 items-start', compact ? 'gap-2' : 'gap-3',
        grid ? 'flex-col' : compact ? 'flex-col @[24rem]:flex-row' : 'flex-col @[36rem]:flex-row')}>
        {images && !chat && (
          <div style={{ '--media-width': width[view.size], '--media-height': height[view.size] } as CSSProperties}
            className={cn('w-full min-w-0 shrink-0',
              !grid && hasContent && '@[54rem]:has-[[data-strip]]:w-[min(45%,calc(var(--media-width)*1.7))]',
              !grid && hasContent &&
              (compact ? '@[24rem]:w-[min(30%,var(--media-width))]' : '@[36rem]:w-[min(35%,var(--media-width))]'))}>
            <CardImages compact={compact} onOpen={onOpen} row={row} settings={images} />
          </div>
        )}
        {(hasContent || (!chat && !images)) && (
          <div className="w-full min-w-0 flex-1">
            <dl className={cn('grid gap-x-3',
              grid ? 'grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))]' : 'grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))]',
              compact ? 'gap-y-0.5' : 'gap-y-2')}>
              {visibleKeys.map(name => {
                const value = fieldValue(row, name)
                return <Field key={name} name={name} value={value} ctx={ctx} onRepair={onRepair} compact={compact}
                  actions={onChange && <FieldActions name={name} value={value} pins={view.pins ?? []}
                    change={onChange} keys={keys} image={onRepair} />} />
              })}
            </dl>
            {!hasContent && <span className="text-xs text-muted-foreground">{auto ? tr("Empty record") : tr("No fields selected")}</span>}
            {auto && keys.length > limit && (
              <button type="button" className="mt-1 text-xs text-primary hover:underline" aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}>
                {expanded ? tr("Show fewer fields") : tr("Show {0} more fields", keys.length - limit)}
              </button>
            )}
            {children && <div className={cn('flex min-w-0 flex-wrap items-start gap-3', keys.length && 'mt-2')}>{children}</div>}
          </div>
        )}
      </div>
    </article>
  )
}

function Field({ name, value, ctx, onRepair, compact, actions }: { actions?: ReactNode; compact: boolean; name: string; value: unknown; ctx: RenderContext; onRepair?: RepairImage }) {
  const tr = useTr()
  const [open, setOpen] = useState(false)
  const widget = typeof value === 'string' && value ? inferWidget(name) : undefined
  const composite = value !== null && typeof value === 'object' && !(value instanceof Date)
  const count = composite && !Array.isArray(value) && !(value instanceof Uint8Array) ? Object.keys(value).length : null
  const summary = Array.isArray(value) && value.length > 8 ? '[' + tr('{0} items', value.length) + ']'
    : count !== null ? '{' + tr('{0} field{1}', count, count === 1 ? '' : 's') + '}' : null
  const text = summary ?? (value == null ? '—' : value === '' ? '""' : formatCell(value))
  const long = isNarrative(name) || text.length > 56 || text.includes('\n')
  const expandable = text.includes('\n') || composite || !!widget || text.length > 26
  return (
    <div className={open || long ? 'col-span-full min-w-0' : 'min-w-0'}>
      <dt className="group/field flex items-center gap-1 text-xs text-muted-foreground">
        <span className="truncate" title={name}>{name || tr('(unnamed)')}</span>
        {actions}
      </dt>
      <dd className="text-sm whitespace-pre-wrap tabular-nums [overflow-wrap:anywhere]">
        {/* Never fetch URLs found in an unconfigured file until requested. */}
        {open && widget === 'image' && typeof value === 'string' && onRepair ? (
          <WidgetImage value={value} src="{value}" ctx={ctx} onRepair={() => onRepair(name, value)} />
        ) : open && widget ? (
          <RowAtom node={{ from: 'value', show: widget }} row={{ value }} ctx={ctx} />
        ) : open && (Array.isArray(value) || isRecord(value)) ? (
          <div className="max-h-64 overflow-auto"><FieldTree value={value} /></div>
        ) : (
          <span className={open ? 'block max-h-64 overflow-auto' : expandable ? compact ? 'line-clamp-1' : 'line-clamp-2' : 'block'}>
            {value == null ? <span className="text-muted-foreground" title={value === null ? tr("Null") : tr("Missing field")}>
              — {value === null ? 'null' : tr('missing')}
            </span> : open && composite ? formatCellExpanded(value) : text}
          </span>
        )}
        {expandable && (
          <button type="button" className="text-xs text-primary hover:underline pointer-coarse:min-h-9" aria-expanded={open}
            onClick={() => setOpen(!open)}>
            {open ? tr("Collapse") : widget ? tr("Preview {0}", widget) : tr("Expand")}
          </button>
        )}
      </dd>
    </div>
  )
}
