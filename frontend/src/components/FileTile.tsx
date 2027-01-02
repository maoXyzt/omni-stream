import { uiLabel, useTr } from '@/i18n'
import { memo, useState } from 'react'
import { ImageOff, Link2 } from 'lucide-react'

import { proxyUrl, thumbUrl } from '@/api/storage'
import { EntryContextMenu } from '@/components/EntryContextMenu'
import { InvisiblePathLabel } from '@/components/InvisiblePathLabel'
import { Checkbox } from '@/components/ui/checkbox'
import {
  colorForKey,
  dirVisual,
  iconForKey,
  previewableKind,
  typeLabelForEntry,
} from '@/components/preview/registry'
import { OBJECT_READ_PERMISSION_HINT } from '@/components/preview/PreviewLoadError'
import type { GridFit } from '@/hooks/use-grid-fit'
import { formatBytes } from '@/lib/format'
import { extensionOf } from '@/lib/path'
import { canThumbnail, GRID_THUMB_MIN_BYTES } from '@/lib/thumbnail'
import { getRovingEntryAction } from '@/lib/roving-navigation'
import { cn } from '@/lib/utils'
import type { FileEntry } from '@/types/storage'

interface FileTileProps {
  entry: FileEntry
  prefix: string
  storageName: string
  showInvisible: boolean
  /// True when the current listing is the root of an S3 multi-bucket
  /// storage. Directory tiles flip to the bucket visual at that depth.
  inBucketRoot: boolean
  gallery: boolean
  fit: GridFit
  onSelect: (entry: FileEntry) => void
  rovingTabIndex: 0 | -1
  /// When provided, the tile shows a checkbox in the top-left corner.
  selectionChecked?: boolean
  onSelectionToggle?: (entry: FileEntry, shiftKey: boolean) => void
}

// Memoized: a directory with 10k+ entries renders a tile per row, and the
// only props that ever change per-tile across a filter/sort/render cycle are
// the entry itself (stable reference within a page) and the parent's callback
// (now a useCallback in FileList). Memo + native title attribute together
// drop the dominant cost — 10k Radix Tooltip + 10k ResizeObserver
// subscriptions — to zero.
export const FileTile = memo(function FileTile({
  entry,
  prefix,
  storageName,
  showInvisible,
  inBucketRoot,
  gallery,
  fit,
  onSelect,
  rovingTabIndex,
  selectionChecked,
  onSelectionToggle,
}: FileTileProps) {
  const tr = useTr()
  const name = displayName(entry.key, prefix)
  const isImage = !entry.is_dir && previewableKind(entry.key) === 'image'
  const dir = dirVisual(entry.is_dir && inBucketRoot)
  const Icon = entry.is_dir ? dir.Icon : iconForKey(entry.key)
  const selectable = !entry.is_dir && onSelectionToggle !== undefined

  return (
    <EntryContextMenu entry={entry} storageName={storageName}>
      {/* Outer div carries `group` so hover/focus effects reach all children.
          `group-has-[:focus-visible]:` (Tailwind v4) fires when any focusable
          descendant — tile button or checkbox — receives keyboard focus, giving
          consistent ring/highlight without requiring the div itself to be
          natively focusable. The checkbox lives here as a sibling to the tile
          button so we avoid nesting two interactive elements. */}
      <div className="@container/tile group relative flex min-w-0 flex-col text-left">
        <button
          type="button"
          onClick={() => onSelect(entry)}
          // `title` gives us hover-tooltips for the (often) truncated caption
          // without per-tile Radix Tooltip mounts or a ResizeObserver-based
          // overflow check. Browsers only render the tooltip on hover delay, so
          // tiles the user never hovers cost nothing extra. UX trade-off: short
          // names that aren't actually truncated also get a redundant tooltip
          // on long hovers, which is acceptable.
          title={name}
          tabIndex={rovingTabIndex}
          onKeyDown={(e) => {
            if (
              getRovingEntryAction(
                e.key,
                e.target,
                e.currentTarget,
                selectable,
              ) !== 'select'
            ) {
              return
            }
            e.preventDefault()
            onSelectionToggle?.(entry, e.shiftKey)
          }}
          // Stable data attribute for roving focus navigation — queried by the
          // arrow-key handlers in FileList. Derived purely from `entry.key` so
          // it never causes React.memo to re-render.
          data-roving-key={entry.key}
          className={cn(
            'flex min-w-0 overflow-hidden rounded-lg border text-left transition-colors hover:border-primary/40 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            gallery ? 'flex-col' : 'h-16 items-center gap-2 bg-muted/20 px-2 py-2',
            selectable && !gallery && 'pl-8 pointer-coarse:pl-11',
            selectionChecked && 'border-primary bg-selection hover:border-primary hover:bg-selection-hover',
          )}
        >
          <div className={cn(
            'flex shrink-0 items-center justify-center overflow-hidden',
            gallery ? 'aspect-square w-full bg-muted/40' : 'size-8 rounded',
            !gallery && selectable && !isImage && 'hidden size-5 @min-[10.5rem]/tile:flex pointer-coarse:@max-[12rem]/tile:hidden',
            !gallery && isImage && 'size-6 @min-[12rem]/tile:size-9',
          )}>
            {isImage ? (
              <ImageContent entry={entry} storageName={storageName} alt="" fit={fit} />
            ) : (
              <Icon className={cn(gallery ? 'size-10' : 'size-5', entry.is_dir ? dir.color : colorForKey(entry.key))} />
            )}
          </div>
          <div className={cn('flex min-w-0 flex-1 flex-col gap-0.5 text-sm', gallery && 'w-full px-3 py-2')}>
            <InvisiblePathLabel value={name} keepExtension={!entry.is_dir} showInvisible={showInvisible} />
            {entry.is_dir && gallery && (
              <span className="text-xs text-muted-foreground">{uiLabel(tr, typeLabelForEntry(entry.key, true, inBucketRoot))}</span>
            )}
            {!entry.is_dir && (
              <span className="flex gap-1 text-xs text-muted-foreground">
                <span className="truncate">{uiLabel(tr, typeLabelForEntry(entry.key, false))}</span>
                <span className="shrink-0">· {formatBytes(entry.size)}</span>
              </span>
            )}
          </div>
          {entry.is_symlink && (
            <Link2 aria-label={tr("symlink")} className="absolute right-1 top-1 size-3.5 rounded-full bg-background" />
          )}
        </button>
        {/* Selection checkbox — top-left overlay, sibling to the tile button so
            no interactive element is nested inside another. Visible on hover,
            focus, or when checked. */}
        {selectable && (
          <div
            className={cn(
              'absolute z-10 flex transition-opacity duration-150',
              gallery ? 'left-1.5 top-1.5' : 'left-2 top-1/2 -translate-y-1/2 pointer-coarse:left-0',
              selectionChecked
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100',
              'pointer-coarse:opacity-100',
            )}
            onClick={(e) => {
              e.stopPropagation()
              onSelectionToggle(entry, e.shiftKey)
            }}
          >
            <Checkbox
              checked={selectionChecked ?? false}
              aria-label={tr("Select {0}", name)}
              tabIndex={-1}
              className="before:bg-background/90 before:shadow-sm"
            />
          </div>
        )}
      </div>
    </EntryContextMenu>
  )
})

