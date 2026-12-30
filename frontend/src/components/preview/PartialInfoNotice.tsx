import { ChevronDown, Info } from 'lucide-react'

const FORMAT_LABELS = {
  csv: 'CSV',
  jsonl: 'JSONL',
  json: 'JSON',
} as const

interface PartialInfoNoticeProps {
  format: keyof typeof FORMAT_LABELS
}

export function PartialInfoNotice({ format }: PartialInfoNoticeProps) {
  return (
    <details className="group shrink-0 text-xs text-muted-foreground">
      <summary className="flex w-fit cursor-pointer items-center gap-1.5 rounded focus-visible:ring-2 focus-visible:ring-ring">
        <Info className="size-3.5" aria-hidden />
        {FORMAT_LABELS[format]} types are inferred. Row counts may change.
        <ChevronDown className="size-3.5 shrink-0 group-open:rotate-180" aria-hidden />
      </summary>
      <p className="mt-1 max-w-prose leading-relaxed">
        The final count is available after parsing the whole file. Jumping to
        the last page of a large file can exhaust browser memory. For frequent
        access to large datasets, convert to Parquet.
      </p>
    </details>
  )
}
