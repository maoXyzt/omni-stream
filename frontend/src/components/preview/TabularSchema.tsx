import { useTr } from '@/i18n'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { cn } from '@/lib/utils'

export function Stat({
  label,
  value,
  mono,
}: {
  label: string
  value: string
  mono?: boolean
}) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={mono ? 'font-mono text-xs' : ''}>{value}</dd>
    </div>
  )
}

export function SchemaTable({ columns, modeLabel, selection }: {
  columns: { id?: number; name: string; type: string; repetition: string; omitted?: boolean }[]
  modeLabel?: string
  selection?: {
    available: number[]
    selected: ReadonlySet<number>
    onChange: (ids: Set<number>) => void
  }
}) {
  const tr = useTr()
  const headerChecked = !selection?.selected.size
    ? false
    : selection.selected.size === selection.available.length
      ? true
      : 'indeterminate'
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader className="bg-muted/70 [&_tr]:border-b">
          <TableRow>
            {selection && (
              <TableHead className="w-8">
                <Checkbox
                  aria-label={tr("Select all previewable columns")}
                  disabled={!selection.available.length}
                  checked={headerChecked}
                  onCheckedChange={checked => selection.onChange(new Set(checked ? selection.available : []))}
                />
              </TableHead>
            )}
            <TableHead className="w-48 text-foreground">{tr("Name")}</TableHead>
            <TableHead className="text-foreground">{tr("Type")}</TableHead>
            <TableHead className="w-28 text-foreground">{modeLabel ?? tr("Repetition")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {columns.map(({ id, name, type, repetition, omitted }) => (
            <TableRow key={id ?? name} className="odd:bg-muted/30">
              {selection && id !== undefined && (
                <TableCell className="align-top">
                  <Checkbox
                    aria-label={tr("Preview {0}", name)}
                    checked={selection.selected.has(id)}
                    disabled={omitted}
                    onCheckedChange={checked => {
                      const next = new Set(selection.selected)
                      if (checked) next.add(id)
                      else next.delete(id)
                      selection.onChange(next)
                    }}
                  />
                </TableCell>
              )}
              <TableCell className="font-mono text-xs align-top text-sky-700 dark:text-sky-300">
                {name}
              </TableCell>
              {/* Nested signatures (LIST<STRUCT<...>>) can get long; allow
                  wrapping at type-list boundaries so the table stays usable. */}
              <TableCell className="font-mono text-xs whitespace-normal break-words align-top text-rose-700 dark:text-rose-300">
                {type}
                {omitted && <span className="ml-2 text-muted-foreground">{tr("(value omitted)")}</span>}
              </TableCell>
              <TableCell
                className={cn(
                  'text-xs align-top',
                  repetition === 'REQUIRED' && 'text-emerald-700 dark:text-emerald-300',
                  repetition === 'OPTIONAL' && 'text-muted-foreground',
                  repetition === 'REPEATED' && 'text-violet-700 dark:text-violet-300',
                )}
              >
                {repetition}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
