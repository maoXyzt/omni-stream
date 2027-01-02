import { useLanceMedia } from '@/hooks/use-lance-media'
import { useTr } from '@/i18n'
import { initialAnalysis } from '@/lib/image-analysis'
import { PixelAnalysis } from './PixelAnalysis'
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { Contrast, ArrowLeftRight, Columns2, Blend, Paintbrush, GalleryHorizontal, GripVertical, Image as ImageIcon, Layers, Loader2, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { fit, pan, unit, zoomAt, type Viewport } from '@/lib/compare-viewport'
import { sameImage, type Comparison, type DatasetImage, type ImagePosition } from '@/lib/dataset-viewer'
import { resolveImage } from '@/lib/image-setup'
import type { SrcResolution } from '@/lib/rows-paths'
import { cn } from '@/lib/utils'
import { ImageDiagnostic } from './ImageDiagnostic'
import type { CardImageSettings } from './CardImages'

interface ViewSettings {
  initialView: Viewport
  saveView: (view: Viewport) => void
  immersive: boolean
}

type Props = ViewSettings & ({baseFor: CardImageSettings['baseFor']; fileSource?: never} | {baseFor?: never; fileSource: (item: DatasetImage) => SrcResolution}) & {
  ready?: boolean
  items: DatasetImage[]
  first: ImagePosition
  comparison: Comparison
  change: (first: ImagePosition, comparison?: Comparison) => void
}

const modes = [
  ['split', 'Side by side', Columns2],
  ['slider', 'Slider', GalleryHorizontal],
  ['toggle', 'Toggle', Layers],
  ['overlay', 'Overlay', Blend],
  ['mask', 'Mask', Paintbrush],
  ['difference', 'Difference', Contrast],
] as const

function label(item: ImagePosition) {
  return item.field + ' · ' + item.index
}

export function ImageCompare({ ready = true, items, first, comparison, baseFor, fileSource, change, ...settings }: Props) {
  const tr = useTr()
  const stage = useRef<HTMLDivElement>(null)
  const { second } = comparison
  const positions = [first, second]
  const indices = positions.map(pos => items.findIndex(item => sameImage(item, pos)))
  const resolve = (item: DatasetImage) => fileSource ? fileSource(item) : resolveImage(baseFor(item.field), item.path)
  const sources = indices.map(index => {
    const item = items[index]
    return item && resolve(item)
  })
  const regions = comparison.mode === 'difference' && comparison.analysis
    ? items.flatMap(item => {
      if (positions.some(pos => sameImage(item, pos))) return []
      const resolution = resolve(item)
      return resolution.ok && resolution.key
        ? [{ field: item.field, index: item.index, url: resolution.url }] : []
    }) : []
  const update = (patch: Partial<Comparison>) => change(first, { ...comparison, ...patch })
  return (
    <section aria-label={tr("Image comparison")} className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <div hidden={settings.immersive} className="flex flex-wrap items-center gap-1 border-b p-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {positions.map((position, i) => (
            <label key={i} className={cn('flex min-w-0 flex-1 items-center gap-1.5 text-xs', i && 'order-last')}>
              <span className="rounded bg-muted px-1.5 py-1 font-semibold">{i ? 'B' : 'A'}</span>
              <select aria-label={i ? tr("Image B") : tr("Image A")} title={fileSource ? position.field : label(position)} value={indices[i]}
                className="h-8 min-w-0 flex-1 rounded-md border bg-background px-1 pointer-coarse:min-h-10"
                onChange={e => {
                  const selected = items[Number(e.target.value)]
                  if (i) update({ second: selected })
                  else change(selected, comparison)
                }}>
                {indices[i] < 0 && <option disabled value={-1}>{label(position)} {tr("(missing)")}</option>}
                {items.map((item, n) => (
                  <option key={n} value={n} disabled={indices[1 - i] === n}>{fileSource ? item.field : label(item)}</option>
                ))}
              </select>
            </label>
          ))}
          <Button variant="ghost" size="icon-sm" aria-label={tr("Swap images")} title={tr("Swap images")}
            onClick={() => change(second, { ...comparison, second: first })}><ArrowLeftRight /></Button>
        </div>
        <Button size="sm" variant="ghost" className="ml-auto max-[360px]:px-1" title={tr("Exit comparison")} aria-label={tr("Single")}
          onClick={() => change(first)}><ImageIcon /> <span className="max-[360px]:hidden">{tr("Single")}</span></Button>
      </div>
      {ready ? <Stage {...settings} stage={stage} key={JSON.stringify(sources.map(s => s?.ok ? s.url : null))}
        regions={regions} sources={sources} comparison={comparison} update={update} /> : <Loader2 className="m-auto animate-spin" aria-label={tr("Loading comparison")} />}
    </section>
  )
}

