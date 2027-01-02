import { useTr } from '@/i18n'
// Widget components for the Rows View renderer. Each widget renders a single
// cell value into UI; the renderer wraps them based on the schema node.
//
// All widgets share a small set of placeholder/error UIs so the visual
// language stays consistent: missing data → dashed muted box; broken media →
// icon card; failed render → destructive-tinted hint.
//
// Heavyweight widgets live in their own modules so vite can code-split them
// out of the main bundle: marked + DOMPurify (markdown) and highlight.js
// core + grammars (highlight) only download when those widgets are actually
// rendered. We re-export them as React.lazy here so the dispatch site stays
// uniform; the Suspense boundary is in rows-render.tsx.

import { lazy, useEffect, useMemo, useState } from 'react'
import { ImageOff, LinkIcon, Loader2, MicOff, VideoOff } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { RowImage } from './RowImage'
import { ImagePreview } from '@/components/preview/ImagePreview'
import { formatCell, formatCellExpanded } from '@/lib/parquet'
import { resolveSrc, type SrcResolution } from '@/lib/rows-paths'
import { cn } from '@/lib/utils'
import type { StorageDescriptor } from '@/types/storage'

import { EmptyHint, MediaFrame } from './widget-shared'

export { EmptyHint } from './widget-shared'

export interface RenderContext {
  fileKey: string
  storage: string | undefined
  /// Full storage descriptor, needed to resolve `s3://bucket/key` src values
  /// using the same bucket-layout rules as the "Go to path" navigator.
  /// Optional — absent while the storage roster is still loading; s3:// srcs
  /// will surface a clear error rather than silently producing a broken key.
  storageDescriptor?: StorageDescriptor
  /// Storage roster state used to validate per-widget storage overrides and
  /// resolve the selected descriptor for s3:// sources.
  storageRoster:
    | { status: 'loading' }
    | { status: 'ready'; descriptors: readonly StorageDescriptor[] }
    | { status: 'error'; message: string; retry: () => void; retrying: boolean }
}

// -----------------------------------------------------------------------
// Default widget
// -----------------------------------------------------------------------

interface DefaultProps {
  value: unknown
  maxHeight?: string
}

export function WidgetDefault({ value, maxHeight = '18rem' }: DefaultProps) {
  if (value === null || value === undefined || value === '') {
    return <EmptyHint />
  }
  // Primitives use the same frame as composites so widgets remain visually
  // homogeneous; the formatter takes care of one-line vs multi-line.
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint' ||
    value instanceof Date
  ) {
    return (
      <pre
        className="overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap break-words selection:bg-primary/20"
        style={{ maxHeight }}
      >
        {formatCell(value)}
      </pre>
    )
  }
  return (
    <pre
      className="overflow-auto rounded-md border bg-muted/30 p-3 font-mono text-xs whitespace-pre-wrap break-words selection:bg-primary/20"
      style={{ maxHeight }}
    >
      {formatCellExpanded(value)}
    </pre>
  )
}

// -----------------------------------------------------------------------
// Lazy widgets: markdown + highlight
// -----------------------------------------------------------------------

export const WidgetMarkdown = lazy(() => import('./widget-markdown'))
export const WidgetHighlight = lazy(() => import('./widget-highlight'))
export const WidgetText = lazy(() => import('./widget-text'))

// -----------------------------------------------------------------------
// Image / video / audio / link — all share the resolveSrc pipeline
// -----------------------------------------------------------------------

interface MediaProps {
  value: unknown
  src: string
  ctx: RenderContext
}

export function WidgetImage({ value, src, ctx, onRepair }: MediaProps & { onRepair?: () => void }) {
  const r = useMemo(
    () => resolveSrc(src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor),
    [src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor],
  )
  return <ResolvedImage resolution={r} storage={ctx.storage} onRepair={onRepair} />
}

interface ResolvedImageProps {
  dimensions?: string
  onOpen?: () => void
  framed?: boolean
  resolution: SrcResolution
  storage?: string
  onRepair?: () => void
}

export function ResolvedImage(props: ResolvedImageProps) {
  const r = props.resolution
  if (!r.ok) return <MediaError icon={ImageOff} reason={r.reason} onRepair={props.onRepair} />
  return <ImageWithLightbox key={r.url} {...props} resolution={r} />
}

