import { useState } from 'react'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { copyText } from '@/lib/clipboard'
import { downloadBlob } from '@/lib/file-export'
import { readVotes, resultsCsv, trials, voteKey, type Trial, type Vote } from '@/lib/blind-test'
import type { ImagePosition } from '@/lib/dataset-viewer'
import type { CardImageSettings } from './CardImages'
import { toast } from 'sonner'

export function BlindTest({ rows, start, images, pair, seed, file, change, error, retry }: {
  rows: Record<string, unknown>[]
  start: number
  images?: CardImageSettings
  pair: ImagePosition[]
  seed: number
  file: string
  change: (seed?: number) => void
  error: string | null
  retry: () => void
}) {
  const tests = images ? trials(rows, start, pair, images.baseFor, seed) : []
  const id = voteKey(file, pair, seed, tests)
  return <Dialog open onOpenChange={v => { if (!v) change() }}>
    <DialogContent showCloseButton={false} className="flex gap-2 max-sm:p-3 h-dvh max-h-dvh w-screen max-w-none flex-col rounded-none bg-background sm:max-w-none">
      <div className="flex flex-wrap items-center gap-2">
        <DialogTitle className="mr-auto">Blind test</DialogTitle>
        <Button size="sm" variant="outline" onClick={async () => {
          if (await copyText(window.location.href)) toast.success('Test link copied without votes')
          else toast.error('Copy the address from the browser')
        }}>Copy test link</Button>
        <Button size="sm" variant="ghost" onClick={() => change()}>Exit</Button>
      </div>
      <DialogDescription className="text-xs">Current page · Seed {seed} · Votes stay on this device.</DialogDescription>
      {error ? <div role="alert">{error} <Button onClick={retry}>Retry</Button></div>
        : !tests.length ? <p role="status">Waiting for image pairs…</p>
          : <Ballot key={id} id={id} seed={seed} tests={tests} change={change}
            labels={pair.map(p => p.field + ' [' + p.index + ']')} />}
    </DialogContent>
  </Dialog>
}

function Ballot({ id, seed, tests, labels, change }: {
  id: string, seed: number, tests: Trial[], labels: string[], change: (seed?: number) => void
}) {
  const [votes, setVotes] = useState<Vote[]>(() => {
    try { return readVotes(localStorage.getItem(id), tests.length) } catch { return [] }
  })
  const [prompt, showPrompt] = useState(false)
  const current = tests[votes.length]
  function save(next: Vote[]) {
    setVotes(next)
    try { localStorage.setItem(id, JSON.stringify(next)) }
    catch { toast.error('Progress could not be saved. Keep this tab open.') }
  }
  function undo() { save(votes.slice(0, -1)) }
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm tabular-nums" aria-live="polite">{votes.length} / {tests.length} rated or skipped</span>
      <Button size="sm" variant="outline" disabled={!votes.length} onClick={undo}>Undo</Button>
      {current?.prompt && <Button size="sm" variant="outline" aria-pressed={prompt} onClick={() => showPrompt(!prompt)}>Prompt</Button>}

    </div>
    {current ? <>
      {prompt && current.prompt && <p className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-sm">{current.prompt}</p>}
      <Round key={votes.length} trial={current} vote={v => save([...votes, v])} />
    </> : <div className="m-auto grid w-full max-w-lg gap-3 overflow-auto p-2">
      <h3 className="font-semibold">Results · {tests.length} records</h3>
      {([0, 1, 'tie', 'skip'] as const).map(v => {
        const label = typeof v === 'number' ? labels[v] : v === 'tie' ? 'Ties' : 'Skipped'
        const count = votes.filter(value => value === v).length
        return <div key={v} className="grid grid-cols-[1fr_auto] gap-2">
          <span className="break-all">{label}</span>
          <strong>{count}</strong>
          <progress aria-label={label} className="col-span-2 h-2 w-full" value={count} max={tests.length} />
        </div>
      })}
      <Button onClick={() => downloadBlob(new Blob([resultsCsv(tests, votes, labels, seed)], { type: 'text/csv;charset=utf-8' }), 'blind-test.csv')}>Export CSV</Button>
      <Button variant="outline" onClick={() => change(crypto.getRandomValues(new Uint32Array(1))[0] || 1)}>New test</Button>
    </div>}
  </>
}

function Round({ trial, vote }: { trial: Trial, vote: (value: Vote) => void }) {
  const [attempt, setAttempt] = useState(0)
  const [ready, setReady] = useState(0)
  const [failed, setFailed] = useState(false)
  const blocked = failed || ready !== 3
  const left = trial.left
  const right = left === 0 ? 1 : 0
  function key(e: KeyboardEvent, v: Vote) {
    e.preventDefault()
    if (!e.repeat && !blocked) vote(v)
  }
  useGlobalShortcut('arrowleft', e => key(e, left))
  useGlobalShortcut('arrowdown', e => key(e, 'tie'))
  useGlobalShortcut('arrowright', e => key(e, right))
  return <div className="flex min-h-0 flex-1 flex-col gap-3">
    <div className="grid min-h-0 flex-1 grid-rows-2 gap-2 sm:grid-cols-2 sm:grid-rows-1">
      {[left, right].map((side, i) => {
        const url = trial.urls[side]
        return <div key={side} className="relative min-h-0 overflow-hidden rounded-lg bg-muted">
          <span className="absolute left-2 top-2 rounded bg-black/70 px-2 py-1 text-white">{i ? 'B' : 'A'}</span>
          {url ? <img key={attempt} alt={i ? 'B' : 'A'} className="size-full object-contain" src={url} onError={() => setFailed(true)}
            onLoad={() => setReady(prev => prev | (1 << i))} />
            : <p className="p-12 text-center">Missing or external image. Skip this record.</p>}
        </div>
      })}
    </div>
    {failed && <p role="alert">Image unavailable. <Button size="sm" variant="outline" onClick={() => {
      setReady(0)
      setFailed(false)
      setAttempt(n => n + 1)
    }}>Retry</Button></p>}
    <div className="flex flex-wrap justify-center gap-2">
      <Button disabled={blocked} onClick={() => vote(left)}>← A</Button>
      <Button variant="secondary" disabled={blocked} onClick={() => vote('tie')}>↓ Tie</Button>
      <Button disabled={blocked} onClick={() => vote(right)}>B →</Button>
      <Button variant="outline" onClick={() => vote('skip')}>Skip</Button>
    </div>
  </div>
}
