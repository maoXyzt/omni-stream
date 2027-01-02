import { useTr } from '@/i18n'
import { useState } from 'react'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { Button } from '@/components/ui/button'

interface Props {
  current: number | null
  start: number
  length: number
  more: boolean
  sequence?: number[]
  visit: (n: number) => void
}

export function CardShortcuts({ current, start, length, more, sequence, visit }: Props) {
  const tr = useTr()
  const [help, setHelp] = useState(false)
  function available(event: KeyboardEvent) {
    return !event.isComposing && !document.querySelector('[role=dialog], [role=menu], [role=listbox]') &&
      !(event.target instanceof Element && event.target.closest('a,summary,[role=slider]'))
  }
  function targetRow() {
    const card = document.activeElement?.closest('article[id^="dataset-row-"]')
    const n = Number(card?.id.slice('dataset-row-'.length))
    return n && (!sequence || sequence.includes(n)) ? n : current
  }
  function move(event: KeyboardEvent, delta: number) {
    if (!available(event)) return
    const n = targetRow()
    const target = n === null ? start : sequence ? sequence[sequence.indexOf(n) + delta] : n + delta
    if (!target || target < 1 || (!sequence && target >= start + length && !more)) return
    event.preventDefault()
    visit(target)
  }
  function action(event: KeyboardEvent, name: string) {
    if (!available(event) || event.repeat) return
    if (event.key === 'Enter' && event.target instanceof Element && event.target.closest('button,[role=button]')) return
    const target = document.querySelector<HTMLButtonElement>('#dataset-row-' + (targetRow() ?? start) + ' [data-card-action="' + name + '"]')
    if (target) {
      event.preventDefault()
      target.click()
    }
  }
  const options = { includeMedia: true }
  useGlobalShortcut('j', e => move(e, 1), options)
  useGlobalShortcut('k', e => move(e, -1), options)
  useGlobalShortcut('enter', e => action(e, 'focus'), options)
  useGlobalShortcut('c', e => action(e, 'compare'), options)
  useGlobalShortcut('r', e => action(e, 'json'), options)
  useGlobalShortcut('?', e => { if (available(e)) setHelp(v => !v) }, options)
  useGlobalShortcut('escape', e => { if (help && available(e)) { e.preventDefault(); setHelp(false) } }, options)
  return <>
    <Button type="button" size="icon-xs" variant="ghost" className="max-sm:hidden" title={tr("Keyboard shortcuts (?)")}
      aria-label={tr("Keyboard shortcuts")} aria-expanded={help} onClick={() => setHelp(!help)}>?</Button>
    {help && <span className="basis-full py-1 text-xs text-muted-foreground">
      {tr("J / K Next / previous · G Go to · Enter Focus · C Compare · R Raw JSON")}
    </span>}
  </>
}
