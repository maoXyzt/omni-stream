import { uiLabel, translate, useTr } from '@/i18n'
import { TemplateTools } from './TemplateTools'
import { useEffect, useMemo, useRef, useState } from 'react'
import { BookMarked, FolderCheck, Trash2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useViewPresets } from '@/hooks/use-view-presets'
import { applyView, assignFolder, folderKey, matchView, snapshotOf, type Snapshot } from '@/lib/view-presets'
import { defaultView, hasCardSettings } from '@/lib/card-view'
import { imageLocations, imageSummary } from '@/lib/image-setup'
import type { StorageDescriptor } from '@/types/storage'

interface Props {
  pageFailure?: { message: string; retry: () => void }
  storage: string
  file: string
  columns: string[]
  rows?: Record<string, unknown>[]
  onDiscovery?: (open: boolean) => void
  pageReady: boolean
  storages?: StorageDescriptor[]
}

function summary(view: Snapshot) {
  const { layout, size, images, fields, rules } = view
  return [
    translate(layout)[0].toUpperCase() + translate(layout).slice(1) + ' ' + size.toUpperCase(),
    fields ? fields.length ? fields.join(', ') : translate("No selected fields") : translate("Auto fields"),
    view.pins?.length ? translate("Pinned:") + " " + view.pins.join(', ') : undefined,
    images && imageSummary(images),
    rules.length > 0 && translate('{0} rule{1}', rules.length, rules.length === 1 ? '' : 's'),
  ].filter(Boolean).join(' · ')
}

