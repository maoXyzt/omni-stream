import { useTr } from '@/i18n'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Filter, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { RowsSource } from '@/lib/rows-source'
import { filterable, matchedSample, operators, parseFilter, scanMatches, type Condition } from '@/lib/parquet-filter'

interface Props {
  source: RowsSource
  file: string
  storage?: string
  visit: (row: number) => void
}

export function QuickFilter({ source, ...props }: Props) {
  const tr = useTr()
  const [params, setParams] = useSearchParams()
  const raw = params.get('qf')
  const [editing, setEditing] = useState(false)
  const total = source.totalRows
  const columns = source.columns.filter(filterable)
  if (!source.parquet || !total || !columns.length) return null
  const applied = parseFilter(raw, columns, total)
  function apply(next: Condition | null) {
    const url = new URLSearchParams(params)
    if (next) url.set('qf', JSON.stringify(next))
    else url.delete('qf')
    setEditing(false)
    setParams(url, { replace: true })
  }
  if (!editing && raw === null) return (
    <Button className="self-start" size="xs" variant="ghost" onClick={() => setEditing(true)}>
      <Filter />{tr("Quick filter")}
    </Button>
  )
  return <section className="max-h-[38dvh] shrink-0 overflow-auto rounded-md border bg-muted/20 p-2 text-xs" aria-label={tr("Parquet quick filter")}>
    <FilterBody key={raw} {...props} source={source} applied={applied} apply={apply} />
    {raw !== null && !applied && <p role="alert">{tr("Invalid filter in this link. Adjust the condition or clear it.")}</p>}
  </section>
}

function FilterBody({ source, file, storage, visit, applied, apply }: Props & {
  applied: Condition | null
  apply: (next: Condition | null) => void
}) {
  const tr = useTr()
  const columns = source.columns.filter(filterable)
  const total = source.totalRows ?? 0
  const [draft, setDraft] = useState<Condition>(applied ?? {
    field: columns[0].name, op: '$eq', value: '', start: 1, limit: 10000,
  })
  const [invalidType, setInvalidType] = useState<string | null>(null)
  const [page, setPage] = useState(0)
  const type = columns.find(c => c.name === draft.field)?.type
  const numeric = type !== 'STRING' && type !== 'BOOLEAN'
  const condition = applied && { ...applied, seed: undefined }
  const query = useQuery({
    queryKey: ['parquet-filter', storage ?? null, file, condition],
    queryFn: ({ signal }) => {
      if (!source.parquet || !condition) throw new Error(tr("Missing condition"))
      return scanMatches(source.parquet, columns, condition, signal)
    },
    enabled: !!condition,
    staleTime: Infinity,
    retry: false,
  })
  const appliedType = columns.find(c => c.name === applied?.field)?.type
  const data = query.data
  const hits = matchedSample(data?.matches ?? [], applied?.seed)
  const control = 'h-7 max-w-44 rounded-md border bg-background px-1 text-xs'
  return <>
    <form className="flex flex-wrap items-center gap-1.5" onSubmit={event => {
      event.preventDefault()
      const next = parseFilter(JSON.stringify({ ...draft, seed: undefined }), columns, total)
      if (!next) return setInvalidType(type ?? '')
      setInvalidType(null)
      setPage(0)
      apply(next)
    }}>
      <select className={control} aria-label={tr("Filter column")} value={draft.field}
        onChange={e => setDraft({ ...draft, field: e.target.value, op: '$eq', value: '' })}>
        {columns.map(c => <option key={c.name} value={c.name}>{c.name} · {c.type}</option>)}
      </select>
      <select aria-label={tr("Operator")} className={control} value={draft.op}
        onChange={e => setDraft({ ...draft, op: e.target.value as Condition['op'] })}>
        {Object.entries(operators).filter(([key]) => numeric || key === '$eq')
          .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
      <Input className="h-7 w-32 flex-1" aria-label={tr("Filter value")} placeholder={type} maxLength={256}
        value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })} />
      <label className="flex items-center gap-1">{tr("From")} <Input className="h-7 w-24" type="number" required min={1} max={total}
        value={draft.start || ''} onChange={e => setDraft({ ...draft, start: Number(e.target.value) })} /></label>
      <label className="flex items-center gap-1">{tr("Rows")} <Input className="h-7 w-20" type="number" required min={1} max={10000}
        value={draft.limit || ''} onChange={e => setDraft({ ...draft, limit: Number(e.target.value) })} /></label>
      <Button size="xs" disabled={query.isFetching}>{query.isFetching && <Loader2 className="animate-spin" />}{tr("Scan")}</Button>
      <Button size="xs" type="button" variant="ghost" onClick={() => apply(null)}>{tr("Clear")}</Button>
    </form>
    {invalidType !== null && <p role="alert">{invalidType === '' ? tr('Select a supported field and check the scan range.') : tr('Check the value for {0} and the scan range. Use true or false for boolean fields.', invalidType)}</p>}
    {query.error && <p role="alert">{query.error.message} <Button size="xs" variant="outline" disabled={query.isFetching}
      onClick={() => void query.refetch()}>{tr("Retry")}</Button></p>}
    {data && applied ? <>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <strong className="break-all">{data.matches.length} {tr("matches · #")}{applied.start}–{data.rowEnd} · {applied.field} {operators[applied.op]} {appliedType === 'STRING' ? JSON.stringify(applied.value) : applied.value}</strong>
        <span className="text-muted-foreground">{tr("Indexes available (groups) · Bloom")} {data.bloom}/{data.groups} {tr("· Page")} {data.pages}/{data.groups} · {data.requests} {tr("ranges ·")} {data.bytes.toLocaleString()} B</span>
        {data.rowEnd < total && <Button size="xs" variant="outline" onClick={() => apply({ ...applied, start: data.rowEnd + 1 })}>{tr("Scan next range")}</Button>}
        {hits.length > 0 && <Button size="xs" variant="outline" onClick={() => apply({
          ...applied, seed: applied.seed ? undefined : 1 + Math.floor(Math.random() * 0xffffffff),
        })}>{applied.seed ? tr("All matches") : tr("Sample up to 10")}</Button>}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {applied.seed && <span>{tr("Sample · seed")} {applied.seed}</span>}
        {page > 0 && <Button variant="ghost" size="xs" onClick={() => setPage(page - 1)}>{tr("Previous matches")}</Button>}
        {hits.slice(page * 20, page * 20 + 20).map(n =>
          <Button key={n} variant="secondary" size="xs" onClick={() => visit(n)}>#{n}</Button>)}
        {(page + 1) * 20 < hits.length && <Button variant="ghost" size="xs" onClick={() => setPage(page + 1)}>{tr("More matches")}</Button>}
      </div>
    </> : <p className="mt-1 text-muted-foreground">{tr("Scan one column · max 10,000 rows and 32 MiB per range. Filter values appear in the URL.")}</p>}
  </>
}
