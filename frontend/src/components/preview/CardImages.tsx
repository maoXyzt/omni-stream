import { useTr } from '@/i18n'
import { fieldValue } from '@/lib/nested-fields'
import { cn } from '@/lib/utils'
import { useMemo, useState } from 'react'
import { recordDimensions } from '@/lib/card-image-loading'
import { collectImages, type DatasetImage } from '@/lib/dataset-viewer'
import { resolveImage, type ImageBase } from '@/lib/image-setup'
import type { SrcResolution } from '@/lib/rows-paths'
import { Button } from '@/components/ui/button'
import { ResolvedImage } from './rows-widgets'

export type RepairImage = (field: string, value?: string) => void

// A shared link can select storage fields, but cannot opt the recipient into
// a network request to a third-party host.
export function SetupImage({ resolution, storage, onRepair, framed, onOpen, dimensions }: {
  dimensions?: string
  onOpen?: () => void
  resolution: SrcResolution
  storage: string
  framed?: boolean
  onRepair?: () => void
}) {
  const tr = useTr()
  const [approved, setApproved] = useState<string | null>(null)
  if (resolution.ok && !resolution.key && resolution.url !== approved) {
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="break-all font-mono text-xs text-muted-foreground">{resolution.url}</span>
        <Button size="sm" variant="outline" className="h-auto max-w-full whitespace-normal py-1" onClick={() => setApproved(resolution.url)}>{tr("Load external image")}</Button>
      </div>
    )
  }
  return <ResolvedImage dimensions={dimensions} onOpen={onOpen} framed={framed} resolution={resolution} storage={storage} onRepair={onRepair} />
}

export interface CardImageSettings {
  fields: string[]
  baseFor: (field: string) => ImageBase
  onRepair?: RepairImage
}

export function CardImages({ row, settings, compact, onOpen }: {
  row: Record<string, unknown>
  settings: CardImageSettings
  compact?: boolean
  onOpen?: (image: DatasetImage) => void
}) {
  const tr = useTr()
  const { fields, baseFor, onRepair } = settings
  const limit = compact ? 1 : 4
  const { items, count } = useMemo(() => collectImages(row, fields, limit + 1), [row, fields, limit])
  if (!count) return <span className="text-xs text-muted-foreground">{tr("No image path")}</span>
  const visible = items.slice(0, limit)
  const multiple = visible.length > 1
  return (
    <div data-strip={visible.length === 3 || undefined} className={cn('grid min-w-0 gap-1', multiple ? 'grid-cols-2' : 'grid-cols-1',
      visible.length === 3 && '@[54rem]:grid-cols-3')}>
      {visible.map((image, i) => {
        const { path, field, index } = image
        const tall = visible.length === 3 && i === 0
        const half = visible.length > 2 && !tall
        const base = baseFor(field)
        const resolution = resolveImage(base, path)
        return (
          <div key={JSON.stringify([field, index, path])}
            className={cn('group/tile relative min-w-0', tall && 'row-span-2 @[54rem]:row-span-1',
              visible.length === 3 && '@[54rem]:[--tile-height:calc(var(--media-height)*0.52)]',
              half && '[--tile-height:calc((var(--media-height)-0.25rem)/2)]')}>
            <SetupImage framed dimensions={count === 1 ? recordDimensions(row) : undefined} resolution={resolution}
              storage={base.ok ? base.target.name : ''} onRepair={onRepair && (() => onRepair(field, path))}
              onOpen={onOpen && (() => onOpen(image))} />
            {resolution.ok && resolution.key && (!compact || count === 1) && (
              <span className="pointer-events-none absolute top-1 left-1 group-has-[[data-image-error]]/tile:hidden max-w-[90%] truncate rounded bg-background/80 px-1 text-[11px]">
                {field}{Array.isArray(fieldValue(row, field)) && ' · ' + index}
              </span>
            )}
            {i === limit - 1 && count > limit && onOpen && (
              <Button type="button" size="xs" variant="secondary"
                className="absolute right-1 bottom-1 z-20 shadow-sm group-has-[[data-image-error]]/tile:static group-has-[[data-image-error]]/tile:mt-1"
                aria-label={tr('View {0} more images', count - limit)}
                onClick={() => onOpen(items[limit])}>+{count - limit}</Button>
            )}
          </div>
        )
      })}
    </div>
  )
}
