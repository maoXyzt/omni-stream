import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Filter, Plus, X } from 'lucide-react'
import { useTr } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { filterParams, operators, parseConditions, validCondition, type Condition, type FilterColumn } from '@/lib/lance-filter'

function initial(column: FilterColumn): Condition {
  return { field: column.name, op: operators(column.type)[0], value: column.type === 'Boolean' ? 'true' : '' }
}

export function LanceFilter({ raw, columns, total, count }: {
  raw: string | null; columns: FilterColumn[]; total?: number; count?: number
}) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(false)
  const applied = parseConditions(raw)
  const [draft, setDraft] = useState<Condition[]>([])
  const labels: Record<string, string> = { eq: '=', ne: '≠', gt: '>', ge: '≥', lt: '<', le: '≤',
    contains: tr("Contains"), null: tr("Is null"), notNull: tr("Is not null") }
  function apply(next: Condition[]) {
    setOpen(false)
    setParams(filterParams(params, next))
  }
  const clear = raw !== null && <Button size="xs" variant="ghost" aria-label={tr("Clear filter")} title={tr("Clear filter")} onClick={() => apply([])}>
    <X /><span className="hidden sm:inline">{tr("Clear filter")}</span>
  </Button>
  if (!columns.length) return clear
  const valid = draft.length > 0 && draft.every(c => validCondition(c, columns)) &&
    new TextEncoder().encode(JSON.stringify(draft)).length <= 2048
  const select = 'h-8 pointer-coarse:h-11 min-w-0 rounded-md border bg-background px-2 text-sm'
  const summary = applied.map(c => [c.field, labels[c.op], c.value].join(' ')).join(' · ')
  return <div className="order-last flex max-w-full flex-wrap items-center gap-1 sm:order-none">
    <Dialog open={open} onOpenChange={value => {
      if (value) setDraft(applied.length ? applied : [initial(columns[0])])
      setOpen(value)
    }}>
      <DialogTrigger asChild>
        <Button size="xs" variant={raw ? 'secondary' : 'outline'} title={summary || tr("Filter")}>
          <Filter />{tr("Filter")}
          {raw && <span className="max-w-20 truncate sm:max-w-36">{summary}</span>}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{tr("Filter Lance records")}</DialogTitle>
          <DialogDescription>{tr("Match all conditions. Filter values are included in shared links.")}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={event => { event.preventDefault(); if (valid) apply(draft) }}>
          {draft.map((condition, i) => {
            const type = columns.find(c => c.name === condition.field)?.type ?? ''
            const unary = condition.op === 'null' || condition.op === 'notNull'
            const update = (change: Partial<Condition>) => setDraft(draft.map((c, j) => j === i ? { ...c, ...change } : c))
            return <div key={i} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto]">
              <select className={select} aria-label={tr("Filter column")} value={condition.field}
                onChange={event => {
                  const column = columns.find(c => c.name === event.target.value)
                  if (column) update(initial(column))
                }}>
                {columns.map(c => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
              <select className={select} aria-label={tr("Filter operator")} value={condition.op}
                onChange={event => {
                  const op = event.target.value
                  update({ op, value: op === 'null' || op === 'notNull' ? '' : unary ? initial({ name: condition.field, type }).value : condition.value })
                }}>
                {operators(type).map(op => <option key={op} value={op}>{labels[op]}</option>)}
              </select>
              {!unary && <div className="col-span-full min-w-0 max-sm:row-start-2 sm:col-span-1">
                {type === 'Boolean' ? <select className={select + ' w-full'} aria-label={tr("Filter value")} value={condition.value}
                  onChange={event => update({ value: event.target.value })}><option>true</option><option>false</option></select> :
                  <Input className="h-8" aria-label={tr("Filter value")} placeholder={type} value={condition.value} maxLength={256}
                    onChange={event => update({ value: event.target.value })} />}
              </div>}
              <Button className="col-start-3 row-start-1 sm:col-start-4" type="button" size="icon-xs" variant="ghost"
                aria-label={tr("Remove condition")} disabled={draft.length === 1} onClick={() => setDraft(draft.filter((_, j) => j !== i))}><X /></Button>
            </div>
          })}
          {!valid && draft.every(c => c.value || c.op === 'null' || c.op === 'notNull') &&
            <p role="alert" className="text-xs text-destructive">{tr("Check the value type and length of each condition.")}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button size="sm" type="button" variant="outline" disabled={draft.length >= 4}
              onClick={() => setDraft([...draft, initial(columns[0])])}><Plus />{tr("Add condition")}</Button>
            <Button size="sm" type="submit" disabled={!valid}>{tr("Apply")}</Button>
          </div>
          <p className="text-xs text-muted-foreground">{tr("Use Fields to choose which columns to read. Up to 100,000 matches.")}</p>
        </form>
      </DialogContent>
    </Dialog>
    {count !== undefined && <span className="tabular-nums">{tr("{0} of {1} records", count.toLocaleString(), total?.toLocaleString() ?? '')}</span>}
    {clear}
  </div>
}
