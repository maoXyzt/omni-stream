import { useTr } from '@/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Info,
  Link2,
  Loader2,
  Pin,
  Pipette,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { proxyUrl, thumbUrl } from '@/api/storage'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { copyText } from '@/lib/clipboard'
import { fit } from '@/lib/compare-viewport'
import { galleryFiles, galleryName, galleryParams, galleryStep, readPair } from '@/lib/file-gallery'
import { loadCameraInfo } from '@/lib/jpeg-info'
import { basenameOf, extensionOf } from '@/lib/path'
import { canThumbnail, GRID_THUMB_MIN_BYTES } from '@/lib/thumbnail'
import type { FileEntry } from '@/types/storage'
import { ImageCompare } from './preview/ImageCompare'
import { ImagePreview } from './preview/ImagePreview'
import { PixelInspector } from './preview/ViewerTools'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog'

interface Props {
  entries: FileEntry[]
  prefix: string
  storage: string
  page: number
  hasNext: boolean
  loading: boolean
  failed: boolean
  retry: () => void
  thumbnails: boolean
}

function Camera({ src, versioned }: { src: string; versioned: boolean }) {
  const tr = useTr()
  const info = useQuery({
    queryKey: ['jpeg-camera', src],
    queryFn: ({ signal }) => loadCameraInfo(src, signal),
    retry: false,
    // A timestamp avoids focus refetches, but is not a content hash. Allow
    // explicit invalidation (e.g. sign-in changes) even for versioned URLs.
    staleTime: versioned ? Infinity : 60000,
  })
  return (
    <div className="break-all border-b p-1 text-center text-xs" role="status">
      {info.isPending ? (
        tr("Reading JPEG header…")
      ) : info.isError ? (
        <button onClick={() => void info.refetch()}>{tr("Could not load metadata · Retry")}</button>
      ) : (
        info.data || tr("No camera information in the first 128 KiB")
      )}
    </div>
  )
}

