import { UiError } from '@/i18n/ui-error'
import { useTr } from '@/i18n'
import { TemplateGallery } from './TemplateGallery'
import { DelayedPreview } from './ImageSetupDialog'
import { DefaultRowCard } from './DefaultRowCard'
import { useRef, useState } from 'react'
import { Download, Upload, Loader2, Globe } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { imageLocations } from '@/lib/image-setup'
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
  const tr = useTr()
  const [online, setOnline] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const [template, choose] = useState<ViewTemplate | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  async function load(file: File) {
    setBusy(true)
    setError(null)
    try {
      if (file.size > templateLimit) throw new UiError('Template exceeds 32 KiB.')
      choose(parseTemplate(await file.text()))
    } catch (e) {
      setError(e instanceof SyntaxError ? new UiError('Invalid JSON file.') : e instanceof Error ? e : new Error(String(e)))
    } finally {
      setBusy(false)
    }
  }
  function download() {
    if (!props.current) return
    setError(null)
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
    } catch (e) { setError(e instanceof Error ? e : new Error(String(e))) }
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
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}{tr("Import template")}
        </Button>
        <Button size="xs" variant="ghost" disabled={!props.current} onClick={download}><Download />{tr("Export template")}</Button>
        <Button size="xs" variant="ghost" disabled={busy} onClick={() => { setError(null); setOnline(true) }}>
          <Globe />{tr("Browse online templates (GitHub)")}
        </Button>
      </div>
      <p className="text-muted-foreground">{tr("Export uses the view name above, layout and fields. Storage paths and rules stay out.")}</p>
    </>}
    {error && <p role="alert" className="text-destructive">{error instanceof UiError ? tr(error.key) : error.message}</p>}
  </div>
}

function TemplateSetup({ current, pageFailure, template, columns, rows, storage, file, storages, ready, cancel, apply }: Props & {
  template: ViewTemplate
  cancel: () => void
}) {
  const tr = useTr()
  const [edits, setEdits] = useState(new Map<string, string>())
  const [targetEdit, setTarget] = useState<string>()
  const [rootEdit, setRoot] = useState<string>()
  const target = targetEdit ?? current?.images?.storage ?? storage
  const root = rootEdit ?? current?.images?.root ?? ''
  const [inherit, setInherit] = useState(true)
  const mapping = matchTemplate(template, columns)
  for (const [key, value] of edits) mapping.set(key, columns.includes(value) ? value : '')
  const view = resolveTemplate(template, mapping, target, root, inherit ? current?.images : null)
  const locations = view?.images && imageLocations(view.images, storages ?? [], file, storage)
  const sample = rows[0]
  const card = view && sample && (
    <DefaultRowCard preview index={0} row={sample} view={view}
      ctx={{ fileKey: file, storage, storageDescriptor: storages?.find(s => s.name === storage),
        storageRoster: storages ? { status: 'ready', descriptors: storages } : { status: 'loading' } }}
      images={view.images && locations ? { fields: view.images.fields, baseFor: locations.baseFor } : undefined} />
  )
  return <div className="space-y-2">
    <strong className="break-all text-sm">{template.name}</strong>
    <p>{template.description && template.description + ' · '}{template.layout ?? 'list'}</p>
    {templateFields(template).map(field => <div key={field} className="grid grid-cols-[2fr_3fr] items-center gap-2">
      <span className="break-all">{field}{template.images?.includes(field) && ' (image)'}</span>
      <ColumnPicker field={field} columns={columns} value={mapping.get(field) ?? ''}
        change={value => setEdits(new Map(edits).set(field, value))} />
    </div>)}
    {!!template.images?.length && <div className="flex flex-wrap items-center gap-1">
      <select className={selectStyle} aria-label={tr("Image storage")} value={target} onChange={e => setTarget(e.target.value)}>
        {!storages?.some(s => s.valid && s.name === target) && <option disabled value={target}>{target} {tr("(unavailable)")}</option>}
        {storages?.filter(s => s.valid).map(s => <option key={s.name} value={s.name}>{s.name}</option>)}
      </select>
      <Input className="min-w-36 flex-1" aria-label={tr("Image root")} placeholder={tr("Image root (optional)")} value={root} onChange={e => setRoot(e.target.value)} />
      {view?.images?.overrides?.length ? <div className="w-full break-all">
        {tr("Custom locations ·")} {view.images.overrides.map(o => o.field).join(', ')}
        <Button size="xs" variant="ghost" onClick={() => setInherit(false)}>{tr("Use shared settings")}</Button>
      </div> : !inherit && <Button size="xs" variant="ghost" onClick={() => setInherit(true)}>{tr("Restore field locations")}</Button>}
    </div>}
    {pageFailure ? <div role="alert" className="break-all text-destructive">{pageFailure.message}
      <Button size="xs" variant="outline" onClick={pageFailure.retry}>{tr("Retry")}</Button></div>
      : !ready ? <p>{tr("Waiting for the current page…")}</p> : !view ? <p>{tr("Choose a different column for each field.")}</p>
      : locations?.problem ? <p role="alert">{locations.problem.reason}</p>
      : sample && <div className="space-y-1 rounded-md bg-muted/50 p-2">
        <strong>{tr("Preview · first row on this page")}</strong>
        <div className="max-h-[40dvh] overflow-auto">
          {view.images ? <DelayedPreview key={JSON.stringify(view.images)}>{card}</DelayedPreview> : card}
        </div>
      </div>}
    <div className="flex justify-end gap-1">
      <Button size="xs" variant="ghost" onClick={cancel}>{tr("Cancel")}</Button>
      <Button size="xs" disabled={!!pageFailure || !ready || !view || !!locations?.problem} onClick={() => view && apply(view)}>{tr("Apply template")}</Button>
    </div>
  </div>
}

const selectStyle = 'min-w-0 rounded-md border bg-background px-1 py-1'
const maxOptions = 50

function ColumnPicker({ field, columns, value, change }: {
  field: string
  columns: string[]
  value: string
  change: (value: string) => void
}) {
  const tr = useTr()
  const [search, setSearch] = useState('')
  const wide = columns.length > maxOptions
  const options: string[] = []
  const query = search.trim().toLowerCase()
  for (const column of columns) {
    if (!column || (wide && !column.toLowerCase().includes(query))) continue
    options.push(column)
    if (options.length === maxOptions) break
  }
  if (wide && search && columns.includes(search) && !options.includes(search)) options.unshift(search)
  if (value && !options.includes(value)) options.unshift(value)
  return <div className="grid min-w-0 gap-1">
    {wide && <Input type="search" aria-label={tr("Search columns for") + ' ' + field} placeholder={tr("Search columns…")}
      value={search} onChange={e => setSearch(e.target.value)} />}
    <select className={selectStyle} aria-label={field} value={value} onChange={e => change(e.target.value)}>
      <option value="">{options.length ? tr("Choose field…") : tr("No matches")}</option>
      {options.map(c => <option key={c} value={c}>{c}</option>)}
    </select>
  </div>
}
