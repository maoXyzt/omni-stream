import { MediaImage } from './MediaImage'
import { needsBearer } from '@/hooks/use-lance-media'
import { useTr } from '@/i18n'
import { fieldValue } from '@/lib/nested-fields'
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Lock, LockOpen, Minimize, Columns2, Link2, PanelRight, X } from 'lucide-react'
import { toast } from 'sonner'
import { thumbUrl } from '@/api/storage'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { CardImageContext } from '@/hooks/use-card-images'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { fieldLimits, rankFields, rowJson } from '@/lib/card-view'
import { copyText } from '@/lib/clipboard'
import { fit, type Viewport } from '@/lib/compare-viewport'
import { imageValue, collectImages, sameImage, imageOffset, shareUrl, type Comparison, type DatasetImage, type ImagePosition } from '@/lib/dataset-viewer'
import { resolveImage, type ImageBase } from '@/lib/image-setup'
import { formatCellExpanded } from '@/lib/parquet'
import { extensionOf } from '@/lib/path'
import { cellValueToPath } from '@/lib/rows-paths'
import { canThumbnail } from '@/lib/thumbnail'
import { ImageCompare } from './ImageCompare'
import { PixelInspector, ViewerTools } from './ViewerTools'
import { ImagePreview, type SingleView } from './ImagePreview'
import type { CardImageSettings } from './CardImages'

type RecordData = Record<string, unknown>

interface Props {
  startBlind?: () => void
  focus?: boolean
  number: number
  sample?: { sequence: number[]; cursor: number }
  navigationOpen?: boolean
  navigate?: () => void
  total: number | null
  row?: RecordData
  nextRow?: RecordData
  images: CardImageSettings
  comparison?: Comparison
  preferred: ImagePosition
  fields: string[] | null
  hasNext: boolean
  error: string | null
  retry: () => void
  go: (row: number, image: ImagePosition, comparison?: Comparison) => void
  close: () => void
}

