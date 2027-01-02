import { MediaImage } from './MediaImage'
import { useTr, translate } from '@/i18n'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { analysisSize, analyzePixels, percent, type Analysis } from '@/lib/image-analysis'

interface PixelCache {
  images: HTMLImageElement[]
  buffers: ImageData[]
  original: Uint8ClampedArray
}

function paint(canvas: HTMLCanvasElement, images: HTMLImageElement[], cache: RefObject<PixelCache | null>, maskOnly: boolean,
  options: Analysis, color: string, opacity: number) {
  const { naturalWidth: width, naturalHeight: height } = images[0]
  if (images.some(img => img.naturalWidth !== width || img.naturalHeight !== height)) {
    throw new Error(translate("Analysis requires identical image dimensions. No resizing or alignment applied."))
  }
  const { w, h } = analysisSize(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error(translate("Canvas unavailable."))
  // Stage and region URL changes remount the analysis. Cache only the active
  // pair and optional mask. Restore the mutable destination before repainting.
  if (!cache.current || canvas.width !== w || canvas.height !== h ||
      cache.current.images.length !== images.length ||
      images.some((img, i) => cache.current?.images[i] !== img)) {
    canvas.width = w
    canvas.height = h
    const buffers = images.map(img => {
      ctx.clearRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      return ctx.getImageData(0, 0, w, h)
    })
    cache.current = { images, buffers, original: buffers[0].data.slice() }
  } else {
    cache.current.buffers[0].data.set(cache.current.original)
  }
  const [a, b, region] = cache.current.buffers
  const mask = maskOnly ? b : region
  const { covered, changed, inside, total } = analyzePixels(a.data, maskOnly ? undefined : b.data, w, mask?.data, options, color, opacity / 100)
  ctx.putImageData(a, 0, 0)
  return [
    w !== width || h !== height ? translate("Sampled {0}×{1}", w, h) : `${w}×${h}`,
    mask && translate("Mask") + ' ' + percent(covered, total),
    !maskOnly && translate("Changed") + ' ' + percent(changed, total),
    region && translate("Inside") + ' ' + percent(inside, covered),
    region && translate("Outside") + ' ' + percent(changed - inside, total - covered),
  ].filter(Boolean).join(' · ')
}

export function PixelAnalysis({ stage, immersive, transform, options, maskOnly, regionUrl, color, opacity }: {
  stage: RefObject<HTMLDivElement | null>
  immersive: boolean
  transform: string
  options: Analysis
  maskOnly: boolean
  regionUrl?: string
  color: string
  opacity: number
}) {
  const tr = useTr()
  const cache = useRef<PixelCache | null>(null)
  const output = useRef<HTMLCanvasElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [message, setMessage] = useState(tr("Analyzing…"))
  const [region, setRegion] = useState<HTMLImageElement | null>(null)
  const { threshold, outline, inverse } = options
  const needsRegion = !maskOnly && !!options.region
  useEffect(() => {
    const canvas = output.current
    if (!canvas || (needsRegion && !region)) return
    const timer = requestAnimationFrame(() => {
      const images = Array.from(stage.current?.querySelectorAll<HTMLImageElement>('img[data-original]') ?? [])
      if (images.length !== 2) return
      if (region) images.push(region)
      try {
        setMessage(paint(canvas, images, cache, maskOnly, { threshold, inverse, outline }, color, opacity))
        canvas.hidden = false
      } catch (error) {
        canvas.hidden = true
        setMessage(error instanceof Error ? error.message : tr("Unable to read pixels."))
      }
    })
    return () => cancelAnimationFrame(timer)
  }, [tr, stage, region, needsRegion, maskOnly, threshold, inverse, outline, color, opacity])

  return <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
    {needsRegion && regionUrl && <MediaImage key={attempt} hidden src={regionUrl} alt="" onLoad={e => setRegion(e.currentTarget)}
      onError={() => setFailed(true)} />}
    <canvas hidden ref={output} aria-label={maskOnly ? tr("Mask overlay") : tr("Difference heatmap")}
      className="absolute inset-0 size-full bg-black object-contain" style={{ transform }} />
    <span role="status" data-immersive={immersive} className="data-[immersive=true]:[canvas:not([hidden])+&]:hidden absolute inset-x-2 bottom-2 mx-auto w-fit rounded-md bg-black/85 px-2 py-1 text-center text-xs text-white tabular-nums">
      {needsRegion && !regionUrl ? tr("Selected mask unavailable in this record.") : failed ? <>
        {tr("Mask failed to load.")} <button type="button" className="pointer-events-auto underline" onClick={() => {
          setFailed(false)
          setAttempt(n => n + 1)
        }}>{tr("Retry")}</button>
      </> : message}
    </span>
  </div>
}
