import { useTr } from '@/i18n'
import { nestedPrefix } from '@/lib/nested-fields'

interface Props {
  names: string[]
  selected: string[]
  toggle: (name: string) => void
  search: string
  limit?: number
}

export function NestedFields({ names, selected, toggle, search, limit = Infinity }: Props) {
  const tr = useTr()
  const matches = names.filter(n => n.startsWith(nestedPrefix) && n.toLowerCase().includes(search.trim().toLowerCase()))
  if (!matches.length) return null
  function tree(items: string[], depth: number) {
    const groups = new Map<string, string[]>()
    for (const name of items) {
      const part = name.slice(nestedPrefix.length).split('.')[depth]
      const group = groups.get(part) ?? []
      group.push(name)
      groups.set(part, group)
    }
    return [...groups].map(([key, group]) => {
      const name = group.find(n => n.split('.').length === depth + 1)
      const children = group.filter(n => n !== name)
      const checked = !!name && selected.includes(name)
      return <div key={key} className="ml-2 min-w-0 border-l pl-2">
        {name && <label className="flex min-h-8 items-center gap-2 font-mono text-xs" title={name}>
          <input type="checkbox" checked={checked} disabled={!checked && selected.length >= limit} onChange={() => toggle(name)} />
          <span className="truncate">{key}</span>
        </label>}
        {!!children.length && <details open={!!search.trim()}>
          <summary className="cursor-pointer truncate py-1 font-mono text-xs">{key}</summary>
          {tree(children, depth + 1)}
        </details>}
      </div>
    })
  }
  return <div className="max-h-48 overflow-auto border-t py-1">
    <p className="mb-1 text-xs text-muted-foreground">{tr("Nested fields · [] expands arrays")}</p>
    {tree(matches, 0)}
  </div>
}
