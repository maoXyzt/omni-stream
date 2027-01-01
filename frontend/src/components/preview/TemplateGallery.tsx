import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { loadIndex, loadEntry, recommendations } from '@/lib/template-gallery'
import type { Entry } from '@/lib/template-index'
import type { ViewTemplate } from '@/lib/view-template'

export function TemplateGallery({ columns, preview, close }: {
  columns: string[]
  preview: (template: ViewTemplate, cancel: () => void) => React.ReactNode
  close: () => void
}) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Entry | null>(null)
  const forceRefresh = useRef(false)
  const catalog = useQuery({
    queryKey: ['online-templates'],
    queryFn: ({ signal }) => {
      const refresh = forceRefresh.current
      forceRefresh.current = false
      return loadIndex(signal, refresh)
    },
    retry: false, networkMode: 'always', staleTime: 'static',
  })
  const item = useQuery({
    queryKey: ['online-template', selected?.path, selected?.version],
    queryFn: ({ signal }) => {
      if (!selected) throw new Error('Select a template.')
      return loadEntry(selected, signal)
    },
    enabled: !!selected, retry: false, networkMode: 'always', staleTime: 'static',
  })
  const entries = recommendations(catalog.data?.value ?? [], columns, search)
  return <div className="space-y-2">
    <div className="flex items-center gap-1">
      <strong className="mr-auto">Online templates · GitHub</strong>
      <Button size="xs" variant="ghost" disabled={catalog.isFetching} onClick={() => {
        setSelected(null)
        forceRefresh.current = true
        void catalog.refetch()
      }}><RotateCw />Refresh</Button>
      <Button size="xs" variant="ghost" onClick={close}>Back</Button>
    </div>
    {catalog.isFetching && <Loader2 aria-label="Loading catalog" className="size-4 animate-spin" />}
    {(catalog.error || item.error) && <p role="alert">Cannot load from GitHub. Refresh or go back to import a JSON file.</p>}
    {(catalog.data?.stale || item.data?.stale) && <p role="status">GitHub unavailable. Using a saved copy.</p>}
    {selected && item.data ? preview(item.data.value, () => setSelected(null)) : catalog.data && <>
      <Input aria-label="Search templates" placeholder="Search templates…" value={search}
        onChange={event => { setSearch(event.target.value); setSelected(null) }} />
      {!entries.length && <p>No matching templates.</p>}
      <div className="max-h-[36dvh] divide-y overflow-y-auto">
        {entries.map(({ entry, recommended }) => {
          const active = selected?.path === entry.path
          return <div key={entry.path} className="flex items-center gap-1 py-2">
            <div className="min-w-0 flex-1 break-words">
              <strong>{entry.summary.name}</strong>
              {recommended && <span className="ml-1 text-primary">Recommended</span>}
              <p className="text-muted-foreground">{entry.summary.description}</p>
            </div>
            <Button size="xs" variant="outline" disabled={catalog.isFetching || (active && item.isFetching)}
                onClick={() => active ? void item.refetch() : setSelected(entry)}>
                {active && item.isFetching && <Loader2 className="animate-spin" />}
                {active && item.error ? 'Retry' : 'Preview'}
              </Button>
          </div>
        })}
      </div>
    </>}
  </div>
}
