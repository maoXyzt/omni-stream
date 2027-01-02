import { loadLanceMedia, needsBearer } from '@/hooks/use-lance-media'
import { useTr } from '@/i18n'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
import { Copy, ImageOff, RotateCw, Settings2, ZoomIn } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { CardImageContext } from '@/hooks/use-card-images'
import { cardImageSource, defaultWidths, type Resolved } from '@/lib/card-image-loading'
import { copyText } from '@/lib/clipboard'
import { basenameOf, extensionOf } from '@/lib/path'
import { cn } from '@/lib/utils'
import { ImageDiagnostic } from './ImageDiagnostic'
import { MediaFrame } from './widget-shared'

interface Props {
  image: Resolved
  storage?: string
  dimensions?: string
  framed?: boolean
  onRepair?: () => void
  onOpen: () => void
}

type Status = { failed: true; thumbnail: boolean; src: string; timedOut: boolean } | { failed: false; dimensions?: string }

export function RowImage({ image, storage, dimensions, framed, onRepair, onOpen }: Props) {
  const tr = useTr()
  const context = useContext(CardImageContext)
  const [status, setStatus] = useState<Status | null>(null)
  const [attempt, setAttempt] = useState(0)
  const ref = useRef<HTMLImageElement>(null)
  const sizes = context?.sizes === undefined ? defaultWidths : context.sizes
  const { key, url, rendered, embeddedThumbnail } = image
  const cardQueue = context?.queue

  useEffect(() => {
    const img = ref.current
    if (!img || !sizes) return
    const root = img.closest('[data-rows-scroll]')
    const queue = framed || root ? cardQueue : undefined
    const controller = new AbortController()
    let objectUrl: string | undefined
    let deadline: number | undefined
    let disposed = false
    let resize: ResizeObserver | undefined
    let started = false
    let done = false
    let release: (() => void) | undefined
    let observer: IntersectionObserver | undefined

    const visible = () => {
      const rect = img.getBoundingClientRect()
      const bounds = root?.getBoundingClientRect()
      return rect.bottom > (bounds?.top ?? 0) && rect.top < (bounds?.bottom ?? window.innerHeight)
    }

    const sourceForTile = () => cardImageSource(
      { ok: true, key, url, rendered, embeddedThumbnail }, storage, sizes, framed ? img.clientWidth || 320 : 640, window.devicePixelRatio || 1,
    )
    const start = () => {
      started = true
      const source = sourceForTile()
      const finish = (failed: boolean, timedOut = false) => {
        if (done || disposed) return
        done = true
        window.clearTimeout(deadline)
        observer?.disconnect()
        if (!failed && source.thumbnail && framed && typeof ResizeObserver !== 'undefined') {
          // Keep the sharper cached image when the tile shrinks. Only request
          // another tier when the display actually outgrows the current one.
          resize = new ResizeObserver(() => {
            if (!disposed && sourceForTile().width > source.width) {
              resize?.disconnect()
              setAttempt((n) => n + 1)
            }
          })
          resize.observe(img)
        }
        release?.()
        const natural = !source.thumbnail && img.naturalWidth && img.naturalHeight
          ? img.naturalWidth + ' × ' + img.naturalHeight : undefined
        setStatus(failed ? { failed, thumbnail: source.thumbnail, src: source.src, timedOut } : { failed, dimensions: natural })
      }
      img.onload = () => finish(false)
      img.onerror = () => finish(true)
      // Once admitted, a native lazy load deferred by a fast scroll could
      // otherwise occupy a queue slot indefinitely.
      if (queue) {
        img.loading = 'eager'
        // Native images expose no byte progress. Bound time in a slot from
        // admission, including stalled response bodies, but leave the viewer alone.
        deadline = window.setTimeout(() => {
          controller.abort()
          img.removeAttribute('src')
          finish(true, true)
        }, 60_000)
      }
      if (needsBearer(source.src)) {
        void loadLanceMedia(source.src, controller.signal).then(url => {
          if (disposed || done) return URL.revokeObjectURL(url)
          objectUrl = url
          img.src = url
        }, () => finish(true))
      } else img.src = source.src
    }

    function schedule() {
      if (queue) release = queue.add(start, visible)
      else start()
    }

    if ((framed || queue) && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1]
        if (started || disposed) return
        if (entry.isIntersecting && !release) schedule()
        else if (!entry.isIntersecting) {
          release?.()
          release = undefined
        }
      }, { root, rootMargin: sourceForTile().thumbnail ? '240px 0px' : '0px' })
      observer.observe(img)
    } else schedule()

    return () => {
      disposed = true
      controller.abort()
      if (objectUrl) URL.revokeObjectURL(objectUrl)
      window.clearTimeout(deadline)
      resize?.disconnect()
      observer?.disconnect()
      img.onload = img.onerror = null
      if (!done) img.removeAttribute('src')
      release?.()
    }
  }, [attempt, framed, key, cardQueue, rendered, embeddedThumbnail, sizes, storage, url])

  const retry = useCallback(() => {
    setStatus(null)
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    if (status?.failed && framed) return context?.register(retry)
  }, [context, framed, retry, status])

  const height = framed && 'h-[var(--tile-height,var(--media-height))] w-full'
  if (status?.failed) {
    return (
      <div data-image-error className={cn('flex min-w-0 flex-col items-center justify-center gap-1 rounded-md border border-dashed bg-muted/40 p-1 text-xs',
        framed && 'min-h-[var(--tile-height,var(--media-height))] w-full')}>
        <span className="flex max-w-full items-center gap-1 text-muted-foreground" title={rendered}>
          <ImageOff className="size-3 shrink-0" />
          <span className="sr-only">{status.thumbnail ? tr("Thumbnail unavailable") : tr("Image unavailable")}</span>
          <span className="truncate font-mono">{basenameOf(rendered)}</span>
        </span>
        {embeddedThumbnail ? <span>{tr("Cannot preview this embedded image.")}</span> : <ImageDiagnostic src={status.src} timedOut={status.timedOut} />}
        <div className="flex max-w-full flex-wrap justify-center">
          <Button size="icon-xs" variant="ghost" title={tr("Retry image")} aria-label={tr("Retry image")} onClick={retry}><RotateCw /></Button>
          {!embeddedThumbnail && <Button size="icon-xs" variant="ghost" title={tr("Copy image path")} aria-label={tr("Copy image path")} onClick={async () => {
            if (await copyText(rendered)) toast.success(tr("Image path copied"))
            else toast.error(tr("Clipboard unavailable. Copy the path from Raw JSON."))
          }}><Copy /></Button>}
          {!embeddedThumbnail && onRepair && <Button size="icon-xs" variant="ghost" title={tr("Configure image root")} aria-label={tr("Configure image root")} onClick={onRepair}><Settings2 /></Button>}
          {status.thumbnail && <Button size="icon-xs" variant="ghost" title={tr("Open original")} aria-label={tr("Open original")} onClick={onOpen}><ZoomIn /></Button>}
        </div>
      </div>
    )
  }
  return (
    <MediaFrame fitContent={!framed} overlayHeader path={rendered} rightSlot={status?.dimensions ?? dimensions}>
      <button type="button" onClick={onOpen} aria-label={tr("Open image at full size")}
        className={cn('relative block focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', height,
          !status && 'animate-pulse bg-muted motion-reduce:animate-none')}>
        <img ref={ref} alt={rendered} loading="lazy" decoding="async"
          className={cn('max-h-96 max-w-full cursor-zoom-in object-contain transition-opacity',
            framed ? 'h-full w-full' : extensionOf(key ?? url.split(/[?#]/)[0]) === 'svg' ? 'w-72' : 'w-auto',
            !status && 'opacity-0')} />
      </button>
    </MediaFrame>
  )
}
