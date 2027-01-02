import { useTr } from '@/i18n'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { readSample, sampleRows, encodeSample, type Sample } from '@/lib/sampling'
import type { RowsSource } from '@/lib/rows-source'
import type { CardImageSettings } from './CardImages'
import { ImageHealth } from './ImageHealth'

interface Props {
  initial?: 'jump' | 'sample' | 'health'
  source: RowsSource
  total: number | null
  pageStart: number
  current: number
  rows: Record<string, unknown>[]
  images?: CardImageSettings
  previous: number | null
  sample: Sample | null
  visit: (row: number, sample?: Sample) => void
  close: () => void
}

export function RowNavigator({ initial, source, total, current, pageStart, rows, images, previous, sample, visit, close }: Props) {
  const tr = useTr()
  const [target, setTarget] = useState(String(current))
  const [method, setMethod] = useState<Sample['method']>(sample?.method ?? 'random')
  const [count, setCount] = useState(String(sample?.count ?? 20))
  const [seed, setSeed] = useState(String(sample?.method === 'random' ? sample.value : 42))
  const [stride, setStride] = useState(String(sample?.method === 'stride' ? sample.value : 10))
  const pageEnd = pageStart + rows.length - 1
  const start = total === null ? pageStart : 1
  const end = total ?? pageEnd
  // A shared sample may have been created before the stream reached EOF.
  const [keepRange, setKeepRange] = useState(!!sample && sample.start >= start && sample.end <= end)
  const low = keepRange && sample ? sample.start : start
  const high = keepRange && sample ? sample.end : end
  const [from, setFrom] = useState(String(sample?.method === 'stride' ? sample.start : start))
  const spec = readSample(encodeSample({
    method, start: method === 'stride' ? Number(from) : low, end: high,
    count: Number(count), value: Number(method === 'random' ? seed : stride),
  }))
  const valid = spec && spec.start >= low ? spec : null
  const numbers = valid ? sampleRows(valid) : []
  const canVisit = (n: number) => Number.isSafeInteger(n) && n > 0 && n <= (total ?? Number.MAX_SAFE_INTEGER - 20)
  return (
    <Dialog open onOpenChange={open => { if (!open) close() }}>
      <DialogContent onOpenAutoFocus={event => {
        if (initial === 'health' && images) {
          event.preventDefault()
          document.getElementById('image-health-title')?.focus()
        } else if (initial === 'sample') {
          event.preventDefault()
          document.getElementById('sample-method')?.focus()
        }
      }} className="max-h-[90dvh] gap-3 overflow-y-auto">
        <DialogTitle>{tr("Navigate records")}</DialogTitle>
        <DialogDescription>
          {total === null ? tr("Streaming file. Jumping forward reads intervening rows. Sampling is limited to this page.") :
            total.toLocaleString() + ' ' + tr("records. Sampling covers the entire file.")}
        </DialogDescription>
        <form className="flex flex-wrap items-end gap-2" onSubmit={e => {
          e.preventDefault()
          if (canVisit(Number(target))) visit(Number(target))
        }}>
          <label className="min-w-24 flex-1 text-xs">{tr("Go to row")}
            <Input type="number" min={1} max={total ?? undefined} value={target} onChange={e => setTarget(e.target.value)} />
          </label>
          <Button size="sm" disabled={!canVisit(Number(target))}>{tr("Go")}</Button>
          <Button size="sm" variant="outline" type="button" onClick={() => visit(start + Math.floor(Math.random() * (end - start + 1)))}>{tr("Random")}</Button>
          {previous && canVisit(previous) && <Button size="sm" variant="outline" type="button"
            onClick={() => visit(previous)}>{tr("Resume #")}{previous}</Button>}
        </form>
        <section className="space-y-2 border-t pt-3 text-xs">
          <h3 className="text-sm font-medium">{tr("Sample · rows")} {low}–{high}</h3>
          {(low !== start || high !== end) && <Button size="xs" variant="outline" onClick={() => {
            setKeepRange(false)
            setFrom(String(start))
          }}>{tr("Use rows")} {start}–{end}</Button>}
          <div className="grid grid-cols-2 items-end gap-2 sm:grid-cols-4">
            <label>{tr("Method")}
              <select id="sample-method" className="block h-9 w-full rounded-md border bg-background px-1" value={method}
                onChange={e => setMethod(e.target.value === 'stride' ? 'stride' : 'random')}>
                <option value="random">{tr("Random")}</option><option value="stride">{tr("Stride")}</option>
              </select>
            </label>
            <label>{tr("Count (1–100)")}<Input type="number" min={1} max={100} value={count} onChange={e => setCount(e.target.value)} /></label>
            {method === 'random' ? <label>{tr("Seed")}<Input type="number" min={1} value={seed} onChange={e => setSeed(e.target.value)} /></label> : <>
              <label>{tr("Start")}<Input type="number" min={low} max={high} value={from} onChange={e => setFrom(e.target.value)} /></label>
              <label>{tr("Stride")}<Input type="number" min={1} value={stride} onChange={e => setStride(e.target.value)} /></label>
            </>}
          </div>
          {valid ? <p className="text-muted-foreground">{tr("Rows")} {numbers.slice(0, 6).join(', ')}{numbers.length > 6 && '…'}</p>
            : <p role="alert">{tr("Use positive integers within the indicated range.")}</p>}
          <Button size="sm" disabled={!valid} onClick={() => valid && visit(numbers[0], valid)}>{tr('Browse sample ({0})', numbers.length)}</Button>
        </section>
        {images ? <ImageHealth source={source} pageStart={pageStart} rows={rows} images={images} sample={numbers} visit={visit} />
          : <p className="text-xs text-muted-foreground">{tr("Set up Images to check image health.")}</p>}
      </DialogContent>
    </Dialog>
  )
}