export default function FileGallery({
  entries,
  prefix,
  storage,
  page,
  hasNext,
  loading,
  failed,
  retry,
  thumbnails,
}: Props) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const [strip, setStrip] = useState(true)
  const [inspect, setInspect] = useState(false)
  const [info, setInfo] = useState(false)
  const [view, saveView] = useState(fit)
  const surface = useRef<HTMLDivElement>(null)
  const images = useMemo(() => galleryFiles(entries), [entries])
  const files = useMemo(() => new Map(images.map((e) => [basenameOf(e.key), e])), [images])
  const names = Array.from(files.keys())
  const ref = galleryName(params.get('against'))
  const requested = galleryName(params.get('gallery'))
  const edge = params.has('lastImage') ? names.slice().reverse() : names
  const name = requested || (!loading && !failed && edge.find((n) => n !== ref)) || ''
  const pair = readPair(params, name)
  const index = names.indexOf(name)
  const choices = Array.from(new Set([name, ref, ...names, pair?.analysis?.region?.field ?? ''].filter(Boolean)))
  const items = choices.map((field) => ({ field, index: 1, path: prefix + field }))
  const src = (n: string) => proxyUrl(prefix + n, storage, files.get(n)?.last_modified)
  const current = src(name)
  const previous = galleryStep(names, name, ref, -1, page, hasNext)
  const next = galleryStep(names, name, ref, 1, page, hasNext)
  const jpeg = /\.jpe?g$/i.test(name)
  const locked = loading || failed
  function replace(p: URLSearchParams) {
    setParams(p, { replace: true, flushSync: true })
  }
  function move(delta: -1 | 1) {
    const step = delta === 1 ? next : previous
    if (locked || !step) return
    const p = new URLSearchParams(params)
    p.set('page', String(step.page))
    p.set('gallery', step.name)
    if (!step.name && delta < 0) p.set('lastImage', '1')
    else p.delete('lastImage')
    replace(p)
  }
  useGlobalShortcut('arrowleft', (e) => {
    e.preventDefault()
    move(-1)
  })
  useGlobalShortcut('arrowright', (e) => {
    e.preventDefault()
    move(1)
  })
  // Freeze the landing image in shared links, independent of local sort order.
  useEffect(() => {
    if (name && !requested) {
      const p = new URLSearchParams(params)
      p.set('gallery', name)
      p.delete('lastImage')
      setParams(p, { replace: true })
    }
  }, [name, requested, params, setParams])
  const before = previous?.name
  const after = next?.name
  useEffect(() => {
    if (loading || failed) return
    const warm = [before, after].flatMap((n) => {
      const entry = n && files.get(n)
      if (!entry || entry.size > 2 * 1024 * 1024) return []
      const image = new Image()
      image.fetchPriority = 'low'
      image.src = proxyUrl(entry.key, storage, entry.last_modified)
      return [image]
    })
    return () => warm.forEach((image) => image.removeAttribute('src'))
  }, [before, after, files, storage, loading, failed])
  async function share() {
    if (await copyText(window.location.href)) toast.success(tr("Gallery link copied"))
    else window.prompt(tr("Copy gallery link"), window.location.href)
  }
  const offset = Math.max(0, Math.min(index - 4, names.length - 9))
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) replace(galleryParams(params, null))
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:max-w-none"
      >
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b p-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tr("Close gallery")}
            onClick={() => replace(galleryParams(params, null))}
          >
            <X />
          </Button>
          <DialogTitle title={name} className="min-w-16 flex-1 truncate text-sm">
            {name || tr("Gallery")}
          </DialogTitle>
          <DialogDescription className="px-1 text-xs tabular-nums">
            {tr("Page")} {page}
            {!locked && index >= 0 ? ' · ' + (index + 1) + ' / ' + names.length : ''}
          </DialogDescription>
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!name && !ref}
              title={ref ? tr("Unpin B") : tr("Pin as B, then browse another image")}
              aria-label={ref ? tr("Unpin reference") : tr("Pin reference")}
              aria-pressed={!!ref}
              className="aria-pressed:bg-selection"
              onClick={() => replace(galleryParams(params, name, ref ? undefined : name))}
            >
              <Pin />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("Inspect pixels")}
              title={tr("Inspect pixels")}
              aria-pressed={inspect}
              onClick={() => setInspect(!inspect)}
            >
              <Pipette />
            </Button>
            {jpeg && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={tr("JPEG camera info")}
                title={tr("JPEG camera info")}
                aria-pressed={info}
                onClick={() => setInfo(!info)}
              >
                <Info />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              title={tr("Toggle filmstrip")}
              aria-label={tr("Toggle filmstrip")}
              aria-pressed={strip}
              onClick={() => setStrip(!strip)}
            >
              <Film />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              title={tr("Copy gallery link")}
              aria-label={tr("Copy gallery link")}
              disabled={!name}
              onClick={share}
            >
              <Link2 />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={tr("Previous image")}
              disabled={locked || !previous}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label={tr("Next image")}
              disabled={locked || !next}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
        {failed && name && (
          <div className="text-center text-xs" role="status">
            {tr("Failed to load directory.")}{' '}
            <button className="underline" onClick={retry}>
              {tr("Retry listing")}
            </button>
          </div>
        )}
        {ref && !pair && (
          <div className="truncate bg-muted p-1 text-center text-xs">
            {tr("Pinned B ·")} {ref} {tr("· Choose another image to compare")}
          </div>
        )}
        {info && jpeg && <Camera src={current} versioned={!!files.get(name)?.last_modified} />}
        {inspect && <PixelInspector key={JSON.stringify([name, ref])} surface={surface} />}
        <div className="relative flex min-h-0 flex-1 flex-col" ref={surface}>
          {name ? (
            pair ? (
              <ImageCompare
                items={items}
                first={{ field: name, index: 1 }}
                comparison={pair}
                immersive={false}
                initialView={view}
                saveView={saveView}
                fileSource={(item) => ({
                  ok: true,
                  url: src(item.field),
                  key: item.path,
                  rendered: item.field,
                })}
                change={(first, c) =>
                  replace(galleryParams(params, first.field, c?.second.field, c))
                }
              />
            ) : (
              <ImagePreview key={name} fileKey={prefix + name} storage={storage} src={current} />
            )
          ) : (
            <div className="m-auto p-2 text-sm" role="status">
              {loading ? (
                <Loader2 className="animate-spin" aria-label={tr("Loading page")} />
              ) : failed ? (
                <Button onClick={retry}>{tr("Retry listing")}</Button>
              ) : (
                tr("No other images on this page. Use the arrows to change pages.")
              )}
            </div>
          )}
        </div>
        {strip && !locked && images.length > 0 && (
          <div
            role="group"
            aria-label={tr("Filmstrip")}
            className="flex shrink-0 justify-center gap-1 border-t p-1"
          >
            {images.slice(offset, offset + 9).map((e) => {
              const n = basenameOf(e.key)
              const url =
                e.size <= GRID_THUMB_MIN_BYTES
                  ? src(n)
                  : thumbnails && canThumbnail(extensionOf(n))
                    ? thumbUrl(e.key, { storage, width: 320, version: e.last_modified })
                    : null
              return (
                <button
                  key={e.key}
                  aria-label={tr("Show") + " " + n}
                  aria-pressed={n === name}
                  title={n}
                  disabled={n === ref}
                  className="relative h-12 min-w-0 max-w-20 flex-1 overflow-hidden rounded border bg-muted text-xs aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary"
                  onClick={() => replace(galleryParams(params, n, ref, pair))}
                >
                  <span className="block truncate">{n}</span>
                  {url && (
                    <img
                      key={url}
                      alt=""
                      src={url}
                      onError={(e) => (e.currentTarget.hidden = true)}
                      className="absolute inset-0 h-full w-full bg-muted object-contain"
                    />
                  )}
                  {n === ref && <span className="absolute top-0 left-0 bg-background px-1">B</span>}
                </button>
              )
            })}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
