import { NestedFields } from './NestedFields'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Pin, GripVertical, LayoutGrid, MessageSquare, List, ListFilter, Rows3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { fieldLimits, moveField, rankFields, type CardView } from '@/lib/card-view'
import { cn } from '@/lib/utils'

interface Props {
  view: CardView
  onChange: (change: Partial<CardView>) => void
  preview?: (draft: Partial<CardView> | null) => void
  nested?: string[]
  hasChat?: boolean
  names: string[]
  images?: string[]
  custom: boolean
}

export function CardControls(props: Props) {
  const { view, onChange } = props
  const [open, setOpen] = useState(false)
  function toggle(value: boolean) {
    setOpen(value)
    if (value) props.preview?.({})
    if (!value) props.preview?.(null)
  }
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <div className="flex items-center gap-1">
        <div role="group" aria-label="Card layout" className="flex rounded-lg border bg-muted/40 p-0.5">
          {([['list', List], ['grid', LayoutGrid], ['compact', Rows3], ['conversation', MessageSquare]] as const).map(([layout, Icon]) => (
            <Button key={layout} variant="ghost" size="icon-xs" aria-pressed={view.layout === layout}
              aria-label={layout + ' layout'} title={layout + ' layout'}
              className={cn("text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-sm",
                layout === 'conversation' && props.hasChat && 'text-primary ring-1 ring-inset ring-primary/40')}
              onClick={() => onChange({ layout })}><Icon /></Button>
          ))}
        </div>
        <select aria-label="Card size" title="Card size: small, medium or large" value={view.size}
          className="h-7 rounded-md border bg-background px-1 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          onChange={(e) => onChange({ size: e.target.value as CardView['size'] })}>
          {['s', 'm', 'l'].map((size) => <option key={size} value={size}>{{ s: 'Small', m: 'Medium', l: 'Large' }[size]}</option>)}
        </select>
      </div>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className={view.fields ? 'border-primary/50 text-primary' : undefined}>
          <ListFilter /> Fields {view.fields?.length}
        </Button>
      </DialogTrigger>
      {open && <FieldsDialog {...props} close={() => toggle(false)} />}
    </Dialog>
  )
}

function FieldsDialog({ preview, nested = [], view, onChange, names, images, custom, close }: Props & { close: () => void }) {
  const [search, setSearch] = useState('')
  const [selected, updateSelected] = useState(() =>
    view.fields ?? (custom || view.layout === 'conversation' ? [] : rankFields(names, images).slice(0, fieldLimits[view.layout])))
  const [pins, setPins] = useState(view.pins ?? [])
  function setSelected(fields: string[]) {
    updateSelected(fields)
    preview?.({ fields, pins })
  }
  function pin(name: string) {
    const next = pins.includes(name) ? pins.filter(n => n !== name) : [...pins, name]
    setPins(next)
    preview?.({ fields: selected, pins: next })
  }
  const [drag, setDrag] = useState<number | null>(null)
  const checked = new Map(selected.map((name, i) => [name, i]))
  const options = [...new Set([...selected, ...pins, ...names])]
  const visible = options.filter((name) => name.toLowerCase().includes(search.trim().toLowerCase()))
  const nestedMatches = nested.filter(name => name.toLowerCase().includes(search.trim().toLowerCase()))
  function apply(fields: string[] | null) {
    onChange({ fields, pins: fields === null ? [] : pins })
    close()
  }

  return (
    <DialogContent sidePanel className="flex flex-col gap-3">
      <DialogHeader>
        <DialogTitle>Display fields</DialogTitle>
        <DialogDescription>
          {custom ? 'Selected fields appear before your custom rules.' : 'Choose fields for all pages. Drag or use the arrows to reorder.'}
          {' '}Pin up to three values in the header. Apply to update the link.
        </DialogDescription>
      </DialogHeader>
      <Input type="search" aria-label="Search fields" placeholder="Search fields" value={search}
        onChange={(e) => setSearch(e.target.value)} />
      <div className="flex items-center gap-1 text-xs">
        <span aria-live="polite" className="mr-auto text-muted-foreground">{selected.length} selected</span>
        <Button size="xs" variant="ghost" onClick={() => setSelected([...new Set([...selected, ...visible, ...nestedMatches])])}>
          {search.trim() ? 'Select matches' : 'Select all'}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setSelected([])}>Clear</Button>
      </div>
      <div className="min-h-0 overflow-auto rounded-md border">
        {!visible.length && !nestedMatches.length && <p className="p-3 text-muted-foreground">No matching fields</p>}
        {visible.map((name) => {
          const i = checked.get(name) ?? -1
          const label = name || '(unnamed)'
          return (
            <div key={name} className={cn('flex items-center gap-1 border-b px-2 last:border-0', i >= 0 && 'bg-muted/30')}
              onDragOver={(e) => { if (drag !== null && i >= 0) e.preventDefault() }}
              onDrop={(e) => {
                e.preventDefault()
                if (drag !== null) setSelected(moveField(selected, drag, i))
                setDrag(null)
              }}>
              {i >= 0 && <span draggable onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', name)
                setDrag(i)
              }} onDragEnd={() => setDrag(null)} className="cursor-grab text-muted-foreground">
                <GripVertical className="pointer-events-none size-4" />
              </span>}
              <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2 pointer-coarse:min-h-11">
                <input type="checkbox" checked={i >= 0}
                  onChange={() => setSelected(i < 0 ? [...selected, name] : selected.filter((n) => n !== name))} />
                <span className="truncate font-mono text-xs" title={name}>{label}</span>
              </label>
              <Button size="icon-sm" variant="ghost" aria-pressed={pins.includes(name)}
                aria-label={'Pin ' + label + ' to header'} title="Pin to header"
                className="text-muted-foreground aria-pressed:text-primary"
                disabled={!pins.includes(name) && pins.length >= 3} onClick={() => pin(name)}><Pin /></Button>
              {i >= 0 && ([-1, 1] as const).map((step) => (
                <Button key={step} size="icon-sm" variant="ghost" disabled={i + step < 0 || i + step >= selected.length}
                  aria-label={'Move ' + label + (step < 0 ? ' up' : ' down')}
                  onClick={() => setSelected(moveField(selected, i, i + step))}>
                  {step < 0 ? <ArrowUp /> : <ArrowDown />}
                </Button>
              ))}
            </div>
          )
        })}
      </div>
      <NestedFields names={nested} selected={selected} search={search}
        toggle={name => setSelected(checked.has(name) ? selected.filter(n => n !== name) : [...selected, name])} />
      <DialogFooter className="flex-row items-center">
        <Button variant="ghost" className="mr-auto" onClick={() => apply(null)}>Reset</Button>
        <Button variant="outline" onClick={close}>Cancel</Button>
        <Button onClick={() => apply(selected)} disabled={!selected.length && !custom && view.layout !== 'conversation' && !images?.length}>Apply</Button>
      </DialogFooter>
    </DialogContent>
  )
}
