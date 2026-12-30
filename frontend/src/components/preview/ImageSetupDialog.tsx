import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Folder, FolderOpen, Loader2 } from 'lucide-react'
import { useInfiniteListFiles } from '@/hooks/use-storage'
import { imageBase, imagePaths, MAX_IMAGE_FIELDS, resolveImage, type ImageSetup } from '@/lib/image-setup'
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
  detected: string[]
  saved: ImageSetup | null
  repair: { field?: string; value?: string }
  onApply: (setup: ImageSetup | null) => void
  onClose: () => void
}

export function ImageSetupDialog({ fileKey, source, storages, storageAlert, rows, columns, detected, saved, repair, onApply, onClose }: Props) {
  const [storage, setStorage] = useState(saved?.storage ?? source)
  const [root, setRoot] = useState(saved?.root ?? '')
  const [fields, setFields] = useState(() => {
    const initial = saved?.fields ?? (repair.field ? [] : detected.slice(0, MAX_IMAGE_FIELDS))
    return repair.field && !initial.includes(repair.field) ? [...initial, repair.field] : initial
  })
  const [sample, setSample] = useState(repair.field ?? fields[0])
  const [search, setSearch] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const available = [...new Set([...fields, ...detected, ...columns, ...rows.flatMap(Object.keys)])]
  const names = available.filter((name) => name && name.toLowerCase().includes(search.toLowerCase()))
  const target = storages.find((item) => item.name === storage)
  const base = imageBase(root, target, fileKey, source)
  const field = fields.includes(sample) ? sample : fields[0]
  const value = field && ((field === repair.field && repair.value) ||
    rows.map((row) => Object.hasOwn(row, field) && imagePaths(row[field], 6)[0]).find(Boolean))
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
      <DialogContent className="flex max-h-[94dvh] w-[96vw] max-w-[96vw] flex-col gap-3 overflow-hidden p-3 sm:max-w-3xl sm:p-4">
        <DialogHeader className="pr-8">
          <DialogTitle>Image setup</DialogTitle>
          <DialogDescription>Choose a shared folder. Drag selected fields or use the arrows to change image order.</DialogDescription>
        </DialogHeader>
        <div className="grid min-h-0 gap-4 overflow-y-auto overscroll-contain px-1 py-1 md:grid-cols-[1.1fr_1fr]">
          <div className="flex min-w-0 flex-col gap-3">
            <fieldset className="min-w-0">
              <legend className="mb-1.5 text-sm font-medium">Image fields · {fields.length} selected</legend>
              {available.length > 8 && (
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Find a field…" aria-label="Find a field" className="mb-2" />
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
                          aria-label={'Move ' + name + (step < 0 ? ' up' : ' down')}
                          onClick={() => setFields(moveField(fields, i, i + step))}>
                          {step < 0 ? <ArrowUp /> : <ArrowDown />}
                        </Button>
                      ))}
                    </div>
                  )
                })}
                {!names.length && <span className="text-xs text-muted-foreground">No matching fields</span>}
              </div>
              {fields.length >= MAX_IMAGE_FIELDS && <p className="text-xs text-muted-foreground">Select up to {MAX_IMAGE_FIELDS} fields.</p>}
            </fieldset>
            {storageAlert}
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Storage
              <select className="h-9 w-full rounded-md border bg-background px-2 text-sm font-normal pointer-coarse:min-h-11"
                value={storage} onChange={(e) => {
                  setStorage(e.target.value)
                  setFolder(null)
                }}>
                {!target && <option disabled value={storage}>{storage} (unavailable)</option>}
                {storages.map((s) => (
                  <option key={s.name} value={s.name} disabled={!s.valid}>
                    {s.name} · {s.type.toUpperCase()}{s.name === source ? ' (current)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <div>
              <label htmlFor="image-root" className="text-sm font-medium">Image root</label>
              <div className="mt-1 flex gap-1">
                <Input id="image-root" value={root} placeholder={source === storage ? 'Data file directory' : '/'}
                  className="h-9 font-mono text-xs" spellCheck={false}
                  onChange={(e) => { setRoot(e.target.value); setFolder(null) }} />
                <Button size="sm" variant="outline" className="h-9" disabled={!target?.valid}
                  aria-expanded={folder !== null} onClick={() => setFolder(folder === null ? (base.ok ? base.prefix : '') : null)}>
                  <FolderOpen /> Browse
                </Button>
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {source === storage ? 'Use ./ for the data file folder or / for the storage root.' : 'Paths start at the selected storage root.'}
              </p>
              {!base.ok && (!storageAlert || target) && <p role="alert" className="mt-1 text-xs text-destructive">{base.reason}</p>}
              {folder !== null && (
                <FolderPicker storage={storage} prefix={folder} onNavigate={setFolder}
                  onSelect={() => { setRoot('/' + folder); setFolder(null) }} />
              )}
            </div>
          </div>
          <div className="min-w-0 rounded-lg border bg-muted/20 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="shrink-0 text-sm font-medium">Live preview</span>
              {fields.length > 1 && (
                <select aria-label="Preview field" className="h-8 min-w-0 rounded-md border bg-background px-1 text-xs"
                  value={field} onChange={(e) => setSample(e.target.value)}>
                  {fields.map((name) => <option key={name}>{name}</option>)}
                </select>
              )}
            </div>
            {preview && base.ok ? (
              <>
                <div className="mb-3 flex min-h-32 items-center justify-center [&_img]:max-h-48">
                  <DelayedPreview key={JSON.stringify([storage, field, value, root])}>
                    <SetupImage resolution={preview} storage={storage} />
                  </DelayedPreview>
                </div>
                <dl className="space-y-1 text-xs">
                  <dt className="truncate text-muted-foreground">{field}</dt>
                  <dd className="break-all font-mono">{value}</dd>
                  {preview.ok && (
                    <>
                      <dt className="pt-1 text-muted-foreground">Resolved path</dt>
                      <dd className="break-all font-mono">{preview.key ? storage + ':/' + preview.key : preview.url}</dd>
                    </>
                  )}
                </dl>
              </>
            ) : (
              <p className="py-6 text-sm text-muted-foreground">
                {!field ? 'Select an image field.' : !base.ok ? 'Check the storage and image root.' : 'No sample path on this page.'}
              </p>
            )}
          </div>
        </div>
        <DialogFooter className="-mx-3 -mb-3 flex-row items-center p-3 sm:-mx-4 sm:-mb-4">
          <Button className="mr-auto" variant="ghost" onClick={() => onApply(null)}>Reset</Button>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!base.ok || !fields.length || fields.length > MAX_IMAGE_FIELDS}
            onClick={() => onApply({ fields, storage, root })}>Apply</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function DelayedPreview({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 300)
    return () => clearTimeout(timer)
  }, [])
  return ready ? children : <Loader2 className="size-4 animate-spin" aria-label="Updating preview" />
}

function FolderPicker({ storage, prefix, onNavigate, onSelect }: {
  storage: string
  prefix: string
  onNavigate: (prefix: string) => void
  onSelect: () => void
}) {
  const query = useInfiniteListFiles(prefix, storage)
  const folders = query.data?.pages.flatMap((page) => page.entries.filter((e) => e.is_dir)) ?? []
  const parent = prefix.slice(0, -1)
  return (
    <div className="mt-2 rounded-md border p-2">
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Parent folder" disabled={!prefix}
          onClick={() => onNavigate(parent.slice(0, parent.lastIndexOf('/') + 1))}><ArrowUp /></Button>
        <span className="truncate font-mono text-xs" title={'/' + prefix}>/{prefix}</span>
      </div>
      <div className="my-1 max-h-40 overflow-auto">
        {query.isPending && (
          <div role="status" aria-label="Loading folders" className="space-y-2 p-1">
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
          <p className="p-1 text-xs text-muted-foreground">No folders on the loaded pages.</p>}
        {query.isError && <p role="alert" className="text-xs text-destructive">{query.error.message}</p>}
        {!query.isPending && (query.isError || query.hasNextPage || query.isFetching) && (
          <Button size="sm" variant="ghost" disabled={query.isFetching} onClick={() => {
            if (query.isError && !query.isFetchNextPageError) void query.refetch()
            else void query.fetchNextPage()
          }}>
            {query.isFetching && <Loader2 className="animate-spin" />}
            {query.isError ? 'Retry' : query.isFetching ? 'Loading…' : 'Load more'}
          </Button>
        )}
      </div>
      <Button size="sm" variant="secondary" className="w-full" onClick={onSelect}>Use this directory</Button>
    </div>
  )
}
