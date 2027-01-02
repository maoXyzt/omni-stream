import { type Message, uiLabel, useTr } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { available, imageChecks, pending, probeImages, skipped, type Check } from '@/lib/image-health'
import type { RowsSource } from '@/lib/rows-source'
import type { CardImageSettings } from './CardImages'

interface Props {
  images: CardImageSettings
  source: RowsSource
  pageStart: number
  rows: Record<string, unknown>[]
  sample: number[]
  visit: (row: number) => void
}

function exportReport(checks: Check[]) {
  const data = checks.map(({ row, field, index, path, result }) => JSON.stringify({ row, field, index, path, result }))
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([data.join('\n') + '\n'], { type: 'application/x-ndjson' }))
  a.download = 'image-failures.jsonl'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export function ImageHealth({ images, rows, source, pageStart, sample, visit }: Props) {
  const tr = useTr()
  const run = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<Check[]>([])
  const [notice, setNotice] = useState<
    { message: Message; args?: number[] } | { detail: string } | null
  >(null)
  useEffect(() => () => run.current?.abort(), [])
  const failures = report.filter(c => ![available, pending, skipped].includes(c.result))
  const done = report.filter(c => c.result !== pending).length
  const retryable = failures.some(c => c.url)
  async function check(numbers?: number[]) {
    run.current?.abort()
    const controller = new AbortController()
    run.current = controller
    const { signal } = controller
    setBusy(true)
    setNotice(null)
    const checks: Check[] = []
    let timer: number | undefined
    function publish() {
      if (!signal.aborted) setReport(checks.map(c => ({ ...c })))
    }
    try {
      if (numbers) {
        setReport([])
        for (const [i, n] of numbers.entries()) {
          setNotice({ message: 'Reading record {0} / {1}', args: [i + 1, numbers.length] })
          const data = rows[n - pageStart] ?? (await source.readRows(n - 1, n)).rows[0]
          if (signal.aborted) return
          if (!data) {
            setNotice({ message: 'Record #{0} is unavailable. Refresh the sample.', args: [n] })
            return
          }
          checks.push(...imageChecks(n, data, images.fields, images.baseFor))
          if (checks.length > 1000) {
            setNotice({ message: 'More than 1,000 entries. Select fewer fields or a smaller sample.' })
            return
          }
        }
      } else {
        checks.push(...report.map(c => c.url && c.result !== available ? { ...c, result: pending } : c))
      }
      setNotice(null)
      publish()
      await probeImages(checks, signal, () => {
        if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; publish() }, 150)
      })
      publish()
    } catch (error) {
      if (!signal.aborted) setNotice(error instanceof Error ? { detail: error.message } : { message: 'Unable to read records' })
    } finally {
      window.clearTimeout(timer)
      if (!signal.aborted) setBusy(false)
    }
  }
  return (
    <section className="space-y-2 border-t pt-3 text-xs">
      <h3 id="image-health-title" tabIndex={-1} className="text-sm font-medium">{tr("Image health")}</h3>
      <p className="text-muted-foreground">{tr("Checks storage access with HEAD, not decoding. May incur storage reads. External URLs are skipped. Up to 100 paths per field per row and 1,000 entries per run.")}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => check(rows.map((_, i) => pageStart + i))}>{tr("Check page")}</Button>
        <Button size="sm" variant="outline" disabled={busy || !sample.length} onClick={() => check(sample)}>{tr('Check sample ({0})', sample.length)}</Button>
        {busy && <Button size="sm" variant="secondary" onClick={() => {
          run.current?.abort()
          setBusy(false)
          setNotice({ message: 'Cancelled. Results are partial.' })
        }}>{tr("Cancel")}</Button>}
      </div>
      {notice && <p role="status">{'detail' in notice ? notice.detail : tr(notice.message, ...(notice.args ?? []))}</p>}
      {!!report.length && <>
        <div role="status">{done} / {report.length} {tr("processed ·")} {tr('{0} issue{1}', failures.length, failures.length === 1 ? '' : 's')} · {report.filter(c => c.result === skipped).length} {tr("skipped")}</div>
        {images.fields.map(field => {
          const tested = report.filter(c => c.field === field && c.url && c.result !== pending)
          const ok = tested.filter(c => c.result === available).length
          return <p key={field} className="break-all">{field} · {ok}/{tested.length} {tr("accessible")} {tested.length ? '(' + Math.round(ok / tested.length * 100) + '%)' : ''}</p>
        })}
        {!!failures.length && <>
          <div className="flex gap-2">
            <Button size="xs" variant="outline" disabled={busy || !retryable} onClick={() => check()}>{tr("Retry requests")}</Button>
            <Button size="xs" variant="outline" disabled={busy} onClick={() => exportReport(failures)}>{tr("Export issues")}</Button>
          </div>
          <div className="max-h-44 overflow-y-auto divide-y">
            {failures.map((c, i) => <button type="button" key={i} disabled={busy} className="block w-full break-all py-1 text-left hover:underline"
              onClick={() => visit(c.row)}>#{c.row} · {c.field} {c.index || ''} · {uiLabel(tr, c.result)} {c.path}</button>)}
          </div>
        </>}
      </>}
    </section>
  )
}
