import { cn } from '@/lib/utils'
import { useState } from 'react'
import { imagePaths, resolveImage, type ImageBase } from '@/lib/image-setup'
import type { SrcResolution } from '@/lib/rows-paths'
import { Button } from '@/components/ui/button'
import { ResolvedImage } from './rows-widgets'

export type RepairImage = (field: string, value?: string) => void

// A shared link can select storage fields, but cannot opt the recipient into
// a network request to a third-party host.
export function SetupImage({ resolution, storage, onRepair, framed }: {
  resolution: SrcResolution
  storage: string
  framed?: boolean
  onRepair?: () => void
}) {
  const [approved, setApproved] = useState<string | null>(null)
  if (resolution.ok && !resolution.key && resolution.url !== approved) {
    return (
      <div className="flex min-w-0 flex-col items-start gap-1">
        <span className="break-all font-mono text-xs text-muted-foreground">{resolution.url}</span>
        <Button size="sm" variant="outline" className="h-auto max-w-full whitespace-normal py-1" onClick={() => setApproved(resolution.url)}>Load external image</Button>
      </div>
    )
  }
  return <ResolvedImage framed={framed} resolution={resolution} storage={storage} onRepair={onRepair} />
}

export interface CardImageSettings {
  fields: string[]
  base: ImageBase
  onRepair: RepairImage
}

export function CardImages({ row, settings }: {
  row: Record<string, unknown>
  settings: CardImageSettings
}) {
  const { fields, base, onRepair } = settings
  return (
    <div className="flex w-full min-w-0 flex-wrap items-start gap-3">
      {fields.map((field) => (
        <div key={field} className="w-full min-w-0">
          <div className="mb-1 truncate text-xs font-medium text-muted-foreground" title={field}>{field}</div>
          <ImageGroup value={Object.hasOwn(row, field) ? row[field] : undefined} base={base}
            repair={(path) => onRepair(field, path)} />
        </div>
      ))}
    </div>
  )
}

function ImageGroup({ value, base, repair }: {
  value: unknown
  base: ImageBase
  repair: (path?: string) => void
}) {
  const [limit, setLimit] = useState(6)
  const paths = imagePaths(value, limit)
  const more = Array.isArray(value) && value.length > limit
  return (
    <div className={cn('grid min-w-0 items-start gap-2', paths.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
      {!paths.length && <span className="text-xs text-muted-foreground">No image path</span>}
      {paths.map((path, index) => (
        <SetupImage framed key={JSON.stringify([index, path])} resolution={resolveImage(base, path)}
          storage={base.ok ? base.target.name : ''} onRepair={() => repair(path)} />
      ))}
      {more && <Button size="sm" variant="outline" className="col-span-full h-auto whitespace-normal py-1" onClick={() => setLimit(limit + 6)}>Show more images</Button>}
    </div>
  )
}