function ImageWithLightbox({ resolution: r, storage, onRepair, framed, onOpen, dimensions }:
  ResolvedImageProps & { resolution: Extract<SrcResolution, { ok: true }> }) {
  const tr = useTr()
  const [lightboxOpen, setLightboxOpen] = useState(false)
  return (
    <>
      <RowImage image={r} storage={storage} dimensions={dimensions} framed={framed}
        onOpen={onOpen ?? (() => setLightboxOpen(true))} onRepair={onRepair} />
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent
          // Full-bleed lightbox: 95vw × 95vh, no padding, no default close
          // button (ImagePreview's zoom toolbar lives at top-right and the
          // default button would collide). Esc and backdrop click both still
          // close via Radix.
          className="flex h-[95vh] w-[95vw] max-w-[95vw] flex-col gap-0 p-0 sm:max-w-[95vw]"
          showCloseButton={false}
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader className="sr-only">
            <DialogTitle>{tr("Image preview")}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1">
            <ImagePreview
              fileKey={r.key ?? ''}
              src={r.url}
              storage={storage}
            />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

export function WidgetVideo({ value, src, ctx }: MediaProps) {
  const r = useMemo(
    () => resolveSrc(src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor),
    [src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor],
  )
  const url = r.ok ? r.url : ''
  const [failed, setFailed] = useState(false)
  const [everLoaded, setEverLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    setFailed(false)
    setLoading((prev) => (everLoaded ? true : prev))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  if (!r.ok) return <MediaError icon={VideoOff} reason={r.reason} />
  if (failed) {
    return (
      <MediaError
        icon={VideoOff}
        reason="failed to load"
        detail={resolutionDetail(r)}
      />
    )
  }
  return (
    <MediaFrame path={resolutionDetail(r)}>
      <div className="relative w-full">
        <video
          src={r.url}
          controls
          // `onLoadedData` fires when the first frame is ready to display —
          // earlier than `canplay` but enough that the player is visually
          // "loaded" rather than a black box. Falling back to fading the
          // element so the old frame stays visible during the swap.
          onLoadedData={() => {
            setEverLoaded(true)
            setLoading(false)
          }}
          onError={() => {
            setLoading(false)
            setFailed(true)
          }}
          className={cn(
            'max-h-96 w-full bg-black transition-opacity duration-150',
            loading && 'opacity-40',
          )}
        />
        {loading && (
          // `pointer-events-none` keeps the playback controls clickable
          // through the overlay if the user tries to interact mid-swap.
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="size-7 animate-spin text-white drop-shadow-md" />
          </div>
        )}
      </div>
    </MediaFrame>
  )
}

export function WidgetAudio({ value, src, ctx }: MediaProps) {
  const r = useMemo(
    () => resolveSrc(src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor),
    [src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor],
  )
  const url = r.ok ? r.url : ''
  const [failed, setFailed] = useState(false)
  const [everLoaded, setEverLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    setFailed(false)
    setLoading((prev) => (everLoaded ? true : prev))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url])

  if (!r.ok) return <MediaError icon={MicOff} reason={r.reason} />
  if (failed) {
    return (
      <MediaError
        icon={MicOff}
        reason="failed to load"
        detail={resolutionDetail(r)}
      />
    )
  }
  // Audio controls are a horizontal strip — overlaying a spinner over
  // them would block playback. Tuck the spinner inline beside the strip
  // instead so users see motion without losing access to Play/Pause.
  return (
    <MediaFrame path={resolutionDetail(r)}>
      <div className="flex w-full items-center gap-2 px-2 py-1.5">
        <audio
          src={r.url}
          controls
          onLoadedMetadata={() => {
            setEverLoaded(true)
            setLoading(false)
          }}
          onError={() => {
            setLoading(false)
            setFailed(true)
          }}
          className={cn(
            'flex-1 transition-opacity duration-150',
            loading && 'opacity-60',
          )}
        />
        {loading && (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
        )}
      </div>
    </MediaFrame>
  )
}

export function WidgetLink({ value, src, ctx }: MediaProps) {
  const r = useMemo(
    () => resolveSrc(src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor),
    [src, value, ctx.fileKey, ctx.storage, ctx.storageDescriptor],
  )
  if (!r.ok) return <MediaError icon={LinkIcon} reason={r.reason} />
  // Visible label is the rendered `src` template (cell value substituted in,
  // verbatim otherwise) — that's what the rule author wrote and what they're
  // looking at when scanning a row. `href` stays the resolved proxy/CDN URL
  // so the click still navigates to the file.
  return (
    <a
      href={r.url}
      target="_blank"
      rel="noopener noreferrer"
      title={r.rendered}
      className="inline-flex max-w-full items-center gap-1 break-all rounded-md border bg-muted/30 px-3 py-2 font-mono text-xs underline-offset-2 hover:underline"
    >
      <LinkIcon className="size-3.5 shrink-0" />
      <span className="truncate">{r.rendered}</span>
    </a>
  )
}

// -----------------------------------------------------------------------
// Shared MediaError card
// -----------------------------------------------------------------------

interface MediaErrorProps {
  icon: typeof ImageOff
  reason: string
  detail?: string
  onRepair?: () => void
}

function MediaError({ icon: Icon, reason, detail, onRepair }: MediaErrorProps) {
  const tr = useTr()
  return (
    <div className="flex items-start gap-2 rounded-md border border-dashed border-destructive/40 bg-destructive/5 px-3 py-2 text-xs italic text-destructive">
      <Icon className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 break-all">
        {reason}
        {detail && (
          <>
            : <span className="font-mono not-italic">{detail}</span>
          </>
        )}
        {onRepair && (
          <button type="button" className="mt-1 block font-medium text-primary not-italic underline" onClick={onRepair}>
            {tr("Configure image root")}
          </button>
        )}
      </span>
    </div>
  )
}

function resolutionDetail(r: SrcResolution): string {
  // Surface the user-written src template (with `{value}` substituted) rather
  // than the resolved proxy URL — that's the form the rule author recognises
  // when scanning a card.
  return r.ok ? r.rendered : ''
}
