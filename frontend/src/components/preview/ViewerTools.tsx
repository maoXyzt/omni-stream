import { useTr } from '@/i18n'
import { useEffect, useState, type RefObject } from 'react'
import { Copy, Download, Ellipsis, FolderOpen, Pipette, Scan, EyeOff, Lock, Keyboard, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useFileStat } from '@/hooks/use-storage'
import { copyText } from '@/lib/clipboard'
import { formatBytes } from '@/lib/format'
import { aspectRatio, copyPixels, folderLink, imagePoint } from '@/lib/image-inspection'
import { absolutePathOf, basenameOf, extensionOf } from '@/lib/path'
import { resolveImage } from '@/lib/image-setup'
import type { DatasetImage } from '@/lib/dataset-viewer'
import type { StorageDescriptor } from '@/types/storage'
import type { CardImageSettings } from './CardImages'

type Surface = RefObject<HTMLDivElement | null>

function FileActions({ storage, file, url, image, side }: {
  storage: StorageDescriptor
  file: string
  url: string
  image?: HTMLImageElement
  side: string
}) {
  const tr = useTr()
  const { data } = useFileStat(file, storage.name)
  const path = absolutePathOf(storage, file) ?? storage.name + ':/' + file
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!image) return
    const loaded = () => refresh(v => v + 1)
    image.addEventListener('load', loaded)
    if (image.complete) loaded()
    return () => image.removeEventListener('load', loaded)
  }, [image])
  const w = image?.naturalWidth
  const h = image?.naturalHeight
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuLabel className="max-w-64 truncate" title={path}>{side}{basenameOf(file)}</DropdownMenuLabel>
      <p className="px-2 pb-1 font-mono text-xs text-muted-foreground">
        {[extensionOf(file)?.toUpperCase(), w && h ? w + '×' + h + ' · ' + aspectRatio(w, h) : null,
          data?.size !== undefined && formatBytes(data.size)].filter(Boolean).join(' · ')}
      </p>
      <DropdownMenuItem asChild><a href={url} download={basenameOf(file)}><Download /> {tr("Download original")}</a></DropdownMenuItem>
      <DropdownMenuItem disabled={!w} onSelect={async () => {
        if (image && await copyPixels(image)) toast.success(tr("Image copied"))
        else toast.error(tr("Cannot copy image. Check clipboard access or download the original (copy limit 16 MP)."))
      }}><Copy /> {tr("Copy image")}</DropdownMenuItem>
      <DropdownMenuItem onSelect={async () => {
        if (await copyText(path)) toast.success(tr("Path copied"))
        else toast.error(tr("Clipboard unavailable"))
      }}><Link2 /> {tr("Copy resolved path")}</DropdownMenuItem>
      <DropdownMenuItem asChild>
        <a href={folderLink(storage.name, file)} target="_blank" rel="noreferrer"><FolderOpen /> {tr("Open containing folder")}</a>
      </DropdownMenuItem>
    </>
  )
}

export function ViewerTools({ startBlind, surface, items, baseFor, inspect, toggleInspect, toggleHelp, locked, toggleLock, immerse }: {
  startBlind?: () => void
  surface: Surface
  items: (DatasetImage | undefined)[]
  baseFor: CardImageSettings['baseFor']
  locked: boolean
  toggleLock: () => void
  inspect: boolean
  toggleInspect: () => void
  toggleHelp: () => void
  immerse: () => void
}) {
  const tr = useTr()
  const [images, setImages] = useState<HTMLImageElement[]>([])
  return (
    <DropdownMenu onOpenChange={open => setImages(open ? Array.from(surface.current?.querySelectorAll<HTMLImageElement>('img[data-original]') ?? []) : [])}>
      <DropdownMenuTrigger asChild>
        <Button size="icon-sm" variant="ghost" title={tr("Image tools")} aria-label={tr("Image tools")}><Ellipsis /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[75dvh] overflow-y-auto">
        {startBlind && <DropdownMenuItem className="min-[380px]:hidden" onSelect={startBlind}><EyeOff /> {tr("Blind test")}</DropdownMenuItem>}
        <DropdownMenuItem className="sm:hidden" onSelect={toggleLock}><Lock /> {locked ? tr("Unlock") : tr("Lock")} {tr("viewport")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={toggleInspect}><Pipette /> {inspect ? tr("Hide") : tr("Show")} {tr("pixel inspector")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={immerse}><Scan /> {tr("Immersive view (V)")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={toggleHelp}><Keyboard /> {tr("Shortcuts (?)")}</DropdownMenuItem>
        {items.map((item, i) => {
          if (!item) return null
          const base = baseFor(item.field)
          const result = resolveImage(base, item.path)
          if (!base.ok || !result.ok || !result.key || result.embeddedThumbnail) return null
          const side = i ? 'B' : 'A'
          return <FileActions key={side} side={items.length > 1 ? side + ' · ' : ''} storage={base.target}
            file={result.key} url={result.url} image={images.find(img => img.dataset.original === side)} />
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function PixelInspector({ surface }: { surface: Surface }) {
  const tr = useTr()
  const [text, setText] = useState('')
  useEffect(() => {
    const el = surface.current
    if (!el) return
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    let frame = 0
    function clear() {
      cancelAnimationFrame(frame)
      setText('')
    }
    function sample(e: PointerEvent) {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const labels: string[] = []
        for (const img of el!.querySelectorAll<HTMLImageElement>('img[data-original]')) {
          if (img.closest('[data-panel][aria-hidden="true"]')) continue
          const rect = img.closest('[data-panel], [data-image-viewport]')?.getBoundingClientRect()
          if (rect && (e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom)) continue
          const point = imagePoint(img.getBoundingClientRect(), img.naturalWidth, img.naturalHeight,
            e.clientX, e.clientY, Number(img.dataset.rotation ?? 0))
          if (!point || !ctx) continue
          const { col, row } = point
          const prefix = img.dataset.original + ' (' + col + ', ' + row + ') '
          const src = img.getAttribute('src') ?? ''
          const lance = src.startsWith('/api/lance/') || (src.startsWith('blob:') && img.dataset.lance === 'true')
          if (!lance && !src.startsWith('/api/proxy/')) {
            labels.push(prefix + tr("RGB unavailable"))
            continue
          }
          try {
            ctx.clearRect(0, 0, 1, 1)
            ctx.drawImage(img, col, row, 1, 1, 0, 0, 1, 1)
            const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
            labels.push(prefix + 'RGB ' + [r, g, b].join(', '))
          } catch {
            canvas.width = 1
            labels.push(prefix + tr("RGB unavailable"))
          }
        }
        setText(labels.join(' · '))
      })
    }
    el.addEventListener('pointermove', sample)
    el.addEventListener('pointerdown', sample)
    el.addEventListener('pointerleave', clear)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener('pointermove', sample)
      el.removeEventListener('pointerdown', sample)
      el.removeEventListener('pointerleave', clear)
    }
  }, [surface, tr])
  return <div className="border-b bg-muted px-2 py-1 text-center font-mono text-xs">{text || tr("Point at an image to inspect pixels")}</div>
}
