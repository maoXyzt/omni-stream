import { useTr } from '@/i18n'
import { fieldValue } from '@/lib/nested-fields'
import { NestedFields } from './NestedFields'
import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Folder, FolderOpen, Loader2 } from 'lucide-react'
import { useInfiniteListFiles } from '@/hooks/use-storage'
import { fieldLocation, imageBase, imageLocations, imagePaths, type FieldOverride, MAX_IMAGE_FIELDS, resolveImage, type ImageSetup } from '@/lib/image-setup'
import { moveField } from '@/lib/card-view'
import { basenameOf } from '@/lib/path'
import type { StorageDescriptor } from '@/types/storage'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SetupImage } from './CardImages'

interface Props {
  fileKey: string
  source: string
  storageAlert: React.ReactNode
  storages: readonly StorageDescriptor[]
  rows: Record<string, unknown>[]
  columns: string[]
  nested?: string[]
  detected: string[]
  saved: ImageSetup | null
  repair: { field?: string; value?: string }
  onApply: (setup: ImageSetup | null) => void
  onClose: () => void
}

export function ImageSetupDialog({ fileKey, source, storages, storageAlert, rows, columns, nested = [], detected, saved, repair, onApply, onClose }: Props) {
  const tr = useTr()
  const [storage, setStorage] = useState(saved?.storage ?? source)
  const [root, setRoot] = useState(saved?.root ?? '')
  const [fields, setFields] = useState(() => {
    const initial = saved?.fields ?? (repair.field ? [] : detected.slice(0, MAX_IMAGE_FIELDS))
    return repair.field && !initial.includes(repair.field) ? [...initial, repair.field] : initial
  })
  const [sample, setSample] = useState(repair.field ?? fields[0])
  const [search, setSearch] = useState('')
  const [overrides, setOverrides] = useState<FieldOverride[]>(saved?.overrides ?? [])
  const [openFields, setOpenFields] = useState(() => new Map<string, boolean>(overrides.map(item => [item.field, true])))
  function disclose(name: string, open: boolean) {
    setOpenFields(prev => new Map(prev).set(name, open))
  }
  const [drag, setDrag] = useState<number | null>(null)
  const rowKeys = useMemo(() => rows.flatMap(Object.keys), [rows])
  const available = [...new Set([...fields, ...detected, ...columns, ...rowKeys])]
  const names = available.filter((name) => name && name.toLowerCase().includes(search.toLowerCase()))
  const field = fields.includes(sample) ? sample : fields[0]
  const override = overrides.find(item => item.field === field)
  const showOverrides = openFields.get(field) ?? false
  const activeOverrides = overrides.filter(item => fields.includes(item.field))
  const setup = { fields, storage, root, overrides: activeOverrides.length ? activeOverrides : undefined }
  const { baseFor, problem } = imageLocations(setup, storages, fileKey, source)
  const base = baseFor(field)
  const { storage: fieldStorage, root: fieldRoot } = fieldLocation(setup, field)

  function update(change: Partial<Pick<FieldOverride, 'storage' | 'root'>>) {
    const next = { ...override, field, ...change }
    const others = overrides.filter(item => item.field !== field)
    if (next.storage !== undefined || next.root !== undefined) others.push(next)
    setOverrides(others)
  }

  const value = field && ((field === repair.field && repair.value) ||
    rows.map((row) => imagePaths(fieldValue(row, field), 24)[0]).find(Boolean))
  const preview = value ? resolveImage(base, value) : null

  function toggle(name: string) {
    if (fields.includes(name)) setFields(fields.filter((f) => f !== name))
    else {
      setFields([...fields, name])
      setSample(name)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent sidePanel className="flex flex-col gap-3 overflow-hidden p-3 sm:p-4">
        <DialogHeader className="pr-8">
          <DialogTitle>{tr("Image setup")}</DialogTitle>
          <DialogDescription>{tr("Set shared defaults, then override individual fields if needed. Drag or use the arrows to reorder.")}</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-1 py-1">
          <div className="flex min-w-0 flex-col gap-3">
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium">{tr("Image fields ·")} {fields.length} {tr("selected")}</legend>
              {available.length + nested.length > 8 && (
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr("Find a field…")} aria-label={tr("Find a field")} className="mb-2" />
              )}
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto p-0.5">
                {names.map((name) => {
                  const i = fields.indexOf(name)
                  const selected = i >= 0
                  return (
                    <div key={name} className="flex max-w-full items-center"
                      draggable={selected}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/plain', name)
                        setDrag(i)
                      }}
                      onDragEnd={() => setDrag(null)}
                      onDragOver={(event) => { if (selected && drag !== null) event.preventDefault() }}
                      onDrop={(event) => {
                        event.preventDefault()
                        if (drag !== null) setFields(moveField(fields, drag, i))
                        setDrag(null)
                      }}>
                      <Button size="sm" variant="outline" title={name} aria-pressed={selected}
                        disabled={!selected && fields.length >= MAX_IMAGE_FIELDS}
                        className="min-w-0 max-w-full px-2 aria-pressed:border-primary/50 aria-pressed:bg-selection aria-pressed:text-primary"
                        onClick={() => toggle(name)}>
                        {selected && <Check />}<span className="truncate">{name}</span>
                      </Button>
                      {selected && fields.length > 1 && ([-1, 1] as const).map((step) => (
                        <Button key={step} size="icon-xs" variant="ghost" disabled={i + step < 0 || i + step >= fields.length}
                          aria-label={step < 0 ? tr('Move {0} up', name) : tr('Move {0} down', name)}
                          onClick={() => setFields(moveField(fields, i, i + step))}>
                          {step < 0 ? <ArrowUp /> : <ArrowDown />}
                        </Button>
                      ))}
                    </div>
                  )
                })}
                {!names.length && !nested.some(name => name.toLowerCase().includes(search.trim().toLowerCase())) && <span className="text-xs text-muted-foreground">{tr("No matching fields")}</span>}
              </div>
              <NestedFields names={nested} selected={fields} search={search} toggle={toggle} limit={MAX_IMAGE_FIELDS} />
              {fields.length >= MAX_IMAGE_FIELDS && <p className="text-xs text-muted-foreground">{tr("Select up to")} {MAX_IMAGE_FIELDS} {tr("fields.")}</p>}
            </fieldset>
            {storageAlert}
            <fieldset className="min-w-0 space-y-2 border-t pt-2">
              <legend className="pr-2 text-xs font-medium text-muted-foreground">{tr("Shared defaults")}</legend>
              <LocationInputs fileKey={fileKey} source={source} storages={storages} storage={storage} root={root}
                setStorage={setStorage} setRoot={setRoot} />
            </fieldset>
            {problem && (!storageAlert || storages.length > 0) && (
              <div role="alert" className="break-all text-xs text-destructive">
                <button type="button" className="font-medium underline" onClick={() => { setSample(problem.field); disclose(problem.field, true) }}>{problem.field}</button>
                {' · '}{problem.reason}
              </div>
            )}
          </div>
          <div className="min-w-0 rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <button type="button" className="shrink-0 text-sm font-medium hover:underline pointer-coarse:min-h-11"
                disabled={!field} aria-expanded={!!showOverrides} onClick={() => disclose(field, !showOverrides)}>
                {tr("Field settings")} {showOverrides ? '−' : '+'}
              </button>
              {fields.length > 0 && (
                <select aria-label={tr("Preview field")} className="h-8 min-w-0 rounded-md border bg-background px-1 text-xs"
                  value={field} onChange={(e) => setSample(e.target.value)}>
                  {fields.map(name => (
                    <option key={name} value={name}>{name}{activeOverrides.some(o => o.field === name) ? tr(' · custom') : ''}</option>
                  ))}
                </select>
              )}
            </div>
            {field && showOverrides && (
              <div className="mb-3 space-y-2 border-b pb-3">
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  <label className="flex items-center gap-1.5 pointer-coarse:min-h-10">
                    <input type="checkbox" checked={override?.storage !== undefined}
                      onChange={e => update({ storage: e.target.checked ? storage : undefined })} />
                    {tr("Custom storage")}
                  </label>
                  <label className="flex items-center gap-1.5 pointer-coarse:min-h-10">
                    <input type="checkbox" checked={override?.root !== undefined}
                      onChange={e => update({ root: e.target.checked ? root : undefined })} />
                    {tr("Custom image root")}
                  </label>
                </div>
                {override && (
                  <LocationInputs key={field} field={field} source={source} fileKey={fileKey} storages={storages}
                    storage={fieldStorage} root={fieldRoot}
                    setStorage={override.storage !== undefined ? value => update({ storage: value }) : undefined}
                    setRoot={override.root !== undefined ? value => update({ root: value }) : undefined} />
                )}
              </div>
            )}
            <p className="mb-2 text-sm font-medium">{tr("Live preview")}</p>
            {preview && base.ok ? (
              <>
                <dl className="mb-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
                  <dt className="text-muted-foreground">{tr("Original")}</dt>
                  <dd className="break-all font-mono">{value}</dd>
                  {preview.ok && (
                    <>
                      <dt className="text-muted-foreground">{tr("Resolved path")}</dt>
                      <dd className="break-all font-mono">{preview.key ? fieldStorage + ':/' + preview.key : preview.url}</dd>
                    </>
                  )}
                </dl>
                <div className="flex min-h-24 items-center justify-center [&_img]:max-h-40">
                  <DelayedPreview key={JSON.stringify([fieldStorage, field, value, fieldRoot])}>
                    <SetupImage resolution={preview} storage={fieldStorage} />
                  </DelayedPreview>
                </div>
              </>
            ) : (
              <p className="py-6 text-sm text-muted-foreground">
                {!field ? tr("Select an image field.") : !base.ok ? tr("Check the storage and image root.") : tr("No sample path on this page.")}
              </p>
            )}
          </div>
        </div>
        <DialogFooter className="-mx-3 -mb-3 flex-row items-center p-3 sm:-mx-4 sm:-mb-4">
          <Button className="mr-auto" variant="ghost" onClick={() => onApply(null)}>{tr("Reset")}</Button>
          <Button variant="outline" onClick={onClose}>{tr("Cancel")}</Button>
          <Button disabled={!!problem || !storage || !fields.length || fields.length > MAX_IMAGE_FIELDS}
            onClick={() => onApply(setup)}>{tr("Apply")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function LocationInputs({ fileKey, source, storages, storage, root, field, setStorage, setRoot }: {
  fileKey: string
  source: string
  storages: readonly StorageDescriptor[]
  storage: string
  root: string
  field?: string
  setStorage?: (value: string) => void
  setRoot?: (value: string) => void
}) {
  const tr = useTr()
  const target = storages.find(item => item.name === storage)
  const base = imageBase(root, target, fileKey, source)
  const id = field ? 'field-image-root' : 'image-root'
  return (
    <>
      {setStorage && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          {field ? tr("Field storage") : tr("Storage")}
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm font-normal pointer-coarse:min-h-11"
            value={storage} onChange={e => setStorage(e.target.value)}>
            {!target && <option disabled value={storage}>{storage} {tr("(unavailable)")}</option>}
            {storages.map(s => (
              <option key={s.name} value={s.name} disabled={!s.valid}>
                {s.name} · {s.type.toUpperCase()}{s.name === source ? tr(' (current)') : ''}
              </option>
            ))}
          </select>
        </label>
      )}
      {setRoot && (
        <RootInput key={storage} id={id} storage={storage} current={source === storage} root={root}
          enabled={!!target?.valid} prefix={base.ok ? base.prefix : ''} setRoot={setRoot} />
      )}
    </>
  )
}