interface ImageContentProps {
  entry: FileEntry
  storageName: string
  alt: string
  fit: GridFit
}

function ImageContent({ entry, storageName, alt, fit }: ImageContentProps) {
  const tr = useTr()
  const [loaded, setLoaded] = useState(false)
  const [errored, setErrored] = useState(false)
  const [usingFallback, setUsingFallback] = useState(false)

  const ext = extensionOf(entry.key)
  const useThumb = canThumbnail(ext) && entry.size > GRID_THUMB_MIN_BYTES
  const src =
    useThumb && !usingFallback
      ? thumbUrl(entry.key, {
          storage: storageName || undefined,
          width: 320,
          version: entry.last_modified,
        })
      : proxyUrl(entry.key, storageName || undefined, entry.last_modified)

  if (errored) {
    return (
      <div
        className="flex size-full flex-col items-center justify-center gap-1 text-muted-foreground"
        title={tr("Preview unavailable. {0}", tr(OBJECT_READ_PERMISSION_HINT))}
      >
        <ImageOff className="size-10" />
        <span className="text-[10px]">{tr("Preview unavailable")}</span>
      </div>
    )
  }

  function handleError() {
    // First failure on the thumb URL — could be 404 (thumbnails disabled),
    // 415 (server refused this format), or generation error. Retry once with
    // the original via proxy so the grid degrades gracefully.
    if (!usingFallback && useThumb) {
      setUsingFallback(true)
      setLoaded(false)
      return
    }
    setErrored(true)
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn(
        'size-full motion-safe:transition-[opacity,scale] motion-safe:duration-200',
        // Tailwind has no runtime-dynamic `object-${fit}` form — the
        // strings need to be literals so the JIT keeps them. Two states
        // mean a simple ternary suffices.
        fit === 'cover' ? 'object-cover' : 'object-contain',
        loaded ? 'opacity-100' : 'opacity-0',
        // `overflow-hidden` on the parent clips the overflow, so the image
        // zooms within the tile box without changing layout.
        'motion-safe:group-hover:scale-[1.025]',
      )}
      onLoad={() => setLoaded(true)}
      onError={handleError}
    />
  )
}

function displayName(key: string, prefix: string): string {
  const rel = key.startsWith(prefix) ? key.slice(prefix.length) : key
  return rel.replace(/\/+$/, '') || key
}
