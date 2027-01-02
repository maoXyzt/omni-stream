import { useTr } from '@/i18n'
import { Skeleton } from '@/components/ui/skeleton'
import { gridColumns, showGalleryTiles, type GridLayout, type GridSize } from '@/lib/grid-layout'
import { previewableKind } from './preview/registry'
import { FileTile } from '@/components/FileTile'
import type { GridFit } from '@/hooks/use-grid-fit'
import type { FileEntry } from '@/types/storage'

interface FileGridProps {
  entries: FileEntry[]
  prefix: string
  storageName: string
  showInvisible: boolean
  /// True when the current listing is the root of an S3 multi-bucket
  /// storage; tile renders use the bucket icon for directory entries
  /// instead of the regular folder one.
  inBucketRoot: boolean
  layout: GridLayout
  size: GridSize
  fit: GridFit
  onSelect: (entry: FileEntry) => void
  selectedKeys?: ReadonlySet<string>
  onSelectionToggle?: (entry: FileEntry, shiftKey: boolean) => void
}

export function FileGrid({
  entries,
  prefix,
  storageName,
  showInvisible,
  inBucketRoot,
  layout,
  size,
  fit,
  onSelect,
  selectedKeys,
  onSelectionToggle,
}: FileGridProps) {
  const tr = useTr()
  if (entries.length === 0) {
    return (
      <div className="py-10 text-center text-muted-foreground">
        {tr("Empty directory.")}
      </div>
    )
  }

  const gallery = showGalleryTiles(layout,
    entries.every((entry) => !entry.is_dir && previewableKind(entry.key) === 'image'),
  )
  return (
    <div
      className="grid items-start gap-2"
      style={{ gridTemplateColumns: gridColumns(size) }}
      // Marker for the roving arrow-key navigation in FileList: used to read
      // the computed column count at runtime via getComputedStyle.
      data-roving-grid
    >
      {entries.map((entry, index) => (
        <FileTile
          key={entry.key}
          entry={entry}
          prefix={prefix}
          storageName={storageName}
          showInvisible={showInvisible}
          inBucketRoot={inBucketRoot}
          gallery={gallery}
          fit={fit}
          onSelect={onSelect}
          selectionChecked={
            selectedKeys !== undefined ? selectedKeys.has(entry.key) : undefined
          }
          onSelectionToggle={onSelectionToggle}
          rovingTabIndex={index === 0 ? 0 : -1}
        />
      ))}
    </div>
  )
}

export function GridSkeleton({ size, layout }: Pick<FileGridProps, 'size' | 'layout'>) {
  // Automatic mode cannot know the file types until the listing arrives.
  const gallery = showGalleryTiles(layout, false)
  return (
    <div className="grid gap-2" style={{ gridTemplateColumns: gridColumns(size) }}>
      {Array.from({ length: 20 }, (_, i) => (
        <Skeleton key={i} className={gallery ? 'rounded-lg pb-14' : 'h-16 rounded-lg'}>
          {gallery && <div className="aspect-square w-full" />}
        </Skeleton>
      ))}
    </div>
  )
}