export function ViewPresets({ pageFailure, rows = [], onDiscovery, storage, file, columns, pageReady, storages }: Props) {
  const tr = useTr()
  // A failed initial request has no roster. A failed refresh can still use cached data.
  const ready = pageReady && storages !== undefined
  const [params, setParams] = useSearchParams()
  const [open, changeOpen] = useState(false)
  function setOpen(value: boolean) {
    changeOpen(value)
    onDiscovery?.(value)
  }
  const [name, setName] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const { views, error, write } = useViewPresets()
  const folder = folderKey(storage, file)
  const current = useMemo(() => snapshotOf(params), [params])
  // Associate a view by configuration, never by an ID in a shared link.
  const equal = (v: typeof views[number]) => JSON.stringify(v.snapshot) === JSON.stringify(current)
  // RowsContent keys this component by file. Bind a matching explicit URL once,
  // so later edits keep their baseline and reset cannot select a different view.
  const [applied, setApplied] = useState(() => hasCardSettings(params) ? views.find(equal)?.name ?? null : null)
  const active = views.find(v => v.name === applied)
  const modified = active && !equal(active)
  const matches = useMemo(() => views.map(view => {
    const auto = view.folders.includes(folder)
    // Wait for both inputs before reporting missing fields or unavailable storage.
    if (!ready) return { view, problem: '', recommended: false, auto }
    const { images } = view.snapshot
    const { recommended, missing, unavailable } = matchView(view.snapshot, columns,
      storages.filter(s => s.valid).map(s => s.name))
    const invalid = images && imageLocations(images, storages, file, storage).problem
    const problem = missing.length ? tr("Missing fields:") + ' ' + missing.join(', ') :
      unavailable ? tr("Unavailable storage:") + ' ' + unavailable :
      invalid ? invalid.field + ' · ' + invalid.reason : ''
    return { view, problem, recommended: recommended && !problem, auto }
  }).sort((a, b) => Number(b.recommended) - Number(a.recommended)), [tr, views, columns, storages, file, storage, folder, ready])
  const assigned = matches.find(m => m.auto)
  const count = matches.filter(m => m.recommended).length
  const phase = useRef<'opening' | 'editing' | 'applying'>('opening')

  useEffect(() => {
    // Opening an explicit link (including a page or row link) always wins.
    // Clearing the last control later must not re-apply the folder default.
    if (hasCardSettings(params)) {
      phase.current = 'editing'
      return
    }
    if (!ready || phase.current === 'applying') return
    const auto = phase.current === 'opening' && assigned && !assigned.problem ? assigned.view : null
    phase.current = 'applying'
    const next = new URLSearchParams(params)
    next.set('layout', 'list')
    setParams(auto ? applyView(next, auto.snapshot) : next, { replace: true })
    if (auto) setApplied(auto.name)
    if (auto) toast.success(translate('Applied folder view “{0}”', auto.name))
  }, [params, ready, assigned, setParams])

  const trimmed = name.trim()
  const existing = views.find(v => v.name.toLowerCase() === trimmed.toLowerCase())
  function save() {
    if (!current || !trimmed) return
    const saved = { name: trimmed, snapshot: current, folders: existing?.folders ?? [] }
    if (write([saved, ...views.filter(v => v !== existing)])) {
      setApplied(trimmed)
      setName('')
      setDeleting(null)
      toast.success(tr('Saved view “{0}”', trimmed))
    }
  }

  function apply(snapshot: Snapshot, name: string | null = null) {
    setApplied(name)
    setParams(applyView(params, snapshot), { replace: true })
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={value => { setOpen(value); setDeleting(null); setName('') }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" aria-label={active ? tr("Views:") + ' ' + active.name + (modified ? tr(' (modified)') : '') : tr("Views")} title={tr("Save or apply a card view")}>
          <BookMarked /> <span className="hidden max-w-32 truncate sm:inline">{active?.name ?? tr("Views")}</span>
          {modified && <span className="text-primary" aria-label={tr('View modified')} title={tr('View modified')}>•</span>}
          {count > 0 && <span className="hidden text-xs text-primary sm:inline" aria-label={tr('{0} recommended', count)}>{count}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[90dvh] flex-col gap-3 overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Card views")}</DialogTitle>
          <DialogDescription>{tr("Views are saved in this browser. Copy link shares the current settings, including storage paths and rules.")}</DialogDescription>
        </DialogHeader>
        {modified && <div className="flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs">
          <span className="min-w-0 flex-1 truncate">{active.name} {tr("· Modified")}</span>
          <Button size="xs" variant="ghost" onClick={() => apply(active.snapshot, active.name)}>{tr("Revert")}</Button>
          <Button size="xs" variant="outline" onClick={() => setName(active.name)}>{tr("Update…")}</Button>
        </div>}
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); save() }}>
          <div className="flex items-center justify-between">
            <label htmlFor="view-name" className="text-sm font-medium">{tr("Save current view")}</label>
            <Button type="button" size="xs" variant="ghost" onClick={() => apply({ ...defaultView, images: null, rules: [] })}>{tr("Reset view")}</Button>
          </div>
          <p className="line-clamp-2 break-all text-xs text-muted-foreground">
            {current ? summary(current) : tr("Fix invalid view settings before saving.")}
          </p>
          <div className="flex gap-2">
            <Input id="view-name" placeholder={tr("View name")} maxLength={80} value={name} onChange={e => setName(e.target.value)} />
            <Button type="submit" disabled={!current || !trimmed}>{existing ? tr("Replace") : tr("Save")}</Button>
          </div>
          {existing && <p className="break-all text-xs">{tr('Replaces “{0}” including its settings for {1} linked folders.', existing.name, existing.folders.length)}</p>}
        </form>
        {open && <TemplateTools pageFailure={pageFailure} rows={rows} storage={storage} file={file} columns={columns} current={current}
          name={trimmed || active?.name || ''} ready={pageReady} storages={storages} apply={apply} />}
        {error && <p role="alert" className="text-sm text-destructive">{uiLabel(tr, error)}</p>}
        <div className="border-t pt-3 text-sm font-medium">{tr("Saved views ·")} {views.length}</div>
        <p className="[overflow-wrap:anywhere] text-xs text-muted-foreground">
          {views.length ? tr('Auto-apply one view to matching files in {0}. Explicit links take priority.', storage + ':/' + file.slice(0, file.lastIndexOf('/') + 1)) :
            tr("Save a view to reuse its images, fields, layout, size and rules on other files.")}
        </p>
        <div className="divide-y">
          {matches.map(({ view, problem, recommended, auto }) => (
            <div key={view.name} className="space-y-1.5 py-2">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm font-medium" title={view.name}>{view.name}</span>
                {recommended && <span className="text-xs text-primary">{tr("Recommended")}</span>}
                <Button size="xs" variant="outline" onClick={() => apply(view.snapshot, view.name)}>{tr("Apply")}</Button>
              </div>
              <p className="[overflow-wrap:anywhere] text-xs text-muted-foreground">{summary(view.snapshot)}</p>
              {problem && <p className="[overflow-wrap:anywhere] text-xs text-destructive">{problem}</p>}
              <div className="flex flex-wrap items-center gap-1">
                <Button size="xs" variant={auto ? 'secondary' : 'ghost'} aria-pressed={auto}
                  disabled={!auto && (!!problem || !storage || !ready)}
                  onClick={() => write(assignFolder(views, folder, auto ? null : view.name))}>
                  <FolderCheck /> {auto ? tr("Auto-apply on") : tr("Auto-apply here")}
                </Button>
                {deleting === view.name ? (
                  <>
                    <Button size="xs" variant="destructive" onClick={() => {
                      if (write(views.filter(v => v !== view))) setDeleting(null)
                    }}>{tr("Confirm delete")}</Button>
                    <Button size="xs" variant="ghost" onClick={() => setDeleting(null)}>{tr("Cancel")}</Button>
                  </>
                ) : (
                  <Button className="ml-auto" size="icon-xs" variant="ghost" aria-label={tr("Delete") + ' ' + view.name}
                    onClick={() => setDeleting(view.name)}><Trash2 /></Button>
                )}
              </div>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
