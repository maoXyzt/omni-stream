import { uiLabel, useTr } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Loader2, Search } from 'lucide-react'
import { listFiles } from '@/api/storage'
import {
  initialProgress,
  maxEntries,
  maxHits,
  parseSearch,
  scanFolder,
  type Criteria,
} from '@/lib/directory-search'
import { getSidebarEntryRoute } from '@/lib/route-path'
import { formatBytes } from '@/lib/format'
import { copyText } from '@/lib/clipboard'
import { toast } from 'sonner'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog'
import { Input } from './ui/input'

interface Props {
  storage: string
  prefix: string
  s3: boolean
  initialName: string
}
const selectStyle = 'h-9 min-w-0 rounded-md border bg-background px-2 text-sm'
export function DirectorySearch(props: Props) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const raw = params.get('find')
  // Keep this panel mounted across its own URL replacements (including the
  // one that starts a scan). A different history entry gets a fresh panel.
  const location = useLocation()
  const panelKey = location.state?.searchPanelKey ?? location.key
  function update(value: Criteria | null, replace = true) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set('find', JSON.stringify(value))
        else next.delete('find')
        return next
      },
      { replace, state: value && replace ? { searchPanelKey: panelKey } : null },
    )
  }
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        title={tr("Search across pages")}
        aria-label={tr("Search across pages")}
        onClick={() =>
          update({ ...parseSearch(null), name: props.initialName.slice(0, 200) }, false)
        }
      >
        <Search />
      </Button>
      {raw !== null && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) update(null)
          }}
        >
          <SearchPanel key={panelKey} {...props} initial={parseSearch(raw)} update={update} />
        </Dialog>
      )}
    </>
  )
}
function SearchPanel({
  storage,
  prefix,
  s3,
  initial,
  update,
}: Props & { initial: Criteria; update: (c: Criteria) => void }) {
  const tr = useTr()
  const [criteria, set] = useState(initial)
  const [progress, show] = useState(initialProgress)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const busy = progress.status === 'Searching…'
  function change(key: keyof Criteria, value: string) {
    set({ ...criteria, [key]: value })
    show(initialProgress)
  }
  async function run() {
    if (controller.current) return
    const ctrl = new AbortController()
    controller.current = ctrl
    update(criteria)
    try {
      await scanFolder(
        prefix,
        criteria,
        s3,
        ctrl.signal,
        (folder, token) => listFiles(folder, token, storage, undefined, ctrl.signal),
        show,
      )
    } catch (error) {
      if (!ctrl.signal.aborted)
        show((prev) => ({
          ...prev,
          status: "Search failed · partial results ·",
          detail: error instanceof Error ? error.message : null,
        }))
    } finally {
      if (controller.current === ctrl) controller.current = null
    }
  }
  function stop() {
    controller.current?.abort()
    controller.current = null
    show((prev) => ({ ...prev, status: "Stopped · partial results" }))
  }
  async function share() {
    const url = new URL(window.location.href)
    url.searchParams.set('find', JSON.stringify(criteria))
    update(criteria)
    if (await copyText(url.href)) toast.success(tr("Copied search conditions"))
    else window.prompt(tr("Copy search link"), url.href)
  }
  const invalid = !!criteria.max && Number(criteria.min) > Number(criteria.max)
  return (
    <DialogContent className="sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{tr("Search across pages")}</DialogTitle>
        <DialogDescription className="break-all">
          {storage}:/{prefix} {tr("· Starts on page 1. Remote listings may cost money.")}
        </DialogDescription>
      </DialogHeader>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && !invalid) void run()
        }}
        className="grid gap-2"
      >
        <fieldset disabled={busy} className="grid min-w-0 gap-2">
          <div className="flex gap-2">
            <select
              className={selectStyle}
              aria-label={tr("Match")}
              value={criteria.mode}
              onChange={(e) => change('mode', e.target.value)}
            >
              <option value="contains">{tr("Contains")}</option>
              <option value="prefix">{tr("Starts with (Aa)")}</option>
            </select>
            <Input
              type="search"
              maxLength={200}
              placeholder={tr("File or folder name")}
              aria-label={tr("Name")}
              value={criteria.name}
              onChange={(e) => change('name', e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <label>
              {tr("Extension")}
              <Input
                maxLength={50}
                placeholder={tr("e.g. jpg")}
                value={criteria.extension}
                onChange={(e) => change('extension', e.target.value)}
              />
            </label>
            {(['min', 'max'] as const).map((k) => (
              <label key={k}>
                {k === 'min' ? tr("Min") : tr("Max")} MiB
                <Input
                  type="number"
                  step="any"
                  min="0"
                  value={criteria[k]}
                  onChange={(e) => change(k, e.target.value)}
                />
              </label>
            ))}
            <label>
              {tr("Modified since (UTC)")}
              <Input
                type="date"
                value={criteria.since}
                onChange={(e) => change('since', e.target.value)}
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className={selectStyle}
              aria-label={tr("Scope")}
              value={criteria.scope}
              onChange={(e) => change('scope', e.target.value)}
            >
              <option value="folder">{tr("Current folder")}</option>
              <option value="tree">{tr("Include subfolders")}</option>
            </select>
            <select
              className={selectStyle}
              aria-label={tr("Request limit")}
              value={criteria.budget}
              onChange={(e) => change('budget', e.target.value)}
            >
              {[5, 20, 50].map((n) => (
                <option key={n} value={n}>
                  {tr("Up to")} {n} {tr("requests")}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        {invalid && (
          <p role="alert" className="text-xs text-destructive">
            {tr("Minimum size exceeds maximum.")}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {tr("Stops at")} {maxEntries.toLocaleString()} {tr("entries or")} {maxHits} {tr("matches. Skips linked folders.")}
        </p>
        <div className="flex gap-2">
          <Button type="submit" disabled={invalid || busy} aria-busy={busy}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            {tr("Search")}
          </Button>
          {busy && (
            <Button type="button" variant="outline" onClick={stop}>
              {tr("Stop")}
            </Button>
          )}
          <Button type="button" variant="ghost" disabled={invalid} onClick={share}>
            {tr("Copy link")}
          </Button>
        </div>
      </form>
      <div role="status" className="text-xs break-words">
        {uiLabel(tr, progress.status)}{progress.detail !== undefined && <> {progress.detail ?? tr("Please retry")}</>} · {progress.hits.length} {tr("matches ·")} {progress.scanned} {tr("scanned ·")}{' '}
        {progress.requests} {tr("requests")}
      </div>
      {progress.hits.length > 0 && (
        <ul className="max-h-[42dvh] divide-y overflow-y-auto">
          {progress.hits.map((e) => {
            const ref = {
              storage,
              key: e.key,
              type: e.is_dir ? ('folder' as const) : ('file' as const),
            }
            const folder = e.key.slice(0, e.key.lastIndexOf('/') + 1)
            return (
              <li key={e.key} className="flex items-center gap-2 py-2">
                <Link
                  className="min-w-0 flex-1 break-all hover:underline"
                  target="_blank"
                  rel="noopener noreferrer"
                  to={getSidebarEntryRoute(ref)}
                >
                  {e.key.slice(prefix.length)}
                </Link>
                <span className="text-xs text-muted-foreground">
                  {e.is_dir ? tr("Folder") : formatBytes(e.size)}
                </span>
                <Link
                  className="shrink-0 text-xs underline"
                  to={getSidebarEntryRoute({ storage, key: folder, type: 'folder' })}
                >
                  {tr("Open folder")}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </DialogContent>
  )
}
