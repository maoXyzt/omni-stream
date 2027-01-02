import { useTr } from '@/i18n'
import type { ReactNode } from 'react'
import type { conversation, Turn } from '@/lib/conversation'
import { collectImages, type DatasetImage } from '@/lib/dataset-viewer'
import { resolveImage } from '@/lib/image-setup'
import { cn } from '@/lib/utils'
import { SetupImage, type CardImageSettings } from './CardImages'

export function Conversation({ row, images, onOpen, parsed }: {
  parsed: ReturnType<typeof conversation>
  row: Record<string, unknown>
  images?: CardImageSettings
  onOpen?: (image: DatasetImage) => void
}) {
  const tr = useTr()
  const { history, chosen, rejected } = parsed
  const items = images ? collectImages(row, images.fields).items : []
  const used = new Set<DatasetImage>()
  const standalone = items.filter(item => item.field === 'image' || item.field === 'images')
  let placeholder = 0
  const byPath = new Map<string, DatasetImage[]>()
  for (const image of items) {
    const queue = byPath.get(image.path) ?? []
    queue.push(image)
    byPath.set(image.path, queue)
  }
  function picture(image: DatasetImage) {
    if (!images) return null
    const base = images.baseFor(image.field)
    return <div key={JSON.stringify([image.field, image.index])} className="w-full max-w-sm [--tile-height:var(--media-height)]">
      <SetupImage framed resolution={resolveImage(base, image.path)} storage={base.ok ? base.target.name : ''}
        onOpen={onOpen && (() => onOpen(image))} onRepair={images.onRepair && (() => images.onRepair?.(image.field, image.path))} />
    </div>
  }
  function thread(messages: Turn[]) {
    return messages.map(({ role, parts, source }, i) => {
      const blocks: ReactNode[] = []
      for (const part of parts) {
        if ('text' in part) {
          for (const text of part.text.split(/(<image>)/)) {
            if (!text) continue
            if (text === '<image>' && standalone[placeholder]) {
              const image = standalone[placeholder++]
              used.add(image)
              blocks.push(picture(image))
            } else {
              blocks.push(<p key={blocks.length} className={cn('whitespace-pre-wrap [overflow-wrap:anywhere]',
                text.length > 40 && 'basis-full')}>{text}</p>)
            }
          }
          continue
        }
        const field = source + part.property
        const match = byPath.get(part.image)?.find(item => !used.has(item) &&
          ['', '.url', '.path', '.uri', '.src'].some(suffix => item.field === field + suffix))
        if (match) {
          used.add(match)
          blocks.push(picture(match))
        } else {
          blocks.push(<p key={blocks.length} className="break-all font-mono text-xs text-muted-foreground">{tr("Image ·")} {part.image}</p>)
        }
      }
      return (
        <div key={i} className={cn('min-w-0 space-y-1 rounded-md border-l-2 px-3 py-2 text-sm',
          role === 'user' ? 'border-primary bg-primary/5' : role === 'system' ? 'border-amber-500 bg-muted/60' : 'bg-muted/30')}>
          <h4 className="break-all text-xs font-semibold capitalize text-muted-foreground">{role}</h4>
          <div className="flex min-w-0 flex-wrap items-start gap-2">{blocks}</div>
        </div>
      )
    })
  }
  const main = thread(history)
  const good = thread(chosen)
  const bad = thread(rejected)
  const extra = items.filter(item => !used.has(item))
  return <section aria-label={tr("Conversation")} className="min-w-0 space-y-2">
    {!!extra.length && <div className="grid grid-cols-1 gap-2 @md:grid-cols-2">{extra.slice(0, 4).map(picture)}
      {extra.length > 4 && onOpen && <button type="button" className="text-xs underline" onClick={() => onOpen(extra[4])}>+{extra.length - 4} {tr("images")}</button>}
    </div>}
    {main}
    {!!(good.length || bad.length) && <div className="grid gap-2 @xl:grid-cols-2">
      <div className="min-w-0 space-y-1"><h3 className="text-xs font-medium">{tr("Chosen")}</h3>{good.length ? good : '—'}</div>
      <div className="min-w-0 space-y-1"><h3 className="text-xs font-medium">{tr("Rejected")}</h3>{bad.length ? bad : '—'}</div>
    </div>}
  </section>
}