function RootInput({ id, storage, current, root, enabled, prefix, setRoot }: {
  id: string
  storage: string
  current: boolean
  root: string
  enabled: boolean
  prefix: string
  setRoot: (value: string) => void
}) {
  const tr = useTr()
  const [folder, setFolder] = useState<string | null>(null)
  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{id === 'image-root' ? tr("Image root") : tr("Field image root")}</label>
      <div className="mt-1 flex gap-1">
        <Input id={id} value={root} placeholder={current ? tr("Data file directory") : '/'}
          className="h-9 font-mono text-xs" spellCheck={false}
          onChange={e => { setRoot(e.target.value); setFolder(null) }} />
        <Button size="sm" variant="outline" className="h-9" disabled={!enabled}
          aria-label={id === 'image-root' ? tr("Browse") : tr("Browse field folder")}
          aria-expanded={folder !== null} onClick={() => setFolder(folder === null ? prefix : null)}>
          <FolderOpen /> {tr("Browse")}
        </Button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">
        {current ? tr("Use ./ for the data file folder or / for the storage root.") : tr("Paths start at the selected storage root.")}
      </p>
      {folder !== null && enabled && (
        <FolderPicker storage={storage} prefix={folder} onNavigate={setFolder}
          onSelect={() => { setRoot('/' + folder); setFolder(null) }} />
      )}
    </div>
  )
}

