import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ScanSearch, X } from 'lucide-react'
import { useTr } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { parseSimilar, similarParams, type Similar } from '@/lib/lance-similar'

type Draft = Omit<Similar, 'row'>

export function SimilarRecords({ vectors, row, distance }: {
  vectors: { name: string; dimensions: number }[]; row?: number; distance?: number
}) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const active = parseSimilar(params.get('similar'))
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const reference = row ?? active?.row
  const title = tr("Find similar records")
  const select = 'mt-1 h-9 w-full rounded-md border bg-background px-2'
  function update(changes: Partial<Draft>) {
    setDraft(current => current ? { ...current, ...changes } : null)
  }
  function apply(next: Similar | null) {
    setOpen(false)
    setParams(similarParams(params, next))
  }
  return <>
    {!!reference && !!vectors.length && <Dialog open={open} onOpenChange={value => {
      if (value) setDraft({ field: active?.field ?? vectors[0].name, k: active?.k ?? 10, metric: active?.metric ?? 'cosine' })
      setOpen(value)
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant={row ? 'ghost' : 'secondary'} size={row && distance === undefined ? 'icon-xs' : 'xs'}
          aria-label={row ? tr("Find similar to snapshot row {0}", row) : title} title={distance === undefined ? title : tr("Snapshot row {0} · Distance {1}", row ?? '', distance)}>
          <ScanSearch />{distance !== undefined && <span className="font-mono text-[11px]">{Number(distance.toPrecision(3))}</span>}{!row && active && <span className="max-w-48 truncate">{tr("Similar to #{0}", reference)} · {active.field} · {active.metric === 'cosine' ? tr("Cosine") : 'L2²'}</span>}
        </Button>
      </DialogTrigger>
      {draft && <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{tr("Uses the vector from snapshot row {0}. The reference is excluded. Smaller distances are closer.", reference)}</DialogDescription>
        </DialogHeader>
        <form className="grid grid-cols-2 gap-3 text-sm" onSubmit={event => { event.preventDefault(); apply({ ...draft, row: reference }) }}>
          <label className="col-span-2 min-w-0">{tr("Vector field")}
            <select className={select} value={draft.field} onChange={e => update({ field: e.target.value })}>
              {vectors.map(v => <option key={v.name} value={v.name}>{v.name} · {v.dimensions}D</option>)}
            </select>
          </label>
          <label>{tr("Distance metric")}
            <select className={select} value={draft.metric} onChange={e => update({ metric: e.target.value === 'l2' ? 'l2' : 'cosine' })}>
              <option value="cosine">{tr("Cosine")}</option><option value="l2">{tr("Squared L2")}</option>
            </select>
          </label>
          <label>{tr("Maximum results")}
            <input className={select} type="number" required min={1} max={50} value={draft.k || ''}
              onChange={e => update({ k: Number(e.target.value) })} />
          </label>
          <Button type="submit" className="col-span-2">{title}</Button>
        </form>
      </DialogContent>}
    </Dialog>}
    {!row && <Button variant="ghost" size="icon-xs" title={tr("End similarity search")} aria-label={tr("End similarity search")} onClick={() => apply(null)}><X /></Button>}
  </>
}