export function DatasetViewer({ startBlind, focus, sample, navigationOpen, navigate, number, total, row, nextRow, images, preferred, comparison, fields, hasNext, error, retry, go, close }: Props) {
  const tr = useTr()
  const surface = useRef<HTMLDivElement>(null)
  const [help, setHelp] = useState(false)
  const [inspect, setInspect] = useState(false)
  const [immersive, setImmersive] = useState(false)
  const [locked, setLocked] = useState(false)
  // Pointer and scroll events update only the active stage. Snapshot both
  // viewports when navigation settles, before mounting the next stage.
  const single = useRef<SingleView | undefined>(undefined)
  const compare = useRef(fit)
  const saveSingle = useCallback((view: SingleView) => { single.current = view }, [])
  const saveCompare = useCallback((view: Viewport) => { compare.current = view }, [])
  const [singleDetails, setSingleDetails] = useState(true)
  const [compareDetails, setCompareDetails] = useState(!!focus)
  const details = comparison ? compareDetails : singleDetails
  const setDetails = comparison ? setCompareDetails : setSingleDetails
  const items = useMemo(() => row ? collectImages(row, images.fields).items : [], [row, images.fields])
  const offset = imageOffset(items, preferred)
  const current = items[offset]
  const textOnly = focus && !!row && !comparison && !current
  const hideControls = immersive && !textOnly
  // Update navigation and the share URL immediately, but avoid starting
  // image and stat requests for every record during key repeat.
  const selection = JSON.stringify([number, preferred.field, preferred.index, comparison?.second.field, comparison?.second.index])
  const [settled, setSettled] = useState<{ selection: string; single?: SingleView; compare: Viewport }>({ selection, compare: fit })
  const ready = selection === settled.selection
  useEffect(() => {
    if (ready) return
    const timer = window.setTimeout(() => setSettled({ selection, single: single.current, compare: compare.current }), 100)
    return () => window.clearTimeout(timer)
  }, [selection, ready])
  const [warmed, setWarmed] = useState<string>()
  const fallback = current && (preferred.field !== current.field || current.index !== preferred.index)
  const canBack = sample ? sample.cursor > 0 : number > 1
  const canNext = sample ? sample.cursor + 1 < sample.sequence.length : hasNext
  const title = (sample ? (sample.cursor + 1) + '/' + sample.sequence.length + ' · ' : '') + '#' + number.toLocaleString() + (total === null ? '' : ' / ' + total.toLocaleString())

  function startCompare() {
    const other = items.find(item => item.field !== current.field) ?? items[offset === 0 ? 1 : 0]
    if (other) go(number, current, { mode: 'split', second: other, divider: 50, showB: false })
  }

  function step(delta: number) {
    if (!row || navigationOpen || (delta < 0 ? !canBack : !canNext)) return
    go(sample ? sample.sequence[sample.cursor + delta] : number + delta, preferred.field ? preferred : (current ?? preferred), comparison)
  }
  function select(index: number) {
    if (!navigationOpen && items[index]) go(number, items[index])
  }
  useGlobalShortcut('j', e => { e.preventDefault(); step(1) }, { active: !!focus })
  useGlobalShortcut('k', e => { e.preventDefault(); step(-1) }, { active: !!focus })
  useGlobalShortcut('arrowleft', (e) => { e.preventDefault(); step(-1) })
  useGlobalShortcut('arrowright', (e) => { e.preventDefault(); step(1) })
  useGlobalShortcut('arrowup', (e) => { e.preventDefault(); select(offset - 1) }, { active: !comparison })
  useGlobalShortcut('arrowdown', (e) => { e.preventDefault(); select(offset + 1) }, { active: !comparison })
  useGlobalShortcut('i', (e) => { e.preventDefault(); setDetails((v) => !v) }, { active: !textOnly && !navigationOpen })

  useGlobalShortcut('?', e => { e.preventDefault(); setHelp(v => !v) })
  useGlobalShortcut('v', e => { e.preventDefault(); setImmersive(v => !v) }, { active: !textOnly && !navigationOpen })

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined}
        onEscapeKeyDown={e => {
          if (help || hideControls) {
            e.preventDefault()
            if (help) setHelp(false)
            else setImmersive(false)
          }
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        className={hideControls ? 'flex h-dvh max-h-dvh max-w-screen flex-col gap-0 rounded-none border-0 p-0 sm:max-w-screen' : "flex h-dvh max-h-dvh max-w-full max-sm:rounded-none sm:h-[96dvh] sm:max-h-[96dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[96vw]"}>
        {hideControls && <Button variant="secondary" size="icon-sm" className="absolute right-2 top-2 z-30 opacity-60 hover:opacity-100"
          aria-label={tr("Exit immersive view")} onClick={() => setImmersive(false)}><Minimize /></Button>}
        <header hidden={hideControls} className="flex items-center border-b px-1 py-1.5 sm:gap-1 sm:px-3">
          <Button size="icon-sm" variant="ghost" aria-label={tr("Previous row")} title={tr("Previous row (←)")}
            disabled={!row || !canBack} onClick={() => step(-1)}><ChevronLeft /></Button>
          <DialogTitle className="min-w-0 truncate text-sm tabular-nums" aria-live="polite" title={title}>
            <span className="sr-only">{tr("Dataset viewer · Row")} </span>
            {focus && <span className="mr-2 hidden text-xs text-muted-foreground sm:inline">{tr("Focus")}</span>}
            {navigate ? (
              <button type="button" className="max-w-full truncate align-middle hover:underline" onClick={navigate} title={tr("Go to row (G)")} disabled={!row}>
                <span className="hidden sm:inline">{title}</span>
                <span className="sm:hidden">#{number.toLocaleString()}</span>
              </button>
            ) : title}
          </DialogTitle>
          <Button size="icon-sm" variant="ghost" aria-label={tr("Next row")} title={tr("Next row (→)")}
            disabled={!row || !canNext} onClick={() => step(1)}><ChevronRight /></Button>
          {comparison && startBlind && <Button className="max-[380px]:hidden" size="xs" variant="outline" disabled={!ready} onClick={startBlind}>
            {tr("Blind test")}
          </Button>}
          <Button variant="ghost" size="icon-sm" className="ml-auto" title={focus ? tr("Copy focus link") : tr("Copy image link")} aria-label={focus ? tr("Copy focus link") : tr("Copy image link")}
            disabled={!row || (!focus && !comparison && !current)} onClick={async () => {
              if (await copyText(shareUrl(window.location.href, number, comparison ? preferred : (current ?? preferred), comparison))) toast.success(focus ? tr("Focus link copied") : tr("Image link copied"))
              else toast.error(tr("Copy the link from the address bar."))
            }}><Link2 /></Button>
          {!textOnly && <>
            <Button size="icon-sm" variant="ghost" className="aria-pressed:bg-accent" aria-label={tr("Record details")} title={tr("Record details (I)")}
              aria-pressed={details} onClick={() => setDetails(!details)}><PanelRight /></Button>
            <Button size="icon-sm" variant="ghost" aria-label={tr("Lock viewport")} aria-pressed={locked}
              className="hidden aria-pressed:bg-accent sm:inline-flex" title={tr("Keep zoom and pan across rows")}
              onClick={() => setLocked(v => !v)}>{locked ? <Lock /> : <LockOpen />}</Button>
            <ViewerTools startBlind={comparison && ready ? startBlind : undefined} key={selection} surface={surface} locked={locked} toggleLock={() => setLocked(v => !v)} baseFor={images.baseFor} inspect={inspect}
              items={!ready ? [] : comparison ? [preferred, comparison.second].map(pos => items.find(item => sameImage(item, pos))) : [current]}
              toggleHelp={() => setHelp(v => !v)} toggleInspect={() => setInspect(v => !v)} immerse={() => setImmersive(true)} />
          </>}
          <Button size="icon-sm" variant="ghost" aria-label={tr("Close viewer")} title={tr("Close (Esc)")} onClick={close}><X /></Button>
        </header>
        {help && <div className="flex items-center gap-2 border-b bg-muted px-3 py-1 text-xs">
          <span className="flex-1">{tr("G Go to row · ← → Rows ·")} {focus && tr("J / K Rows ·")} {tr("+ − Zoom · 0 Fit · 1 Actual size · I Details · V Immersive · ? Help · Esc Back")}
            {comparison ? tr("· Space Peek in Toggle") : tr("· ↑ ↓ Images · R Rotate · F Fullscreen")}</span>
          <Button size="icon-xs" variant="ghost" aria-label={tr("Hide shortcuts")} onClick={() => setHelp(false)}><X /></Button>
        </div>}
        {inspect && !textOnly && !immersive && ready && row && !error && <PixelInspector key={selection} surface={surface} />}
        {current && !immersive && !comparison && (
          <div className="flex min-w-0 items-center gap-2 border-b bg-muted/30 px-3 py-1 text-xs text-muted-foreground" aria-live="polite">
            <span className="min-w-0 truncate font-medium text-foreground">{current.field} · {current.index}</span>
            <span className="shrink-0">{offset + 1} / {items.length}</span>
            {fallback && <span>{tr("Requested image unavailable")}</span>}
            {items.length > 1 && (
              <Button size="xs" variant="outline" className="ml-auto shrink-0" onClick={startCompare}>
                <Columns2 /> {tr("Compare")}
              </Button>
            )}
          </div>
        )}
        {error ? (
          <div role="alert" className="m-auto max-w-full space-y-3 break-all p-4">{error}
            <Button className="block" onClick={retry}>{tr("Retry")}</Button>
          </div>
        ) : textOnly && row ? (
          <RecordDetails key={number} row={row} full fields={recordFields(row, fields)} />
        ) : !row ? (
          <Skeleton className="m-3 flex-1" role="status" aria-label={tr("Loading record")} />
        ) : (
          <div ref={surface} className="flex min-h-0 flex-1 flex-col md:flex-row">
            {comparison ? (
              <ImageCompare immersive={immersive} initialView={locked ? settled.compare : fit} saveView={saveCompare} ready={ready} items={items} first={preferred} comparison={comparison} baseFor={images.baseFor}
                change={(first, next) => go(number, first, next)} />
            ) : (
              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
                  {!ready ? <Skeleton className="size-full" aria-label={tr("Loading image")} /> : current ? (
                    <ViewerImage key={JSON.stringify([number, current.field, current.index, current.path])}
                      immersive={immersive} initialView={locked ? settled.single : undefined} saveView={saveSingle}
                      image={current} nextRow={fallback ? undefined : nextRow} warmed={warmed} onWarm={setWarmed} base={images.baseFor(current.field)} />
                  ) : <p className="text-sm text-muted-foreground">{tr("No image path in this record")}</p>}
                </div>
                {!immersive && items.length > 1 && <Filmstrip ready={ready} items={items} baseFor={images.baseFor} offset={offset} select={select} />}
              </div>
            )}
            {!immersive && details && <RecordDetails key={number} row={row} fields={focus ? recordFields(row, fields) : fields ?? rankFields(Object.keys(row), images.fields).slice(0, fieldLimits.list)} />}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function smallThumbnail(base: ImageBase, path: string | undefined, sizes?: number[] | null) {
  if (!base.ok || !path) return
  const result = resolveImage(base, path)
  if (result.ok && result.embeddedThumbnail) return result.embeddedThumbnail
  if (sizes === null || sizes?.length === 0) return
  if (result.ok && result.key && canThumbnail(extensionOf(result.key))) {
    return thumbUrl(result.key, { storage: base.target.name, width: sizes?.[0] ?? 160 })
  }
}

function ViewerImage({ image, base, nextRow, warmed, onWarm, immersive, initialView, saveView }: {
  immersive: boolean
  initialView?: SingleView
  saveView: (view: SingleView) => void
  image: DatasetImage
  base: ImageBase
  nextRow?: RecordData
  warmed?: string
  onWarm: (src: string) => void
}) {
  const tr = useTr()
  const sizes = useContext(CardImageContext)?.sizes
  const [loaded, setLoaded] = useState(false)
  const [initialWarm] = useState(warmed)
  const thumbnail = smallThumbnail(base, image.path, sizes)
  const value = nextRow && imageValue(nextRow, image.field)
  const path = cellValueToPath(Array.isArray(value) ? value[image.index - 1] : image.index === 1 ? value : null)
  const next = smallThumbnail(base, path ?? undefined, sizes)
  useEffect(() => {
    if (!loaded || !thumbnail || !next || needsBearer(next) || next === thumbnail || next === warmed) return
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return
    const img = new Image()
    const timer = window.setTimeout(() => {
      img.fetchPriority = 'low'
      img.onload = () => onWarm(next)
      img.src = next
    }, 250)
    return () => {
      window.clearTimeout(timer)
      img.onload = null
      img.removeAttribute('src')
    }
  }, [loaded, next, thumbnail, warmed, onWarm])

  const [approved, setApproved] = useState(false)
  const result = resolveImage(base, image.path)
  if (!result.ok) return <p role="alert" className="break-all p-4 text-destructive">{result.reason}</p>
  if (!result.key && !approved) {
    return (
      <div className="space-y-2 p-4 text-center">
        <p className="break-all font-mono text-xs">{result.url}</p>
        <Button onClick={() => setApproved(true)}>{tr("Load external image")}</Button>
      </div>
    )
  }
  return <ImagePreview immersive={immersive} initialView={initialView} saveView={saveView} onOriginalLoad={() => setLoaded(true)} warmedThumbnail={initialWarm === thumbnail ? initialWarm : undefined}
    src={result.url} fileKey={result.embeddedThumbnail ? '' : result.key ?? ''} storage={base.ok ? base.target.name : undefined} />
}

function Filmstrip({ ready, items, offset, baseFor, select }: {
  ready: boolean
  items: DatasetImage[]
  offset: number
  baseFor: CardImageSettings['baseFor']
  select: (index: number) => void
}) {
  const tr = useTr()
  const sizes = useContext(CardImageContext)?.sizes
  // Keep a small window around the current item, even for long arrays.
  const start = Math.max(0, Math.min(offset - 2, items.length - 5))
  return (
    <div className="flex items-center justify-center gap-1 border-t p-1">
      <Button size="icon-sm" variant="ghost" aria-label={tr("Previous image")} disabled={!offset}
        onClick={() => select(offset - 1)}><ArrowUp /></Button>
      {items.slice(start, start + 5).map((item, i) => {
        const n = start + i
        const src = ready && smallThumbnail(baseFor(item.field), item.path, sizes)
        const label = item.field + ' · ' + item.index
        return (
          <button type="button" key={n} title={label} aria-label={label} aria-pressed={n === offset}
            className="relative h-12 min-w-0 max-w-20 flex-1 overflow-hidden rounded border bg-muted text-xs aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
            onClick={() => select(n)}>
            {src && (
              <MediaImage fetchPriority="low" key={src} className="h-full w-full object-contain" alt="" onError={(e) => { e.currentTarget.hidden = true }}
                src={src} />
            )}
            <span className="absolute inset-x-0 bottom-0 truncate bg-background/80 text-[10px]">
              <span className="hidden sm:inline">{item.field} · </span>{item.index}
            </span>
          </button>
        )
      })}
      <Button size="icon-sm" variant="ghost" aria-label={tr("Next image")} disabled={offset === items.length - 1}
        onClick={() => select(offset + 1)}><ArrowDown /></Button>
    </div>
  )
}

function recordFields(row: RecordData, fields: string[] | null) {
  return [...new Set([...(fields ?? []), ...rankFields(Object.keys(row))])]
}

function RecordDetails({ row, fields, full }: { row: RecordData; fields: string[]; full?: boolean }) {
  const tr = useTr()
  const [raw, setRaw] = useState(false)
  return (
    <aside aria-label={tr("Record fields")} className={full ? 'min-h-0 flex-1 overflow-auto p-4' : "max-h-[32%] shrink-0 overflow-auto border-t p-3 md:max-h-none md:w-[32%] md:max-w-md md:border-t-0 md:border-l"}>
      <dl className="space-y-3 [overflow-wrap:anywhere]">
        {fields.map((key) => (
          <div key={key}>
            <dt className="text-xs font-medium text-muted-foreground">{key || '(unnamed)'}</dt>
            <dd className="mt-0.5 text-sm whitespace-pre-wrap">
              <DetailValue value={fieldValue(row, key)} />
            </dd>
          </div>
        ))}
      </dl>
      <details className="mt-3 border-t pt-2" onToggle={(e) => setRaw(e.currentTarget.open)}>
        <summary className="cursor-pointer text-sm">{tr("Raw JSON")}</summary>
        {raw && <pre className="mt-2 text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{rowJson(row)}</pre>}
      </details>
    </aside>
  )
}

function DetailValue({ value }: { value: unknown }) {
  const tr = useTr()
  const [open, setOpen] = useState(false)
  if (value == null) return '—'
  if (value && typeof value === 'object' && !(value instanceof Date) && !(value instanceof Uint8Array)) {
    return (
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer">{Array.isArray(value) ? tr('{0} items', value.length) : tr("Object")}</summary>
        {open && formatCellExpanded(value)}
      </details>
    )
  }
  return formatCellExpanded(value)
}
