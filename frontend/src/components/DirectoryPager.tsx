import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from './ui/button'
import { Input } from './ui/input'

interface PagerProps {
  page: number
  total: number | null
  count: number
  hasNext: boolean
  loading: boolean
  failed: boolean
  onGoto: (target: number) => void
}

export function DirectoryPager({ page, total, count, hasNext, loading, failed, onGoto }: PagerProps) {
  const [draft, setDraft] = useState<string | null>(null)
  if (page === 1 && !hasNext && !loading) return null

  function commit() {
    if (draft === null) return
    setDraft(null)
    const target = Number(draft)
    if (loading || !Number.isSafeInteger(target) || target < 1) return
    if (total !== null && target > total) {
      toast.info(`Page ${target.toLocaleString()} doesn't exist — only ${total.toLocaleString()} pages available.`)
    }
    const next = total === null ? target : Math.min(target, total)
    if (next !== page) onGoto(next)
  }

  return (
    <nav aria-label="Directory pages" className="@container/pager shrink-0 border-t pt-2">
      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs tabular-nums">
        <div role="status" className="mr-auto flex flex-col text-muted-foreground @md/pager:flex-row @md/pager:gap-2">
          {loading ? (
            <span>Loading page {page.toLocaleString()}…</span>
          ) : failed ? (
            <span>Page {page.toLocaleString()} unavailable</span>
          ) : (
            <>
              <span>{count.toLocaleString()} {count === 1 ? 'item' : 'items'}<span className="hidden @xl/pager:inline"> on this page</span></span>
              {hasNext ? (
                <span className="font-medium text-primary">More available</span>
              ) : (
                <span>End of directory</span>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-1 @md/pager:gap-2">
          <Button type="button" variant="outline" size="sm" aria-label="Previous page"
            disabled={page <= 1 || loading} onClick={() => onGoto(page - 1)}>
            <ChevronLeft />
            <span className="hidden @md/pager:inline">Prev</span>
          </Button>
          <span className="hidden text-muted-foreground @md/pager:inline">Page</span>
          <Input
            type="number"
            min={1}
            max={total ?? undefined}
            inputMode="numeric"
            value={draft ?? String(page)}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            onBlur={commit}
            disabled={loading}
            aria-label="Jump to page"
            className="h-8 w-12 px-1 text-center tabular-nums @md/pager:w-16"
          />
          {total !== null && <span className="text-muted-foreground">/ {total.toLocaleString()}</span>}
          <Button type="button" variant={hasNext ? 'default' : 'outline'} size="sm" aria-label="Next page"
            disabled={!hasNext || loading} onClick={() => onGoto(page + 1)}>
            Next <ChevronRight />
          </Button>
        </div>
      </div>
    </nav>
  )
}

export function FilterPageActions({ onClear, onNext, loading }: {
  onClear: () => void
  onNext?: () => void
  loading: boolean
}) {
  return (
    <>
      {onNext && <p className="text-sm text-muted-foreground">More items are available on the next page.</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={onClear}>Clear filters</Button>
        {onNext && (
          <Button size="sm" disabled={loading} onClick={onNext} aria-label="Next page with filters">
            Next page <ChevronRight />
          </Button>
        )}
      </div>
    </>
  )
}
