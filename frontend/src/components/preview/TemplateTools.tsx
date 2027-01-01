import { TemplateGallery } from './TemplateGallery'
import { DelayedPreview } from './ImageSetupDialog'
import { SetupImage } from './CardImages'
import { useRef, useState } from 'react'
import { Download, Upload, Loader2, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { imageLocations, imagePaths, resolveImage } from '@/lib/image-setup'
import { fieldValue } from '@/lib/nested-fields'
import { rankFields } from '@/lib/card-view'
import { formatCell } from '@/lib/parquet'
import type { Snapshot } from '@/lib/view-presets'
import type { StorageDescriptor } from '@/types/storage'
import { serializeTemplate, exportTemplate, matchTemplate, parseTemplate, resolveTemplate, templateFields, templateLimit, type ViewTemplate } from '@/lib/view-template'

interface Props {
  pageFailure?: { message: string; retry: () => void }
  current: Snapshot | null
  name: string
  storage: string
  file: string
  columns: string[]
  rows: Record<string, unknown>[]
  storages?: StorageDescriptor[]
  ready: boolean
  apply: (view: Snapshot) => void
}

export function TemplateTools(props: Props) {
  const [online, setOnline] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [template, choose] = useState<ViewTemplate | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function load(file: File) {
    setBusy(true)
    setError('')
    try {
      if (file.size > templateLimit) throw new Error('Template exceeds 32 KiB.')
      choose(parseTemplate(await file.text()))
    } catch (e) {
      setError(e instanceof SyntaxError ? 'Invalid JSON file.' : String(e))
    } finally {
      setBusy(false)
    }
  }
  function download() {
    if (!props.current) return
    setError('')
    try {
      const data = exportTemplate(props.current, props.name || 'Card view')
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([serializeTemplate(data)], { type: 'application/json' }))
      try {
        link.download = data.name + '.json'
        document.body.append(link)
        link.click()
      } finally {
        link.remove()
        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      }
    } catch (e) { setError(String(e)) }
  }
  return <div className="space-y-2 border-t pt-2 text-xs">
    {template ? <TemplateSetup {...props} template={template} cancel={() => choose(null)} />
      : online ? <TemplateGallery columns={props.ready ? props.columns : []} close={() => setOnline(false)}
        preview={(value, cancel) => <TemplateSetup {...props} template={value} cancel={cancel} />} /> : <>
      <div className="flex flex-wrap gap-1">
        <input type="file" hidden ref={input} accept=".json,application/json" onChange={e => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) void load(file)
        }} />
        <Button size="xs" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}Import template
        </Button>
        <Button size="xs" variant="ghost" disabled={!props.current} onClick={download}><Download />Export template</Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => { setError(''); setOnline(true) }}>
          <Globe />Browse online templates (GitHub)
        </Button>
      </div>
      <p className="text-muted-foreground">Export uses the view name above, layout and fields. Storage paths and rules stay out.</p>
    </>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
  </div>
}

function TemplateSetup({ pageFailure, template, columns, rows, storage, file, storages, ready, cancel, apply }: Props & {
  template: ViewTemplate
  cancel: () => void
}) {
  const [edits, setEdits] = useState(new Map<string, string>())
  const [target, setTarget] = useState(storage)
  const [root, setRoot] = useState('')
  const mapping = matchTemplate(template, columns)
  for (const [key, value] of edits) mapping.set(key, columns.includes(value) ? value : '')
  const view = resolveTemplate(template, mapping, target, root)
  const locations = view?.images && imageLocations(view.images, storages ?? [], file, storage)
  const sample = rows[0]
  const preview = view && sample ? [...new Set([...(view.images?.fields ?? []), ...view.pins ?? [],
    ...(view.fields ?? rankFields(Object.keys(sample)).slice(0, 4))])] : []
  const select = 'min-w-0 rounded-md border bg-background px-1 py-1'
  return <div className="space-y-2">
    <strong className="break-all text-sm">{template.name}</strong>
    <p>{template.description && template.description + ' · '}{template.layout ?? 'list'}</p>
    {templateFields(template).map(field => <label key={field} className="grid grid-cols-[2fr_3fr] items-center gap-2">
      <span className="break-all">{field}{template.images?.includes(field) && ' (image)'}</span>
      <select className={select} value={mapping.get(field) ?? ''} onChange={e => setEdits(new Map(edits).set(field, e.target.value))}>
        <option value="">Choose field…</option>
        {columns.map(c => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>)}
    {!!template.images?.length && <div className="flex flex-wrap items-center gap-1">
      <select className={select} aria-label="Image storage" value={target} onChange={e => setTarget(e.target.value)}>
        {storages?.filter(s => s.valid).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>
      <Input className="min-w-36 flex-1" aria-label="Image root" placeholder="Image root (optional)" value={root} onChange={e => setRoot(e.target.value)} />
    </div>}
    {pageFailure ? <div role="alert" className="break-all text-destructive">{pageFailure.message}
      <Button size="xs" variant="outline" onClick={pageFailure.retry}>Retry</Button></div>
      : !ready ? <p>Waiting for the current page…</p> : !view ? <p>Choose a different column for each field.</p>
      : locations?.problem ? <p role="alert">{locations.problem.reason}</p>
      : sample && <div className="space-y-1 rounded-md bg-muted/50 p-2">
        <strong>Preview · first row on this page</strong>
        {preview.map(field => {
          const value = fieldValue(sample, field)
          const path = imagePaths(value, 1)[0]
          const image = locations && view.images?.fields.includes(field) && path && resolveImage(locations.baseFor(field), path)
          return <div key={field} className="break-all [&_img]:max-h-24">
            {image && image.ok
              ? <DelayedPreview key={image.url}><SetupImage resolution={image} storage={target} /></DelayedPreview>
              : <span className="line-clamp-2">{field} · {formatCell(value)}</span>}
          </div>
        })}
      </div>}
    <div className="flex justify-end gap-1">
      <Button size="xs" variant="ghost" onClick={cancel}>Cancel</Button>
      <Button size="xs" disabled={!!pageFailure || !ready || !view || !!locations?.problem} onClick={() => view && apply(view)}>Apply template</Button>
    </div>
  </div>
}
