import { translate, useTr } from '@/i18n'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { fieldValue, nestedPrefix } from '@/lib/nested-fields'

type Row = Record<string, unknown>

function describe(value: NonNullable<unknown>) {
  if (Array.isArray(value)) return ['array', '[' + translate('{0} items', value.length) + ']']
  if (value instanceof Uint8Array) return ['binary', translate('{0} bytes', value.byteLength)]
  if (value instanceof Date) return ['date', value.toString()]
  if (typeof value === 'object') return ['object', '{…}']
  const text = String(value)
  const example = text.length > 80 ? text.slice(0, 80) + '…' : text
  return [typeof value, typeof value === 'string' ? JSON.stringify(example) : example]
}

function profileField(rows: Row[], name: string, literal: boolean) {
  const types = new Map<string, number>()
  let missing = 0
  let nulls = 0
  let sample = ''
  for (const row of rows) {
    const value = literal && !Object.hasOwn(row, name) ? undefined : fieldValue(row, name)
    if (value === undefined) missing++
    else if (value === null) nulls++
    else {
      const [type, example] = describe(value)
      types.set(type, (types.get(type) ?? 0) + 1)
      sample ||= example
    }
  }
  return { types, missing, nulls, sample, populated: rows.length - missing - nulls }
}

export function DatasetSchema({ rows, failure, names, columns, selected, toggle }: {
  rows?: Row[] | null
  failure?: { message: string, retry: () => void }
  names: string[]
  columns: string[]
  selected: Map<string, number>
  toggle: (name: string) => void
}) {
  const tr = useTr()
  if (failure) return (
    <div role="alert" className="min-h-0 overflow-auto rounded-md border p-3 text-sm">
      <p className="mb-2 break-words">{failure.message}</p>
      <Button size="sm" variant="outline" onClick={failure.retry}>{tr("Retry")}</Button>
    </div>
  )
  if (!rows) return (
    <div role="status" aria-label={tr("Loading schema")} className="space-y-2">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-14" />
      <Skeleton className="h-14" />
    </div>
  )
  if (!rows.length) return <p className="text-sm text-muted-foreground">{tr("No records to inspect.")}</p>
  const sample = rows.slice(0, 100)
  // A fan-out selector synthesizes an array even for absent fields.
  // Profile arrays at their root so coverage always refers to records.
  const literal = new Set(columns)
  const fields = names.filter(name => !name.startsWith(nestedPrefix) || !name.includes('[]') ||
    literal.has(name))
  return (
    <section aria-label={tr("Dataset schema")} className="min-h-0 overflow-auto rounded-md border text-xs">
      <div className="sticky top-0 border-b bg-muted px-3 py-2 text-muted-foreground">
        {tr("Non-null values · First")} {sample.length} {tr("records on this page")}
        {fields.length > 100 && <div>{tr("Showing 100 of")} {fields.length} {tr("fields. Search to narrow results.")}</div>}
        {fields.length < names.length && <div>{tr("Arrays are summarized at the parent field.")}</div>}
      </div>
      {!fields.length && <p className="p-3">{tr("No matching fields")}</p>}
      {fields.slice(0, 100).map(name => {
        const { types, missing, nulls, sample: example, populated } = profileField(sample, name, literal.has(name))
        return (
          <label key={name} className="flex cursor-pointer items-start gap-2 border-b px-3 py-2 last:border-0 hover:bg-muted/50">
            <input type="checkbox" aria-label={name || tr('(unnamed)')} className="mt-0.5"
              checked={selected.has(name)} onChange={() => toggle(name)} />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="flex justify-between gap-2">
                <strong className="truncate font-mono" title={name}>{name || tr('(unnamed)')}</strong>
                <span className="shrink-0 tabular-nums">{populated}/{sample.length}</span>
              </span>
              <span className="text-muted-foreground">
                {[...types].map(([type, count]) => type + ' ' + count)
                  .concat(nulls ? ['null ' + nulls] : [], missing ? [tr('missing') + ' ' + missing] : []).join(' · ')}
              </span>
              {example && <code className="truncate" title={example}>{example}</code>}
            </span>
          </label>
        )
      })}
    </section>
  )
}