export function DelayedPreview({ children }: { children: React.ReactNode }) {
  const tr = useTr()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 300)
    return () => clearTimeout(timer)
  }, [])
  return ready ? children : <Loader2 className="size-4 animate-spin" aria-label={tr("Updating preview")} />
}

function FolderPicker({ storage, prefix, onNavigate, onSelect }: {
  storage: string
  prefix: string
  onNavigate: (prefix: string) => void
  onSelect: () => void
}) {
  const tr = useTr()
  const query = useInfiniteListFiles(prefix, storage)
  const folders = query.data?.pages.flatMap((page) => page.entries.filter((e) => e.is_dir)) ?? []
  const parent = prefix.slice(0, -1)
  return (
    <div className="mt-2 rounded-md border p-2">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label={tr("Parent folder")} disabled={!prefix}
          onClick={() => onNavigate(parent.slice(0, parent.lastIndexOf('/') + 1))}><ArrowUp /></Button>
        <span className="truncate font-mono text-xs" title={'/' + prefix}>/{prefix}</span>
      </div>
      <div className="my-1 max-h-40 overflow-auto">
        {query.isPending && (
          <div role="status" aria-label={tr("Loading folders")} className="space-y-2 p-1">
            <Skeleton className="h-6 w-3/4" />
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        )}
        {folders.map((entry) => (
          <Button key={entry.key} variant="ghost" size="sm" className="w-full justify-start px-1"
            onClick={() => onNavigate(entry.key.endsWith('/') ? entry.key : entry.key + '/')}>
            <Folder /><span className="truncate">{basenameOf(entry.key)}</span>
          </Button>
        ))}
        {!query.isPending && !folders.length && !query.isFetching && !query.isError &&
          <p className="p-1 text-xs text-muted-foreground">{tr("No folders on the loaded pages.")}</p>}
        {query.isError && <p role="alert" className="text-xs text-destructive">{query.error.message}</p>}
        {!query.isPending && (query.isError || query.hasNextPage || query.isFetching) && (
          <Button size="sm" variant="ghost" disabled={query.isFetching} onClick={() => {
            if (query.isError && !query.isFetchNextPageError) void query.refetch()
            else void query.fetchNextPage()
          }}>
            {query.isFetching && <Loader2 className="animate-spin" />}
            {query.isError ? tr("Retry") : query.isFetching ? tr("Loading…") : tr("Load more")}
          </Button>
        )}
      </div>
      <Button size="sm" variant="secondary" className="w-full" onClick={onSelect}>{tr("Use this directory")}</Button>
    </div>
  )
}