type LoadStatus = 'missing' | 'external' | 'loading' | 'loaded' | 'error'

interface StageProps extends ViewSettings {
  stage: RefObject<HTMLDivElement | null>
  regions: (ImagePosition & { url: string })[]
  sources: (SrcResolution | undefined)[]
  comparison: Comparison
  update: (patch: Partial<Comparison>) => void
}

function Stage({ stage, regions, sources, comparison, update, initialView, saveView, immersive }: StageProps) {
  const tr = useTr()
  const { mode, divider, showB } = comparison
  const [view, setView] = useState(initialView)
  useEffect(() => saveView(view), [view, saveView])
  const [sizes, setSizes] = useState([unit, unit])
  const visible = pan(view, 0, 0, sizes)
  const opacity = comparison.opacity ?? 50
  const color = comparison.color ?? '#ff3366'
  const mask = mode === 'mask'
  const externalMask = mask && sources[1]?.ok && !sources[1].key
  const [dimensions, setDimensions] = useState<string[]>([])
  const [held, setHeld] = useState(false)
  const [dragDivider, setDragDivider] = useState<number | null>(null)
  const [status, setStatus] = useState<LoadStatus[]>(() => sources.map(s =>
    !s?.ok ? 'missing' : s.key ? 'loading' : 'external'))
  const original = (i: number) => sources[i]?.ok && status[i] !== 'error' ? sources[i].url : ''
  const urls = [useLanceMedia(original(0)), useLanceMedia(original(1))]
  const drag = useRef<{ id: number; x: number; y: number; width: number; height: number } | null>(null)
  const blocked = status.some(s => s === 'missing' || s === 'error' || s === 'external')
  // Keep both recovery actions accessible even when a layer would be clipped or hidden.
  const split = mode === 'split' || blocked || externalMask
  const toggle = mode === 'toggle' && !blocked
  const visibleB = held ? !showB : showB
  const percent = dragDivider ?? divider
  const canAnalyze = (mask || mode === 'difference') && sources.every(s => s?.ok && s.key)
  const analysis = canAnalyze && comparison.analysis
  const activeRegion = analysis && analysis.region
  const regionIndex = activeRegion ? regions.findIndex(r => sameImage(r, activeRegion)) : -1
  const regionUrl = regions[regionIndex]?.url
  const analysisZoom = view.actual ? view.zoom * Math.max(sizes[0].w, sizes[0].h) : view.zoom
  const overlay = !split && (mask || mode === 'overlay')
  useEffect(() => {
    const el = stage.current
    if (!el || !view.actual) return
    function measure() {
      setSizes(Array.from(el!.querySelectorAll('[data-panel]'), panel => {
        const img = panel.querySelector('img')
        const { width, height } = panel.getBoundingClientRect()
        if (!img?.naturalWidth || !width || !height) return unit
        return { w: img.naturalWidth / width, h: img.naturalHeight / height }
      }))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    el.querySelectorAll('[data-panel]').forEach(panel => observer.observe(panel))
    return () => observer.disconnect()
  }, [stage, view.actual, status, split])

  function mark(index: number, state: LoadStatus) {
    setStatus(old => old.map((value, i) => i === index ? state : value))
  }

  function zoom(factor: number) {
    setView(old => zoomAt(old, factor, 0, 0, sizes))
  }
  useGlobalShortcut('=', e => { e.preventDefault(); zoom(1.25) })
  useGlobalShortcut('+', e => { e.preventDefault(); zoom(1.25) })
  useGlobalShortcut('-', e => { e.preventDefault(); zoom(0.8) })
  useGlobalShortcut('1', e => { e.preventDefault(); setView({ ...fit, actual: true }) })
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
        (e.clientY - rect.top) / rect.height - 0.5, sizes))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [stage, sizes])

  function start(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || (!view.actual && view.zoom === 1)) return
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
    setView(old => pan(pan(old, 0, 0, sizes), dx, dy, sizes))
    drag.current = { ...prev, x: e.clientX, y: e.clientY }
  }
  return (
    <>
      <div ref={stage} tabIndex={0} role="group" aria-label={tr("Comparison surface")} className={cn('relative isolate min-h-0 flex-1 overflow-hidden bg-black select-none',
        split && 'grid grid-rows-2 gap-px bg-border sm:grid-cols-2 sm:grid-rows-1')}>
        {sources.map((source, i) => {
          const side = i ? 'B' : 'A'
          const loaded = status[i] === 'loaded'
          const scale = view.actual ? view.zoom * Math.max(sizes[i].w, sizes[i].h) : view.zoom
          const transform = 'translate(' + visible.x * 100 + '%, ' + visible.y * 100 + '%) scale(' + scale + ')'
          const tint = overlay && mask && i === 1 && loaded && source?.ok
          const hidden = toggle && Boolean(i) !== visibleB
          return (
            <div key={i} data-panel={side} data-loaded={loaded || undefined} aria-hidden={hidden}
              className={cn('overflow-hidden bg-black text-white', loaded && 'touch-none', split ? 'relative' : 'absolute inset-0',
                hidden && 'invisible', loaded && scale > 1 && 'cursor-grab active:cursor-grabbing')}
              style={!split && mode === 'difference' && i && status.every(s => s === 'loaded') ? {mixBlendMode: 'difference'}
                : overlay && i ? { background: 'transparent', opacity: opacity / 100 }
                : !split && mode === 'slider' && i ? { clipPath: 'inset(0 0 0 ' + percent + '%)' } : undefined}
              onPointerDown={loaded ? start : undefined} onPointerMove={loaded ? move : undefined} onLostPointerCapture={() => { drag.current = null }}
              onDoubleClick={loaded ? () => setView(!view.actual && view.zoom === 1 ? { ...fit, actual: true } : fit) : undefined}>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 overflow-hidden p-3 text-center text-xs">
                {!source?.ok ? (
                  <p role="status">{side} · {source?.reason ?? tr("Image missing in this record")}</p>
                ) : status[i] === 'external' ? (
                  <>
                    <p className="max-h-[45%] max-w-full touch-pan-y overflow-auto break-all">{source.url}</p>
                    <Button size="sm" onClick={() => mark(i, 'loading')}>{tr("Load external image")} {side}</Button>
                  </>
                ) : status[i] === 'error' ? (
                  <>
                    <Button size="sm" onClick={() => mark(i, 'loading')}>{tr("Retry image")} {side}</Button>
                    <ImageDiagnostic src={source.url} />
                  </>
                ) : (
                  <>
                    {status[i] === 'loading' && <Loader2 className="animate-spin" aria-label={tr("Loading") + ' ' + side} />}
                    <img data-original={side} data-lance={source.embeddedThumbnail ? true : undefined} fetchPriority="high" className="pointer-events-none absolute inset-0 h-full w-full object-contain" draggable={false}
                      alt={tr("Image") + ' ' + side} src={urls[i]} decoding="async"
                      style={{ transform, opacity: tint ? 0 : 1 }}
                      onLoad={event => {
                        const image = event.currentTarget
                        const size = image.naturalWidth + '×' + image.naturalHeight
                        setDimensions(old => i ? [old[0], size] : [size, old[1]])
                        mark(i, 'loaded')
                      }} onError={() => mark(i, 'error')} />
                    {tint && <div aria-hidden className="pointer-events-none absolute inset-0"
                      style={{ transform, backgroundColor: color, maskImage: 'url("' + urls[i] + '")',
                        maskMode: 'luminance', maskSize: 'contain', maskPosition: 'center', maskRepeat: 'no-repeat' }} />}
                  </>
                )}
              </div>
              <span className={cn('pointer-events-none absolute top-2 rounded bg-black/65 px-2 py-1 text-xs font-semibold',
                i ? 'right-2' : 'left-2')}>{side}</span>
            </div>
          )
        })}
        {analysis && status.every(s => s === 'loaded') &&
          <PixelAnalysis key={JSON.stringify([mode, regionUrl, !!activeRegion])} stage={stage} immersive={immersive}
            transform={'translate(' + visible.x * 100 + '%, ' + visible.y * 100 + '%) scale(' + analysisZoom + ')'}
            maskOnly={mask} options={analysis} regionUrl={regionUrl} color={color} opacity={opacity} />}
        {!split && mode === 'slider' && (
          <div role="slider" tabIndex={0} aria-label={tr("Comparison divider")} aria-valuemin={1} aria-valuemax={99}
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
      <div hidden={immersive} className="flex flex-wrap items-center justify-center gap-1 border-t p-1">
        <div role="group" aria-label={tr("Comparison mode")} className="flex rounded-lg bg-muted p-0.5">
          {modes.map(([value, name, Icon]) => (
            <Button key={value} size="sm" variant="ghost" aria-label={tr(name)} title={tr(name)}
              className="px-2 aria-pressed:bg-background aria-pressed:shadow-sm" aria-pressed={value === mode}
              onClick={e => {
                update({ mode: value, analysis: value === mode ? comparison.analysis : undefined })
                // Pointer users can hold Space immediately after choosing Toggle.
                if (value === 'toggle' && e.detail > 0) stage.current?.focus()
              }}>
              <Icon /><span className="hidden @[54rem]:inline">{tr(name)}</span>
            </Button>
          ))}
        </div>
        {dimensions[0] && dimensions[1] && dimensions[0] !== dimensions[1] && status.every(s => s === 'loaded') &&
          <span className="text-xs text-amber-600 dark:text-amber-300">
            A {dimensions[0]} · B {dimensions[1]} · {view.actual ? tr("Original scale") : tr("Fit each separately")}
          </span>}
        {externalMask && <span className="text-xs">{tr("Choose a storage image for mask B.")}</span>}
        {canAnalyze && <Button variant="outline" size="sm" aria-pressed={!!analysis}
          className="aria-pressed:bg-accent" onClick={() => update({ analysis: analysis ? undefined : initialAnalysis })}>
          {mask ? tr("Inspect mask") : tr("Heatmap")}
        </Button>}
        {analysis && <>
          {!mask && <>
            <label className="flex items-center gap-1 text-xs" title={tr("Maximum change in any RGB channel, 0–255")}>
              {tr("Threshold")}
              <input type="range" min={0} max={255} className="w-20 @[26rem]:w-24" value={analysis.threshold}
                onChange={e => update({ analysis: { ...analysis, threshold: e.target.valueAsNumber } })} />
              {analysis.threshold}
            </label>
            {(regions.length > 0 || activeRegion) && <select value={regionIndex} aria-label={tr("Region mask")}
              className="h-8 pointer-coarse:min-h-11 max-w-28 @[28rem]:max-w-44 rounded border bg-background text-xs"
              onChange={e => {
                const item = regions[Number(e.target.value)]
                update({ analysis: { ...analysis, region: item && { field: item.field, index: item.index } } })
              }}>
              {activeRegion && regionIndex < 0 && <option value={-1} disabled>{tr("Mask unavailable")}</option>}
              <option value={activeRegion && regionIndex < 0 ? -2 : -1}>{tr("No region mask")}</option>
              {regions.map((r, i) => <option key={i} value={i}>{label(r)}</option>)}
            </select>}
          </>}
          {(mask || activeRegion) && <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={analysis.inverse}
              onChange={e => update({ analysis: { ...analysis, inverse: e.target.checked } })} />{tr("Invert")}
          </label>}
          {mask && <label className="flex items-center gap-1 text-xs">
            <input type="checkbox" checked={analysis.outline}
              onChange={e => update({ analysis: { ...analysis, outline: e.target.checked } })} />{tr("Outline only")}
          </label>}
        </>}
        {(overlay || analysis) && (
          <div className="flex items-center gap-2 px-1 text-xs">
            {mask && <input type="color" aria-label={tr("Mask color")} className="size-7 cursor-pointer" value={color}
              onChange={e => update({ color: e.target.value })} />}
            <label className="flex items-center gap-2">{analysis ? tr("Opacity") : 'B'}
              <input type="range" aria-label={tr("Overlay opacity")} min={0} max={100} className="w-16 @[26rem]:w-24 accent-primary"
                value={opacity} onChange={e => update({ opacity: e.target.valueAsNumber })} />
              <span className="w-9 tabular-nums">{opacity}%</span>
            </label>
          </div>
        )}
        {toggle && (
          <Button variant="secondary" size="sm" title={tr("Hold Space to peek at the other image")}
            aria-label={showB ? tr("Show A") : tr("Show B")} onClick={() => update({ showB: !showB })}>
            <ArrowLeftRight /> {tr("Show")} {showB ? 'A' : 'B'}<span className="hidden text-xs text-muted-foreground sm:inline">{tr("Hold Space")}</span>
          </Button>
        )}
        <div role="group" aria-label={tr("Image zoom")} className="flex shrink-0 items-center gap-px">
          <Button size="sm" variant="ghost" aria-label={tr("Original resolution")} className="aria-pressed:bg-accent" aria-pressed={!!view.actual && view.zoom === 1}
            onClick={() => setView({ ...fit, actual: true })}>1:1</Button>
          <Button size="icon-sm" variant="ghost" aria-label={tr("Zoom out")} disabled={view.zoom <= (view.actual ? 0.05 : 1)} onClick={() => zoom(0.8)}><Minus /></Button>
          <Button size="sm" variant="ghost" aria-label={tr("Fit both images")} title={tr("Reset zoom and pan (0)")}
            aria-pressed={!view.actual && view.zoom === 1}
            className="min-w-14 tabular-nums aria-pressed:bg-accent" onClick={() => setView(fit)}>
            {!view.actual && view.zoom === 1 ? tr("Fit") : Math.round(view.zoom * 100) + '%'}</Button>
          <Button size="icon-sm" variant="ghost" aria-label={tr("Zoom in")} disabled={view.zoom >= 16} onClick={() => zoom(1.25)}><Plus /></Button>
        </div>
      </div>
    </>
  )
}
