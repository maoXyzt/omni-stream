import { useTr } from '@/i18n'
import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { clampPage } from '@/lib/directory-pages'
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
  const tr = useTr()
  const [draft, setDraft] = useState<{ page: number; value: string } | null>(null)
  if (draft && draft.page !== page) setDraft(null)
  if (page === 1 && !hasNext && !loading) return null

  function commit() {
    if (draft === null) return
    setDraft(null)
    const target = Number(draft.value)
    if (loading || !Number.isSafeInteger(target) || target < 1) return
    if (total !== null && target > total) {
      toast.info(tr("Page {0} doesn't exist — only {1} pages available.", target.toLocaleString(), total.toLocaleString()))
    }
    const next = clampPage(target, total)
    if (next !== page) onGoto(next)
  }

  // Native disabled drops focus when a slow page temporarily locks navigation.
  const canPrev = page > 1 && !loading
  const canNext = hasNext && !loading

  return (
    <nav aria-label={tr("Directory pages")} className="@container/pager shrink-0 border-t pt-2">
      <div className="flex flex-wrap items-center justify-end gap-x-2 gap-y-1 text-xs tabular-nums">
        <div role="status" className="mr-auto flex flex-col text-muted-foreground @md/pager:flex-row @md/pager:gap-2">
          {loading ? (
            <span>{tr("Loading page {0}…", page.toLocaleString())}</span>
          ) : failed ? (
            <span>{tr("Page {0} unavailable", page.toLocaleString())}</span>
          ) : (
            <>
              <span>
                <span className="@xl/pager:hidden">{tr('{0} item{1}', count.toLocaleString(), count === 1 ? '' : 's')}</span>
                <span className="hidden @xl/pager:inline">{tr('{0} item{1} on this page', count.toLocaleString(), count === 1 ? '' : 's')}</span>
              </span>
              {hasNext ? (
                <span className="font-medium text-primary">{tr("More available")}</span>
              ) : (
                <span>{tr("End of directory")}</span>
              )}
            </>
          )}
        </div>
        <div className="flex items-center gap-1 @md/pager:gap-2">
          <Button type="button" variant="outline" size="sm" aria-label={tr("Previous page")}
            aria-disabled={!canPrev || undefined} tabIndex={canPrev ? 0 : -1}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => { if (canPrev) onGoto(page - 1) }}>
            <ChevronLeft />
            <span className="hidden @md/pager:inline">{tr("Prev")}</span>
          </Button>
          <span className="hidden text-muted-foreground @md/pager:inline">{tr("Page")}</span>
          <Input
            type="number"
            min={1}
            max={total ?? undefined}
            inputMode="numeric"
            value={draft?.value ?? String(page)}
            onChange={(e) => setDraft({ page, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            onBlur={commit}
            disabled={loading}
            aria-label={tr("Jump to page")}
            className="h-8 w-12 px-1 text-center tabular-nums @md/pager:w-16"
          />
          {total !== null && <span className="text-muted-foreground">/ {total.toLocaleString()}</span>}
          <Button type="button" variant={hasNext ? 'default' : 'outline'} size="sm" aria-label={tr("Next page")}
            aria-disabled={!canNext || undefined} tabIndex={canNext ? 0 : -1}
            className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
            onClick={() => { if (canNext) onGoto(page + 1) }}>
            {tr("Next")} <ChevronRight />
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
  const tr = useTr()
  return (
    <>
      {onNext && <p className="text-sm text-muted-foreground">{tr("More items are available on the next page.")}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" onClick={onClear}>{tr("Clear filters")}</Button>
        {onNext && (
          <Button size="sm" disabled={loading} onClick={onNext} aria-label={tr("Next page with filters")}>
            {tr("Next page")} <ChevronRight />
          </Button>
        )}
      </div>
    </>
  )
}
