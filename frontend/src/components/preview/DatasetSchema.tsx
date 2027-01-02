import { fieldValue, nestedPrefix } from '@/lib/nested-fields'

type Row = Record<string, unknown>

function describe(value: NonNullable<unknown>) {
  if (Array.isArray(value)) return ['array', `[${value.length} items]`]
  if (value instanceof Uint8Array) return ['binary', `${value.byteLength} bytes`]
  if (value instanceof Date) return ['date', value.toString()]
  if (typeof value === 'object') return ['object', '{…}']
  const text = String(value)
  const example = text.length > 80 ? text.slice(0, 80) + '…' : text
  return [typeof value, typeof value === 'string' ? JSON.stringify(example) : example]
}

function profileField(rows: Row[], name: string) {
  const types = new Map<string, number>()
  let missing = 0
  let nulls = 0
  let sample = ''
  for (const row of rows) {
    const value = fieldValue(row, name)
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

export function DatasetSchema({ rows, names, selected, toggle }: {
  rows: Row[]
  names: string[]
  selected: Map<string, number>
  toggle: (name: string) => void
}) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No records to inspect.</p>
  const sample = rows.slice(0, 100)
  // A fan-out selector synthesizes an array even for absent fields.
  // Profile arrays at their root so coverage always refers to records.
  const fields = names.filter(name => !name.startsWith(nestedPrefix) || !name.includes('[]') ||
    sample.some(row => Object.hasOwn(row, name)))
  return (
    <section aria-label="Dataset schema" className="min-h-0 overflow-auto rounded-md border text-xs">
      <div className="sticky top-0 border-b bg-muted px-3 py-2 text-muted-foreground">
        Non-null values · First {sample.length} records on this page
        {fields.length > 100 && <div>Showing 100 of {fields.length} fields. Search to narrow results.</div>}
        {fields.length < names.length && <div>Arrays are summarized at the parent field.</div>}
      </div>
      {!fields.length && <p className="p-3">No matching fields</p>}
      {fields.slice(0, 100).map(name => {
        const { types, missing, nulls, sample: example, populated } = profileField(sample, name)
        return (
          <label key={name} className="flex cursor-pointer items-start gap-2 border-b px-3 py-2 last:border-0 hover:bg-muted/50">
            <input type="checkbox" aria-label={name || '(unnamed)'} className="mt-0.5"
              checked={selected.has(name)} onChange={() => toggle(name)} />
            <span className="grid min-w-0 flex-1 gap-1">
              <span className="flex justify-between gap-2">
                <strong className="truncate font-mono" title={name}>{name || '(unnamed)'}</strong>
                <span className="shrink-0 tabular-nums">{populated}/{sample.length}</span>
              </span>
              <span className="text-muted-foreground">
                {[...types].map(([type, count]) => type + ' ' + count)
                  .concat(nulls ? ['null ' + nulls] : [], missing ? ['missing ' + missing] : []).join(' · ')}
              </span>
              {example && <code className="truncate" title={example}>{example}</code>}
            </span>
          </label>
        )
      })}
    </section>
  )
}
