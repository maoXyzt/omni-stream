import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RotateCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { loadIndex, loadEntry, previewEntry, recommendations, TemplateChanged } from '@/lib/template-gallery'
import type { ViewTemplate } from '@/lib/view-template'

export function TemplateGallery({ columns, preview, close }: {
  columns: string[]
  preview: (template: ViewTemplate, cancel: () => void) => React.ReactNode
  close: () => void
}) {
  const [search, setSearch] = useState('')
  const [path, setPath] = useState<string | null>(null)
  const retried = useRef(false)
  function select(value: string | null) {
    retried.current = false
    setPath(value)
  }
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
  const selected = catalog.data?.value.find(entry => entry.path === path)
  const item = useQuery({
    queryKey: ['online-template', selected?.path, selected?.version],
    queryFn: ({ signal }) => {
      if (!selected) throw new Error('Select a template.')
      if (retried.current) return loadEntry(selected, signal)
      return previewEntry(selected, signal, async () => {
        retried.current = true
        forceRefresh.current = true
        const result = await catalog.refetch({ throwOnError: true })
        return result.data?.value ?? []
      })
    },
    enabled: !!selected, retry: false, networkMode: 'always', staleTime: 'static',
  })
  const entries = recommendations(catalog.data?.value ?? [], columns, search)
  return <div className="space-y-2">
    <div className="flex items-center gap-1">
      <strong className="mr-auto">Online templates · GitHub</strong>
      {!item.data && <Button size="xs" variant="ghost" disabled={catalog.isFetching} onClick={() => {
        select(null)
        forceRefresh.current = true
        void catalog.refetch()
      }}><RotateCw />Refresh</Button>}
      <Button size="xs" variant="ghost" onClick={close}>Back</Button>
    </div>
    {catalog.isFetching && <Loader2 aria-label="Loading catalog" className="size-4 animate-spin" />}
    {item.error instanceof TemplateChanged || (path && !selected && catalog.data)
      ? <p role="alert">This template changed or was removed. Refresh and select it again.</p>
      : (catalog.error || item.error) && <p role="alert">Cannot load from GitHub. Refresh or go back to import a JSON file.</p>}
    {(catalog.data?.stale || item.data?.stale) && <p role="status">GitHub unavailable. Using a saved copy.</p>}
    {selected && item.data ? preview(item.data.value, () => setPath(null)) : catalog.data && <>
      <Input aria-label="Search templates" placeholder="Search templates…" value={search}
        onChange={event => { setSearch(event.target.value); select(null) }} />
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
                onClick={() => {
                  select(entry.path)
                  if (active) void item.refetch()
                }}>
                {active && item.isFetching && <Loader2 className="animate-spin" />}
                {active && item.error ? 'Retry' : 'Preview'}
              </Button>
          </div>
        })}
      </div>
    </>}
  </div>
}
