import { formatCell } from '@/lib/parquet'
import { fieldValue } from '@/lib/nested-fields'
import { useEffect, useRef, useState } from 'react'
import { cardPair, shareUrl, type Comparison, type ImagePosition } from '@/lib/dataset-viewer'
import { Loader2, Check, Scan, Columns2, Braces, Copy, Link2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { copyText } from '@/lib/clipboard'
import { rowJson } from '@/lib/card-view'
import { imagePaths, resolveImage } from '@/lib/image-setup'
import type { CardImageSettings } from './CardImages'

async function copy(text: string) {
  if (await copyText(text)) {
    toast.success('Copied to clipboard')
  } else {
    toast.error('Clipboard unavailable. Select and copy the text in Raw JSON.')
  }
}

export type RowFocus = (image: ImagePosition, comparison?: Comparison) => void

export function RowActions({ loadFull, index, row, images, pins, onFocusRecord }: {
  pins?: string[]
  onFocusRecord?: RowFocus
  loadFull?: () => Promise<Record<string, unknown>>
  index: number
  row: Record<string, unknown>
  images?: CardImageSettings
}) {
  const { first, second } = cardPair(row, images?.fields ?? [])
  const [copied, setCopied] = useState<{ kind: 'link' | 'json' } | null>(null)
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(null), 1500)
    return () => window.clearTimeout(timer)
  }, [copied])
  const lastCopy = useRef(0)
  async function copyAction(kind: 'link' | 'json', text: string | (() => Promise<string>)) {
    const request = ++lastCopy.current
    setCopied(null)
    const ok = await copyText(text)
    if (!mounted.current || request !== lastCopy.current) return
    if (ok) setCopied({ kind })
    else toast.error('Copy failed. Try Raw JSON to copy manually.')
  }
  const [json, setJson] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  async function show(copyOnly: boolean) {
    if (loading) return
    if (loadFull) setLoading(true)
    try {
      if (copyOnly) {
        await copyAction('json', loadFull ? async () => rowJson(await loadFull()) : rowJson(row))
      } else {
        const text = rowJson(loadFull ? await loadFull() : row)
        if (mounted.current) setJson(text)
      }
    } catch {
      toast.error('Unable to load row JSON. Try again.')
    } finally {
      if (mounted.current) setLoading(false)
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-0.5 text-xs text-muted-foreground">
      <Button type="button" size="xs" variant="ghost" className="px-1 font-mono tabular-nums"
        title="Copy link to row" aria-label={'Copy link to row ' + (index + 1)}
        onClick={() => void copyAction('link', shareUrl(window.location.href, index + 1))}>
        #{(index + 1).toLocaleString()} {copied?.kind === 'link' ? <Check className="text-primary" /> : <Link2 />}
      </Button>
      <PinnedFields pins={pins} row={row} />
      {onFocusRecord && <>
        {first && second && <Button type="button" variant="ghost" size="xs" data-card-action="compare"
          aria-label="Compare images" title="Compare images (C)" onClick={() => onFocusRecord(first,
            { mode: 'split', second, showB: false, divider: 50 })}><Columns2 /><span className="hidden @[30rem]:inline">Compare</span></Button>}
        <Button type="button" variant="ghost" size="icon-xs" data-card-action="focus"
          aria-label="Focus record" title="Focus record (Enter)"
          onClick={() => onFocusRecord(first ?? { field: images?.fields[0] ?? '', index: 1 })}><Scan /></Button>
      </>}
      <Dialog open={json !== null} onOpenChange={(open) => open ? show(false) : setJson(null)}>
        <DialogTrigger asChild>
          <Button type="button" size="xs" variant="ghost" disabled={loading} data-card-action="json" aria-label="Raw JSON" title="View raw JSON and image paths (R)">
            {loading ? <span role="status"><Loader2 className="animate-spin" /><span className="sr-only">Loading…</span></span> : <Braces />} <span className="hidden @[24rem]:inline">Raw JSON</span>
          </Button>
        </DialogTrigger>
        {json !== null && (
          <DialogContent className="flex max-h-[90dvh] flex-col sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>Raw JSON · #{index + 1}</DialogTitle>
              <DialogDescription>All fields in the parsed record, including hidden fields.</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-auto">
              {images && <ImagePaths settings={images} row={row} />}
              <pre className="rounded-md bg-muted/60 p-3 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere]">{json}</pre>
            </div>
            <Button className="self-end" onClick={() => void copy(json)}><Copy /> Copy row JSON</Button>
          </DialogContent>
        )}
      </Dialog>
      <Button type="button" size="icon-xs" variant="ghost" aria-label={'Copy row ' + (index + 1) + ' JSON'}
        disabled={loading} title="Copy row JSON" onClick={() => show(true)}>{copied?.kind === 'json' ? <Check className="text-primary" /> : <Copy />}</Button>
      <span role="status" className="sr-only">{copied && (copied.kind === 'link' ? 'Row link copied' : 'Row JSON copied')}</span>
    </div>
  )
}

function ImagePaths({ settings: { fields, baseFor }, row }: { settings: CardImageSettings; row: Record<string, unknown> }) {
  const [limit, setLimit] = useState(6)
  return (
    <details className="mb-2 rounded-md border p-2">
      <summary className="cursor-pointer text-sm font-medium">Image paths</summary>
      {fields.map((name) => {
        const base = baseFor(name)
        const value = fieldValue(row, name)
        return (
          <div key={name} className="mt-2">
            <div className="truncate text-xs font-medium">{name}</div>
            {imagePaths(value, limit).map((path, i) => {
              const result = resolveImage(base, path)
              return (
                <div key={i} className="border-t py-1">
                  <PathLine label="Original" path={path} />
                  {base.ok && result.ok && result.key && (
                    <PathLine label="Resolved" path={base.target.name + ':/' + result.key} />
                  )}
                  {!result.ok && <span className="text-xs text-destructive">{result.reason}</span>}
                </div>
              )
            })}
            {Array.isArray(value) && value.length > limit &&
              <Button size="sm" variant="ghost" onClick={() => setLimit(limit + 6)}>More paths</Button>}
          </div>
        )
      })}
    </details>
  )
}

function PathLine({ label, path }: { label: string; path: string }) {
  return (
    <div className="flex flex-wrap items-center gap-0.5 text-xs">
      <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
      <code className="min-w-0 flex-1 break-all">{path}</code>
      <Button size="icon-sm" variant="ghost" aria-label={'Copy ' + label.toLowerCase() + ' path'}
        onClick={() => void copy(path)}><Copy /></Button>
    </div>
  )
}

export function PinnedFields({ pins, row }: { pins?: string[]; row: Record<string, unknown> }) {
  return (
    <div className="flex min-w-0 flex-1 gap-2 overflow-hidden text-xs text-muted-foreground">
      {pins?.map(name => {
        const value = fieldValue(row, name)
        const text = value == null ? '—' : typeof value === 'object' ? Array.isArray(value) ? '[' + value.length + ']' : '{…}' : formatCell(value)
        return <span key={name} className="truncate" title={name + ': ' + text}>
          {name} <strong className="font-medium text-foreground tabular-nums">{text}</strong>
        </span>
      })}
    </div>
  )
}
