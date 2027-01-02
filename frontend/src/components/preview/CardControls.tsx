import { useTr } from '@/i18n'
import { DatasetSchema } from './DatasetSchema'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { NestedFields } from './NestedFields'
import { useState } from 'react'
import { ArrowDown, ArrowUp, Pin, GripVertical, LayoutGrid, MessageSquare, List, ListFilter, Rows3 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { MAX_PINNED_FIELDS, togglePinnedField, fieldLimits, moveField, rankFields, type CardView } from '@/lib/card-view'
import { cn } from '@/lib/utils'

const layouts = ([['list', List], ['grid', LayoutGrid], ['compact', Rows3], ['conversation', MessageSquare]] as const)
const sizes = { s: 'Small', m: 'Medium', l: 'Large' } as const

interface Props {
  view: CardView
  onChange: (change: Partial<CardView>) => void
  preview?: (draft: Partial<CardView> | null) => void
  pageFailure?: { message: string, retry: () => void }
  rows?: Record<string, unknown>[] | null
  nested?: string[]
  hasChat?: boolean
  names: string[]
  images?: string[]
  custom: boolean
}

export function CardControls(props: Props) {
  const tr = useTr()
  const { view, onChange } = props
  const [open, setOpen] = useState(false)
  function toggle(value: boolean) {
    setOpen(value)
    if (value) props.preview?.({})
    if (!value) props.preview?.(null)
  }
  return (
    <Dialog open={open} onOpenChange={toggle}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" aria-label={tr("Card layout and size")} className="capitalize sm:hidden">
            {view.layout === 'conversation' ? tr("Chat") : tr(view.layout)} · {view.size.toUpperCase()}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {layouts.map(([layout, Icon]) => <DropdownMenuItem key={layout} className={cn('capitalize', layout === view.layout && 'text-primary')}
            onSelect={() => onChange({ layout })}><Icon />{tr(layout)}</DropdownMenuItem>)}
          <DropdownMenuSeparator />
          {(['s', 'm', 'l'] as const).map(size => <DropdownMenuItem key={size} className={size === view.size ? 'text-primary' : ''}
            onSelect={() => onChange({ size })}>{tr(sizes[size])}</DropdownMenuItem>)}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="hidden items-center gap-1 sm:flex">
        <div role="group" aria-label={tr("Card layout")} className="flex rounded-lg border bg-muted/40 p-0.5">
          {layouts.map(([layout, Icon]) => (
            <Button key={layout} variant="ghost" size="icon-xs" aria-pressed={view.layout === layout}
              aria-label={tr('{0} layout', tr(layout))} title={tr('{0} layout', tr(layout))}
              className={cn("text-muted-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:shadow-sm",
                layout === 'conversation' && props.hasChat && 'text-primary ring-1 ring-inset ring-primary/40')}
              onClick={() => onChange({ layout })}><Icon /></Button>
          ))}
        </div>
        <select aria-label={tr("Card size")} title={tr("Card size: small, medium or large")} value={view.size}
          className="h-7 rounded-md border bg-background px-1 text-xs pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          onChange={(e) => onChange({ size: e.target.value as CardView['size'] })}>
          {(['s', 'm', 'l'] as const).map((size) => <option key={size} value={size}>{tr(sizes[size])}</option>)}
        </select>
      </div>
      <DialogTrigger asChild>
        <Button size="sm" variant="ghost" className={cn('max-sm:px-1', view.fields && 'border-primary/50 text-primary')}>
          <ListFilter /> {tr("Fields")} {view.fields?.length}
        </Button>
      </DialogTrigger>
      {open && <FieldsDialog {...props} close={() => toggle(false)} />}
    </Dialog>
  )
}

function FieldsDialog({ pageFailure, rows, preview, nested = [], view, onChange, names, images, custom, close }: Props & { close: () => void }) {
  const tr = useTr()
  const [schema, setSchema] = useState(false)
  const [search, setSearch] = useState('')
  const [draft, setDraft] = useState(view)
  const { layout, size, fields } = draft
  const pins = draft.pins ?? []
  const selected = fields ?? (custom || layout === 'conversation' ? [] : rankFields(names, images).slice(0, fieldLimits[layout]))
  function update(change: Partial<CardView>) {
    const next = { ...draft, ...change }
    setDraft(next)
    preview?.(next)
  }
  function setSelected(fields: string[]) {
    update({ fields })
  }
  function pin(name: string) {
    update({ pins: togglePinnedField(pins, name) })
  }
  const [drag, setDrag] = useState<number | null>(null)
  const checked = new Map(selected.map((name, i) => [name, i]))
  const options = [...new Set([...selected, ...pins, ...names])]
  const matches = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase())
  const visible = options.filter(matches)
  const nestedMatches = nested.filter(matches)
  function apply() {
    onChange({ ...draft, pins })
    close()
  }

  return (
    <DialogContent sidePanel className="flex flex-col gap-3">
      <DialogHeader>
        <DialogTitle>{tr("Display fields")}</DialogTitle>
        <DialogDescription>
          {custom ? tr("Selected fields appear before your custom rules.") : tr("Choose fields for all pages. Drag or use the arrows to reorder.")}
          {' '}{tr("Pin up to")} {MAX_PINNED_FIELDS} {tr("values in the header. Apply to update the link.")}
        </DialogDescription>
      </DialogHeader>
      {!schema && (<div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        <label>{tr("Layout")}
          <select value={layout} className="mt-1 block h-8 w-full rounded-md border bg-background px-2 text-foreground capitalize"
            onChange={e => update({ layout: e.target.value as CardView['layout'] })}>
            {layouts.map(([value]) => <option key={value} value={value}>{tr(value)}</option>)}
          </select>
        </label>
        <label>{tr("Card size")}
          <select value={size} className="mt-1 block h-8 w-full rounded-md border bg-background px-2 text-foreground"
            onChange={e => update({ size: e.target.value as CardView['size'] })}>
            {Object.entries(sizes).map(([value, text]) => <option key={value} value={value}>{tr(text)}</option>)}
          </select>
        </label>
      </div>)}
      <div className="flex items-center gap-2">
        <Input type="search" aria-label={tr("Search fields")} placeholder={tr("Search fields")} value={search}
          onChange={(e) => setSearch(e.target.value)} />
        {rows !== undefined && <Button size="sm" variant={schema ? 'secondary' : 'outline'} aria-pressed={schema}
          onClick={() => setSchema(!schema)}>Schema</Button>}
      </div>
      {schema ? (
        <DatasetSchema failure={pageFailure} columns={names} rows={rows} names={[...new Set([...names, ...nested, ...selected, ...pins])].filter(matches)} selected={checked}
          toggle={name => setSelected(checked.has(name) ? selected.filter(n => n !== name) : [...selected, name])} />
      ) : <>
      <div className="flex items-center gap-1 text-xs">
        <span aria-live="polite" className="mr-auto text-muted-foreground">{tr('{0} selected', selected.length)}</span>
        <Button size="xs" variant="ghost" onClick={() => setSelected([...new Set([...selected, ...visible, ...nestedMatches])])}>
          {search.trim() ? tr("Select matches") : tr("Select all")}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => setSelected([])}>{tr("Clear")}</Button>
      </div>
      <div className="min-h-0 overflow-auto rounded-md border">
        {!visible.length && !nestedMatches.length && <p className="p-3 text-muted-foreground">{tr("No matching fields")}</p>}
        {visible.map((name) => {
          const i = checked.get(name) ?? -1
          const label = name || tr('(unnamed)')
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
                aria-label={tr('Pin {0} to header', label)} title={tr("Pin to header")}
                className="text-muted-foreground aria-pressed:text-primary"
                disabled={!pins.includes(name) && pins.length >= MAX_PINNED_FIELDS} onClick={() => pin(name)}><Pin /></Button>
              {i >= 0 && ([-1, 1] as const).map((step) => (
                <Button key={step} size="icon-sm" variant="ghost" disabled={i + step < 0 || i + step >= selected.length}
                  aria-label={step < 0 ? tr('Move {0} up', label) : tr('Move {0} down', label)}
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
      </>}
      <DialogFooter className="mt-auto flex-row items-center">
        <Button variant="ghost" className="mr-auto" onClick={() => update({ fields: null, pins: [] })}>{tr("Reset")}</Button>
        <Button variant="outline" onClick={close}>{tr("Cancel")}</Button>
        <Button onClick={apply} disabled={fields !== null && !selected.length && !custom && layout !== 'conversation' && !images?.length}>{tr("Apply")}</Button>
      </DialogFooter>
    </DialogContent>
  )
}
