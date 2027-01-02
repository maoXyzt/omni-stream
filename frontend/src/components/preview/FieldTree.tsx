import { useTr } from '@/i18n'
import { useMemo, useState } from 'react'
import { formatCell } from '@/lib/parquet'
import { isRecord } from '@/lib/nested-fields'

type Group = unknown[] | Record<string, unknown>
const batch = 20

// Only mount the part of a record the reader has opened. Embeddings can
// contain thousands of entries, so never enumerate array keys up front.
export function FieldTree({ value }: { value: Group }) {
  const tr = useTr()
  const [limit, setLimit] = useState(batch)
  const names = useMemo(() => Array.isArray(value) ? [] : Object.keys(value), [value])
  const count = Array.isArray(value) ? value.length : names.length
  return (
    <div className="space-y-0.5 border-l pl-2 text-xs">
      {!count && <span>{Array.isArray(value) ? '[]' : '{}'}</span>}
      {Array.from({ length: Math.min(limit, count) }, (_, index) => {
        const key = names[index] ?? String(index)
        const item = Array.isArray(value) ? value[index] : value[key]
        return <Entry key={key} name={key} value={item} />
      })}
      {count > limit && <button type="button" className="py-1 text-primary hover:underline"
        onClick={() => setLimit(n => n + batch)}>{tr('Show {0} more · {1} left', Math.min(count - limit, batch), count - limit)}</button>}
    </div>
  )
}

function Entry({ name, value }: { name: string; value: unknown }) {
  const tr = useTr()
  const [open, setOpen] = useState(false)
  const label = <span className="font-mono text-muted-foreground">{name || '(unnamed)'}</span>
  if (Array.isArray(value) || isRecord(value)) {
    return <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer py-0.5">{label} · {Array.isArray(value) ? tr('{0} items', value.length) : tr("Object")}</summary>
      {open && <FieldTree value={value} />}
    </details>
  }
  return <div>{label} {value == null ? 'null' : value === '' ? '""' : formatCell(value)}</div>
}
