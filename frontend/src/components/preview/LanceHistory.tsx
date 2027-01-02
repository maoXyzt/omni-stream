import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { History } from 'lucide-react'
import { toast } from 'sonner'
import { useTr } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { copyText } from '@/lib/clipboard'
import { changedFields, snapshot, switchVersion } from '@/lib/lance-history'

type Snapshot = Awaited<ReturnType<typeof snapshot>>

function Difference({ before, after }: { before: Snapshot; after: Snapshot }) {
  const tr = useTr()
  const changes = changedFields(before.columns, after.columns)
  const label = (c?: Snapshot['columns'][number]) => c ? c.type + (c.nullable ? ' · ' + tr("Nullable") : '') : '—'
  return <div className="min-w-0 space-y-2 text-sm">
    <div className="grid grid-cols-[auto_1fr_1fr] [overflow-wrap:anywhere] gap-x-3 gap-y-1 rounded-md bg-muted p-3 text-right tabular-nums">
      <span />
      {[before, after].map(s => <div key={s.version}>v{s.version}
        <div className="text-xs text-muted-foreground">{new Date(s.committed_at).toLocaleString()}</div>
      </div>)}
      <span className="text-left">{tr("Rows")}</span><span>{before.total.toLocaleString()}</span><span>{after.total.toLocaleString()}</span>
      <span className="text-left">{tr("Fragments")}</span><span>{before.fragments}</span><span>{after.fragments}</span>
      <span className="text-left">{tr("Fields")}</span><span>{before.columns.length}</span><span>{after.columns.length}</span>
    </div>
    <h3 className="font-medium">{tr("Field changes")} · {changes.length}</h3>
    {changes.slice(0, 100).map(({ name, from, to }) => <div key={name} className="border-t pt-1 [overflow-wrap:anywhere]">
      <span className="text-xs text-muted-foreground">{!from ? tr("Field added") : !to ? tr("Field removed") : tr("Field changed")}</span>
      <code className="ml-2">{name || '""'}</code>
      <div className="text-xs">{label(from)} → {label(to)}</div>
    </div>)}
    {changes.length > 100 && <p>{tr("Showing the first 100 field changes.")}</p>}
  </div>
}

export function LanceHistory({ storage, path, version }: { storage: string; path: string; version: number }) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const raw = params.get('history')
  const open = raw !== null
  function select(value: string | null) {
    const next = new URLSearchParams(params)
    if (value === null) next.delete('history')
    else next.set('history', value)
    setParams(next, { replace: true })
  }
  const current = useQuery({
    queryKey: ['lance-history', storage, path, version],
    enabled: open, retry: false,
    queryFn: ({ signal }) => snapshot(storage, path, version, true, signal),
  })
  const versions = current.data?.versions?.filter(n => n !== version) ?? []
  const selected = versions.find(n => String(n) === raw)
  const other = useQuery({
    queryKey: ['lance-snapshot', storage, path, selected],
    enabled: !!selected, retry: false, staleTime: 60_000,
    queryFn: ({ signal }) => snapshot(storage, path, selected!, false, signal),
  })
  const failed = current.isError ? current : selected && other.isError ? other : null
  return <Dialog open={open} onOpenChange={value => select(value ? 'list' : null)}>
    <DialogTrigger asChild><Button size="xs" variant="outline" aria-label={tr("Version history")} title={tr("Version history")}>
      <History />Lance · v{version}
    </Button></DialogTrigger>
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
      <DialogHeader className="pr-10">
        <DialogTitle>{tr("Version history")} · v{version}</DialogTitle>
        <DialogDescription>{tr("Compare full snapshots, independent of card filters. Row counts show net changes only.")}</DialogDescription>
      </DialogHeader>
      {current.data && <label className="grid gap-1 text-sm">{tr("Compare with current version (v{0})", version)}
        <select className="h-9 rounded-md border bg-background px-2" value={selected ?? ''} onChange={e => select(e.target.value || 'list')}>
          <option value="">{versions.length ? tr("Choose a version") : tr("No other versions")}</option>
          {versions.map(v => <option key={v} value={v}>v{v}</option>)}
        </select>
      </label>}
      {failed ? <div role="alert">{tr("Could not read version history. Check snapshot availability and the Lance plugin.")}
        <Button variant="outline" size="sm" onClick={() => void failed.refetch()}>{tr("Retry")}</Button></div>
        : current.isPending || (selected && other.isPending) ? <p role="status">{tr("Loading…")}</p>
        : open && !selected && raw !== 'list' ? <p role="alert">{tr("This comparison version is unavailable.")}</p>
        : selected && other.data && current.data && <>
          <Difference before={other.data} after={current.data} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={async () => {
              if (await copyText(window.location.href)) toast.success(tr("Card link copied"))
              else toast.error(tr("Copy the link from the address bar."))
            }}>{tr("Copy link")}</Button>
            <Button onClick={() => setParams(switchVersion(params, selected))}>{tr("Open v{0}", selected)}</Button>
          </div>
        </>}
    </DialogContent>
  </Dialog>
}
