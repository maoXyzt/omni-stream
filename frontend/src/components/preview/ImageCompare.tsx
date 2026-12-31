import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { ArrowLeftRight, Columns2, GalleryHorizontal, GripVertical, Image as ImageIcon, Layers, Loader2, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { fit, pan, zoomAt } from '@/lib/compare-viewport'
import { sameImage, type Comparison, type DatasetImage, type ImagePosition } from '@/lib/dataset-viewer'
import { resolveImage } from '@/lib/image-setup'
import type { SrcResolution } from '@/lib/rows-paths'
import { cn } from '@/lib/utils'
import { ImageDiagnostic } from './ImageDiagnostic'
import type { CardImageSettings } from './CardImages'

interface Props {
  ready?: boolean
  items: DatasetImage[]
  first: ImagePosition
  comparison: Comparison
  baseFor: CardImageSettings['baseFor']
  change: (first: ImagePosition, comparison?: Comparison) => void
}

const modes = [
  ['split', 'Side by side', Columns2],
  ['slider', 'Slider', GalleryHorizontal],
  ['toggle', 'Toggle', Layers],
] as const

function label(item: ImagePosition) {
  return item.field + ' · ' + item.index
}

export function ImageCompare({ ready = true, items, first, comparison, baseFor, change }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const { second, mode } = comparison
  const positions = [first, second]
  const indices = positions.map(pos => items.findIndex(item => sameImage(item, pos)))
  const sources = indices.map(index => {
    const item = items[index]
    return item && resolveImage(baseFor(item.field), item.path)
  })
  const update = (patch: Partial<Comparison>) => change(first, { ...comparison, ...patch })
  return (
    <section aria-label="Image comparison" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b p-1.5">
        <div className="flex min-w-0 basis-full items-center gap-1 lg:flex-1">
          {positions.map((position, i) => (
            <label key={i} className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-xs', i && 'order-last')}>
              <span className="rounded bg-muted px-1.5 py-1 font-semibold">{i ? 'B' : 'A'}</span>
              <select aria-label={i ? 'Image B' : 'Image A'} title={label(position)} value={indices[i]}
                className="h-8 min-w-0 flex-1 rounded-md border bg-background px-1 pointer-coarse:min-h-10"
                onChange={e => {
                  const selected = items[Number(e.target.value)]
                  if (i) update({ second: selected })
                  else change(selected, comparison)
                }}>
                {indices[i] < 0 && <option disabled value={-1}>{label(position)} (missing)</option>}
                {items.map((item, n) => (
                  <option key={n} value={n} disabled={indices[1 - i] === n}>{label(item)}</option>
                ))}
              </select>
            </label>
          ))}
          <Button variant="ghost" size="icon-sm" aria-label="Swap images" title="Swap images"
            onClick={() => change(second, { ...comparison, second: first })}><ArrowLeftRight /></Button>
        </div>
        <div role="group" aria-label="Comparison mode" className="flex rounded-lg bg-muted p-0.5 lg:ml-2">
          {modes.map(([value, name, Icon]) => (
            <Button key={value} size="sm" variant="ghost" aria-label={name} title={name}
              className="px-2 aria-pressed:bg-background aria-pressed:shadow-sm" aria-pressed={value === mode}
              onClick={e => {
                update({ mode: value })
                // Pointer users can hold Space immediately after choosing Toggle.
                if (value === 'toggle' && e.detail > 0) stage.current?.focus()
              }}>
              <Icon /><span className="hidden sm:inline">{name}</span>
            </Button>
          ))}
        </div>
        <Button size="sm" variant="ghost" className="ml-auto" title="Exit comparison"
          onClick={() => change(first)}><ImageIcon /> Single</Button>
      </div>
      {ready ? <Stage stage={stage} key={JSON.stringify(sources.map(s => s?.ok ? s.url : null))}
        sources={sources} comparison={comparison} update={update} /> : <Loader2 className="m-auto animate-spin" aria-label="Loading comparison" />}
    </section>
  )
}

type LoadStatus = 'missing' | 'external' | 'loading' | 'loaded' | 'error'

interface StageProps {
  stage: RefObject<HTMLDivElement | null>
  sources: (SrcResolution | undefined)[]
  comparison: Comparison
  update: (patch: Partial<Comparison>) => void
}

function Stage({ stage, sources, comparison, update }: StageProps) {
  const { mode, divider, showB } = comparison
  const [view, setView] = useState(fit)
  const [held, setHeld] = useState(false)
  const [dragDivider, setDragDivider] = useState<number | null>(null)
  const [status, setStatus] = useState<LoadStatus[]>(() => sources.map(s =>
    !s?.ok ? 'missing' : s.key ? 'loading' : 'external'))
  const drag = useRef<{ id: number; x: number; y: number; width: number; height: number } | null>(null)
  const blocked = status.some(s => s === 'missing' || s === 'error' || s === 'external')
  // Keep both recovery actions accessible even when a layer would be clipped or hidden.
  const split = mode === 'split' || blocked
  const toggle = mode === 'toggle' && !blocked
  const visibleB = held ? !showB : showB
  const percent = dragDivider ?? divider
  const transform = 'translate(' + view.x * 100 + '%, ' + view.y * 100 + '%) scale(' + view.zoom + ')'

  function mark(index: number, state: LoadStatus) {
    setStatus(old => old.map((value, i) => i === index ? state : value))
  }

  function zoom(factor: number) {
    setView(old => zoomAt(old, factor))
  }
  useGlobalShortcut('=', e => { e.preventDefault(); zoom(1.25) })
  useGlobalShortcut('+', e => { e.preventDefault(); zoom(1.25) })
  useGlobalShortcut('-', e => { e.preventDefault(); zoom(0.8) })
  useGlobalShortcut('0', e => { e.preventDefault(); setView(fit) })
  useGlobalShortcut(' ', e => {
    if (e.target instanceof Element && e.target.closest('button, summary, [role="button"], [role="checkbox"], [role="switch"]')) return
    e.preventDefault()
    setHeld(true)
  }, { active: toggle })
  useEffect(() => {
    if (!held) return
    function release() { setHeld(false) }
    function keyup(e: KeyboardEvent) { if (e.key === ' ') release() }
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', release)
    }
  }, [held])

  useEffect(() => {
    const el = stage.current
    if (!el) return
    function wheel(e: WheelEvent) {
      if (e.ctrlKey || e.metaKey || !e.deltaY) return
      const rect = (e.target as Element).closest('[data-panel][data-loaded]')?.getBoundingClientRect()
      if (!rect?.width || !rect.height) return
      e.preventDefault()
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      setView(old => zoomAt(old, factor, (e.clientX - rect.left) / rect.width - 0.5,
        (e.clientY - rect.top) / rect.height - 0.5))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [stage])

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || view.zoom === 1) return
    const { width, height } = e.currentTarget.getBoundingClientRect()
    if (!width || !height) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, width, height }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const prev = drag.current
    if (!prev || prev.id !== e.pointerId) return
    const dx = (e.clientX - prev.x) / prev.width
    const dy = (e.clientY - prev.y) / prev.height
    setView(old => pan(old, dx, dy))
    drag.current = { ...prev, x: e.clientX, y: e.clientY }
  }
  return (
    <>
      <div ref={stage} tabIndex={0} role="group" aria-label="Comparison surface" className={cn('relative isolate min-h-0 flex-1 overflow-hidden bg-black select-none',
        split && 'grid grid-rows-2 gap-px bg-border sm:grid-cols-2 sm:grid-rows-1')}>
        {sources.map((source, i) => {
          const side = i ? 'B' : 'A'
          const loaded = status[i] === 'loaded'
          const hidden = toggle && Boolean(i) !== visibleB
          return (
            <div key={i} data-panel={side} data-loaded={loaded || undefined} aria-hidden={hidden}
              className={cn('overflow-hidden bg-black text-white', loaded && 'touch-none', split ? 'relative' : 'absolute inset-0',
                hidden && 'invisible', loaded && view.zoom > 1 && 'cursor-grab active:cursor-grabbing')}
              style={!split && !toggle && i ? { clipPath: 'inset(0 0 0 ' + percent + '%)' } : undefined}
              onPointerDown={loaded ? start : undefined} onPointerMove={loaded ? move : undefined} onLostPointerCapture={() => { drag.current = null }}
              onDoubleClick={loaded ? () => setView(view.zoom === 1 ? { ...fit, zoom: 2 } : fit) : undefined}>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden p-3 text-center text-xs">
                {!source?.ok ? (
                  <p role="status">{side} · {source?.reason ?? 'Image missing in this record'}</p>
                ) : status[i] === 'external' ? (
                  <>
                    <p className="max-h-[45%] max-w-full touch-pan-y overflow-auto break-all">{source.url}</p>
                    <Button size="sm" onClick={() => mark(i, 'loading')}>Load external image {side}</Button>
                  </>
                ) : status[i] === 'error' ? (
                  <>
                    <Button size="sm" onClick={() => mark(i, 'loading')}>Retry image {side}</Button>
                    <ImageDiagnostic src={source.url} />
                  </>
                ) : (
                  <>
                    {status[i] === 'loading' && <Loader2 className="animate-spin" aria-label={'Loading ' + side} />}
                    <img fetchPriority="high" className="pointer-events-none absolute inset-0 h-full w-full object-contain" draggable={false}
                      alt={'Image ' + side} src={source.url} decoding="async"
                      style={{ transform }}
                      onLoad={() => mark(i, 'loaded')} onError={() => mark(i, 'error')} />
                  </>
                )}
              </div>
              <span className={cn('pointer-events-none absolute top-2 rounded bg-black/65 px-2 py-1 text-xs font-semibold',
                i ? 'right-2' : 'left-2')}>{side}</span>
            </div>
          )
        })}
        {!split && !toggle && (
          <div role="slider" tabIndex={0} aria-label="Comparison divider" aria-valuemin={1} aria-valuemax={99}
            aria-valuenow={percent} style={{ left: percent + '%' }}
            className="absolute inset-y-0 flex w-9 -translate-x-1/2 cursor-ew-resize touch-none items-center justify-center focus-visible:ring-2 focus-visible:ring-primary"
            onKeyDown={e => {
              const steps: Record<string, number> = {
                ArrowLeft: percent - 1, ArrowDown: percent - 1, ArrowRight: percent + 1, ArrowUp: percent + 1, Home: 1, End: 99,
              }
              const next = steps[e.key]
              if (next === undefined) return
              e.preventDefault()
              update({ divider: Math.max(1, Math.min(99, next)) })
            }}
            onPointerDown={e => { if (e.isPrimary && e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }}
            onPointerMove={e => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              const rect = stage.current!.getBoundingClientRect()
              setDragDivider(Math.max(1, Math.min(99, Math.round(100 * (e.clientX - rect.left) / rect.width))))
            }}
            onLostPointerCapture={() => {
              if (dragDivider !== null) update({ divider: dragDivider })
              setDragDivider(null)
            }}>
            <div className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_4px_black]" />
            <GripVertical className="relative size-7 rounded-full bg-white p-1 text-black shadow" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1 border-t p-1">
        {toggle && (
          <Button variant="secondary" size="sm" title="Hold Space to peek at the other image"
            aria-label={showB ? 'Show A' : 'Show B'} onClick={() => update({ showB: !showB })}>
            <ArrowLeftRight /> Show {showB ? 'A' : 'B'}<span className="hidden text-xs text-muted-foreground sm:inline">Hold Space</span>
          </Button>
        )}
        <Button size="icon-sm" variant="ghost" aria-label="Zoom out" disabled={view.zoom <= 1} onClick={() => zoom(0.8)}><Minus /></Button>
        <Button size="sm" variant="ghost" aria-label="Fit both images" title="Reset zoom and pan (0)"
          className="min-w-16 tabular-nums" onClick={() => setView(fit)}>{Math.round(view.zoom * 100)}%</Button>
        <Button size="icon-sm" variant="ghost" aria-label="Zoom in" disabled={view.zoom >= 16} onClick={() => zoom(1.25)}><Plus /></Button>
      </div>
    </>
  )
}
