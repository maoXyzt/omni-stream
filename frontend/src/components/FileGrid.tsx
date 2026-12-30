import { gridColumns, type GridSize } from '@/lib/grid-layout'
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
  size,
  fit,
  onSelect,
  selectedKeys,
  onSelectionToggle,
}: FileGridProps) {
  if (entries.length === 0) {
    return (
      <div className="py-10 text-center text-muted-foreground">
        Empty directory.
      </div>
    )
  }

  return (
    <div
      className="grid items-start gap-3"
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
