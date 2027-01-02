import { translate, useTr } from '@/i18n'
import { BlindTest } from './BlindTest'
import { ExperimentGrid } from './ExperimentGrid'
import { QuickFilter } from './QuickFilter'
import { embeddedUrl } from '@/lib/lance-images'
import { tooLarge } from '@/lib/lance-source'
import { cardColumns, completeRow } from '@/lib/parquet-cards'
import { SetupHint } from './SetupHint'
import { nestedFields } from '@/lib/nested-fields'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ellipsis, AlertCircle, ChevronLeft, ChevronRight, Shuffle, Images, Grid2X2, Loader2, RotateCw, Settings2 } from 'lucide-react'
import { toast } from 'sonner'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CardImageContext, useCardImages } from '@/hooks/use-card-images'
import { useRowsPresets } from '@/hooks/use-rows-presets'
import { useRowsViewConfig } from '@/hooks/use-rows-view-config'
import { useStorages } from '@/hooks/use-storage'
import { rowCardKey } from '@/lib/row-defaults'
import { presetMatch } from '@/lib/rows-applicability'
import { type Node } from '@/lib/rows-schema'
import { type ColumnInfo, type RowsSource } from '@/lib/rows-source'
import { canUseRowsPage, shouldKeepPreviousRowsPage } from '@/lib/rows-view-ux'
import { cn } from '@/lib/utils'
import { PageControls } from '@/components/preview/PageControls'
import { PartialInfoNotice } from '@/components/preview/PartialInfoNotice'
import { detectImageFields, imageLocations, imageSummary, readImageSetup, withImageSetup } from '@/lib/image-setup'
import { ImageSetupDialog } from './ImageSetupDialog'
import { ViewPresets } from './ViewPresets'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CardControls } from './CardControls'
import { type CardView, readCardView, withCardView } from '@/lib/card-view'
import { CardShortcuts } from './CardShortcuts'
import { DefaultRowCard } from './DefaultRowCard'
import { RowNode } from '@/components/preview/rows-render'
import { RulesDialog } from '@/components/preview/rows-rules-dialog'
import { pageParams, readComparison, readPosition, rowParams, sampleReturn, ROWS_PAGE, type Comparison, type ImagePosition } from '@/lib/dataset-viewer'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { encodeSample, lastRowKey, readSample, sampleRows, type Sample } from '@/lib/sampling'
import { SimilarRecords } from './SimilarRecords'
import { RowNavigator } from './RowNavigator'
import { DatasetViewer } from './DatasetViewer'

interface RowsViewProps {
  embedded?: { name: string; id: number }[]
  fileKey: string
  source: RowsSource
  storage?: string
}

export function RowsView(props: RowsViewProps) {
  const loading = useCardImages()
  return (
    <CardImageContext.Provider value={loading.context}>
      <RowsContent key={JSON.stringify([props.storage, props.fileKey])} {...props} loading={loading} />
    </CardImageContext.Provider>
  )
}

function RowsContent({ fileKey, source, storage, loading, embedded = [] }: RowsViewProps & {
  loading: ReturnType<typeof useCardImages>
}) {
  const tr = useTr()
  const { rules, decodeError, setRules } = useRowsViewConfig()

  // Resolve the full StorageDescriptor for the active storage so that image /
  // video / audio / link widgets can parse `s3://bucket/key` src values using
  // the same bucket-layout rules as the "Go to path" navigator. Mirrors the
  // pattern in FileList (`storages.find(s => s.name === storageName)`).
  const storagesQuery = useStorages()
  const {
    data: storagesData,
    error: storagesError,
    isError: storagesIsError,
    isPending: storagesIsPending,
    isFetching: storagesIsFetching,
    refetch: refetchStorages,
  } = storagesQuery
  const storageDescriptor = useMemo(
    () => storagesData?.storages.find((s) => s.name === storage),
    [storagesData, storage],
  )
  const storageRoster = useMemo(() => {
    if (storagesIsPending) return { status: 'loading' as const }
    if (storagesIsError && storagesData === undefined) {
      return {
        status: 'error' as const,
        message:
          storagesError instanceof Error
            ? storagesError.message
            : tr("failed to load storage list"),
        retry: () => void refetchStorages(),
        retrying: storagesIsFetching,
      }
    }
    return {
      status: 'ready' as const,
      descriptors: storagesData?.storages ?? [],
    }
  }, [tr,
    storagesData,
    storagesError,
    storagesIsError,
    storagesIsPending,
    storagesIsFetching,
    refetchStorages,
  ])

  const renderCtx = useMemo(
    () => ({
      fileKey,
      storage,
      storageDescriptor,
      storageRoster,
    }),
    [fileKey, storage, storageDescriptor, storageRoster],
  )
  const columns = source.columns
  // Wait for the menu to release its focus trap before opening another layer.
  const pendingTool = useRef<'rules' | 'health' | 'matrix' | 'jump' | 'sample' | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)

  // pageIndex lives in `?page=N` so reloads + shared links land on the
  // same page. Navigating to a different file path drops the param
  // automatically (it's part of the URL, not a hash), so file changes
  // don't need an explicit reset.
  const [searchParams, setSearchParams] = useSearchParams()
  const [setup, setSetup] = useState<{ field?: string; value?: string } | null>(null)
  const view = useMemo(() => readCardView(searchParams), [searchParams])
  const [draft, setDraft] = useState<Partial<CardView> | null>(null)
  const displayed = draft ? { ...view, ...draft } : view
  const grid = searchParams.get('matrix')
  function updateGrid(value: string | null) {
    const params = new URLSearchParams(searchParams)
    if (value === null) params.delete('matrix')
    else params.set('matrix', value)
    setSearchParams(params, { replace: true, state: location.state })
  }
  const rawImages = searchParams.get('images')
  const savedImages = useMemo(() => readImageSetup(rawImages), [rawImages])
  const repair = (field: string, value?: string) => setSetup({ field, value })
  const locations = savedImages && storagesData
    ? imageLocations(savedImages, storagesData.storages, fileKey, storage) : null
  const embeddedByName = new Map(embedded.map(f => [f.name, f.id]))
  const paths = savedImages?.fields.filter(name => !source.lance?.embedded?.some(f => f.name === name)) ?? []
  const imageFields = [...embeddedByName.keys(), ...paths]
  const images = (embedded.length ? storageDescriptor : locations) && imageFields.length ? {
    fields: imageFields,
    baseFor: (field: string) => {
      const id = embeddedByName.get(field)
      if (id === undefined || !storageDescriptor) return locations?.baseFor(field) ?? { ok: false as const, reason: tr("Unknown image field.") }
      return {
        ok: true as const, target: storageDescriptor, prefix: fileKey,
        embedded: (row: number) => embeddedUrl(fileKey, storageDescriptor.name, source.lance?.version, id, row),
      }
    },
    onRepair: repair,
  } : undefined
  const [navigation, setNavigation] = useState<'jump' | 'sample' | 'health' | null>(null)
  const navigatorOpen = navigation !== null
  const position = readPosition(searchParams)
  const { pageIndex, row: rowNumber } = position
  const navigate = useNavigate()
  const location = useLocation()
  const action = useNavigationType()
  const focus = position.viewer && searchParams.get('focus') === '1'
  const viewing = position.viewer && (!!imageFields.length || focus)
  const comparison = readComparison(searchParams, imageFields)
  const seed = Number(searchParams.get('blind'))
  const blind = comparison && Number.isInteger(seed) && seed > 0 && seed <= 0xffffffff
  function changeTest(value?: number) {
    const next = new URLSearchParams(searchParams)
    if (value) next.set('blind', String(value))
    else next.delete('blind')
    setSearchParams(next, { replace: true, state: location.state, flushSync: true })
  }
  const waitingForStorage = !!imageFields.length && !images
  const rawSample = searchParams.get('sample')
  const sample = readSample(rawSample)
  const sequence = sample ? sampleRows(sample) : []
  const cursor = sequence.indexOf(rowNumber ?? -1)
  const returnRow = sampleReturn(searchParams, sequence)
  const sampling = cursor >= 0 && !returnRow
  const queue = loading.context.queue
  useLayoutEffect(() => {
    if (viewing) {
      queue.setPaused(true)
      return
    }
    // Let the restored card scroll into view before admitting queued work.
    const frame = requestAnimationFrame(() => queue.setPaused(false))
    return () => cancelAnimationFrame(frame)
  }, [queue, viewing])
  const focusedRow = useRef<string | null>(null)
  const lastViewed = useRef<{ path: string; row: number; sample: string | null } | null>(null)
  const sourceKey = source.lance ? JSON.stringify([fileKey, source.lance.snapshot]) : fileKey
  const historyKey = lastRowKey(storage, sourceKey)
  const [resume] = useState(() => {
    try { return Number(localStorage.getItem(historyKey)) || null } catch { return null }
  })
  function visit(n: number, next?: Sample) {
    setNavigation(null)
    const params = rowParams(searchParams, n, viewing ? position : undefined,
      viewing ? comparison : undefined)
    if (next) {
      params.set('sample', encodeSample(next))
      params.delete('sampleReturn')
    } else if (!(viewing && (sampling || returnRow))) {
      params.delete('sample')
    }
    // Keep the next keyboard event in sync with the newly selected sample.
    setSearchParams(params, { replace: true, state: location.state, flushSync: true })
  }
  const setPageIndex = useCallback(
    (next: number | ((prev: number) => number)) => {
      setSearchParams((params) => {
        const result = pageParams(params, typeof next === 'function' ? next(readPosition(params).pageIndex) : next)
        result.delete('sample')
        return result
      }, { replace: true })
    }, [setSearchParams],
  )

  function showImage(number: number, image: ImagePosition, comparison?: Comparison, fullRecord = focus) {
    // Only opening the viewer adds history. Replacing within it keeps Back predictable.
    const params = rowParams(searchParams, number, image, comparison)
    if (fullRecord) params.set('focus', '1')
    if (!sequence.includes(number) && !params.has('sampleReturn')) params.delete('sample')
    setSearchParams(params, {
      replace: viewing,
      state: viewing ? location.state : { fromCards: true },
      flushSync: true,
    })
  }

  function closeViewer() {
    if (location.state?.fromCards) {
      void navigate(-1)
    } else if (rowNumber) {
      setSearchParams(rowParams(searchParams, returnRow ?? rowNumber), { replace: true })
    }
  }

  // Streaming sources surface the row count only through readRows results,
  // not the static `source.totalRows` snapshot. Lock the latest non-null
  // value in here so flipping back to a cached page (whose snapshot might
  // pre-date the count being known) doesn't lose the freshly-learned total.
  const [knownTotal, setKnownTotal] = useState<number | null>(source.totalRows)

  // Reset memoised total when the user opens a different file. pageIndex
  // resets via the URL change so it doesn't need an explicit reset here.
  useEffect(() => {
    setKnownTotal(source.totalRows)
  }, [storage, fileKey, source])

  // Page-scoped query. Previous cards stay visible while another page from
  // this file loads, but never leak across storage or file switches.
  const [viewsOpen, setViewsOpen] = useState(false)
  const projectionKey = useMemo(() => rules.length || dialogOpen || grid !== null || (!source.lance && (draft || setup || viewsOpen))
    ? undefined : JSON.stringify(cardColumns(source, draft || setup || viewsOpen ? { ...view, fields: null } : view, blind ? [...savedImages?.fields ?? [], 'prompt'] : savedImages?.fields)),
  [source, view, savedImages, rules.length, draft, setup, dialogOpen, viewsOpen, grid, blind])
  const projection = useMemo<string[] | undefined>(() =>
    projectionKey ? JSON.parse(projectionKey) : undefined, [projectionKey])
  const recordOptions = (index: number) => ({
    structuralSharing: !source.lance,
    queryKey: ['full-record', storage ?? null, sourceKey, index],
    queryFn: ({ signal }: { signal: AbortSignal }) => completeRow(source, index, signal),
    staleTime: Infinity,
  })
  const fullRecord = useQuery({
    ...recordOptions((rowNumber ?? 1) - 1),
    enabled: !blind && !!projection && viewing && !!rowNumber,
  })
  const pageOptions = useCallback((index: number) => ({
    structuralSharing: !source.lance,
    queryKey: ['rows-data', storage ?? null, sourceKey, index, ...(source.folder ? [source.folder.snapshot] : projection ? [projectionKey] : [])] as const,
    queryFn: async (context: { signal: AbortSignal }) => {
      const start = index * ROWS_PAGE
      const end = start + ROWS_PAGE
      const page = source.lance ? await source.readRows(start, end, projection, context.signal)
        : await source.readRows(start, end, ...(projection ? [projection] : []))
      return { pageIndex: index, page }
    },
    staleTime: Infinity,
  }), [storage, sourceKey, source, projection, projectionKey])
  const rowsQuery = useQuery({
    ...pageOptions(pageIndex),
    enabled: source.totalRows !== 0,
    placeholderData: (previousData, previousQuery) =>
      previousQuery && shouldKeepPreviousRowsPage(previousQuery.queryKey, storage, sourceKey) &&
      previousQuery.queryKey[4] === projectionKey
        ? previousData
        : undefined,
  })

  // Lock in totalRows whenever a read result reveals it.
  useEffect(() => {
    const v = rowsQuery.data?.page.totalRows
    if (v !== null && v !== undefined) {
      setKnownTotal((prev) => (prev === v ? prev : v))
    }
  }, [rowsQuery.data])

  const pageSettled = canUseRowsPage(rowsQuery)

  // Prefetch the next page once the current one resolves so paging
  // forward feels instant. `hasMore` from the current page's read
  // result is the authoritative "next page actually has data" signal —
  // for streaming sources the static `totalRows` may still be `null`.
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!pageSettled || sampling || setup || draft || dialogOpen || viewsOpen || grid !== null || blind) return
    if (!rowsQuery.data?.page.hasMore) return
    void queryClient.prefetchQuery(pageOptions(pageIndex + 1))
  }, [
    queryClient, pageOptions,
    setup, draft, dialogOpen, viewsOpen, grid, blind,
    sampling,
    pageIndex,
    rowsQuery.data?.page.hasMore,
    pageSettled,
  ])

  const page = rowsQuery.data?.page
  const renderedPageIndex = rowsQuery.data?.pageIndex ?? pageIndex
  const rows = page?.rows ?? []
  const fieldNames = useMemo(() => [...new Set([
    ...columns.map((c) => c.name), ...(page?.rows ?? []).flatMap(Object.keys),
  ])], [columns, page])
  const nested = useMemo(() => nestedFields(page?.rows ?? []), [page])
  const detected = useMemo(() => detectImageFields(page?.rows ?? [], nested), [page, nested])
  const hasChat = rows.some(row => Array.isArray(row.messages) || Array.isArray(row.conversations) ||
    (row.chosen != null && row.rejected != null) || (row.prompt != null && row.response != null))
  const totalRows = knownTotal
  const diagnostics = page?.diagnostics ?? source.diagnostics
  // First-page-in-flight is the only state that warrants the skeleton; a
  // failing page fetch keeps the prior page on screen via placeholderData,
  // so we never blank out.
  const firstLoading =
    source.totalRows !== 0 && rowsQuery.isPending && rowsQuery.isFetching
  const isFetching = rowsQuery.isFetching
  const errorMessage = rowsQuery.error ? describeError(rowsQuery.error) : null
  const storageAlert = storagesIsError ? (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>{storagesData ? tr("Storage list refresh failed") : tr("Could not load storage list")}</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-3">
        <span>
          {storagesError instanceof Error
            ? storagesError.message
            : storagesData ? tr("Using the last known storage list.") : tr("Retry to configure images.")}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetchStorages()}
          disabled={storagesIsFetching}
        >
          {storagesIsFetching ? (
            <Loader2 className="animate-spin" />
          ) : (
            <RotateCw />
          )}
          {storagesIsFetching ? tr("Retrying") : tr("Retry")}
        </Button>
      </AlertDescription>
    </Alert>
  ) : null

  // Page count is `null` while a streaming source hasn't surfaced the
  // total yet — PageControls switches the cap-display to `?` for that.
  const pageCount =
    totalRows !== null ? Math.max(1, Math.ceil(totalRows / ROWS_PAGE)) : null
  // hasMore: the freshest signal is the current page's readRows result. If
  // we have no page yet, fall back to derived state from the known total.
  const hasMore = page
    ? page.hasMore
    : totalRows !== null
      ? (pageIndex + 1) * ROWS_PAGE < totalRows
      : true

  // Ignore previous-page placeholders while crossing a page boundary.
  const activeRow = rowNumber && renderedPageIndex === pageIndex
    ? rows[(rowNumber - 1) % ROWS_PAGE] : undefined
  const pageStart = renderedPageIndex * ROWS_PAGE + 1
  const nextNumber = sampling ? sequence[cursor + 1] : (rowNumber ?? 0) + 1
  useGlobalShortcut('g', e => {
    if (document.querySelector('[role=menu]') || (!viewing && document.querySelector('[role=dialog]'))) return
    e.preventDefault()
    setNavigation('jump')
  }, { active: !blind && !navigatorOpen && !(viewing && waitingForStorage) && pageSettled && !!rows.length })
  useEffect(() => {
    if (returnRow || !pageSettled || !rows.length || (!activeRow && pageStart === 1)) return
    try { localStorage.setItem(historyKey, String(activeRow && rowNumber ? rowNumber : pageStart)) } catch { /* optional */ }
  }, [returnRow, pageSettled, rows.length, activeRow, pageStart, rowNumber, historyKey])
  useEffect(() => {
    if (!rowNumber || viewing) focusedRow.current = null
    if (viewing && rowNumber) {
      lastViewed.current = { path: location.pathname, row: returnRow ?? rowNumber, sample: rawSample }
      return
    }
    const previous = lastViewed.current
    lastViewed.current = null
    if (previous?.path === location.pathname && action === 'POP' && (previous.row !== rowNumber || previous.sample !== rawSample)) {
      const params = rowParams(searchParams, previous.row)
      if (previous.sample) params.set('sample', previous.sample)
      else params.delete('sample')
      setSearchParams(params, { replace: true })
      return
    }
    if (!activeRow || !rowNumber) return
    const anchor = JSON.stringify([location.pathname, rowNumber])
    if (focusedRow.current === anchor) return
    const card = document.getElementById('dataset-row-' + rowNumber)
    if (!card) return
    focusedRow.current = anchor
    card.scrollIntoView({ block: 'center' })
    card.focus({ preventScroll: true })
    card.animate?.([{ outline: '2px solid currentColor' }, { outline: '2px solid transparent' }], 1500)
  }, [viewing, returnRow, rawSample, rowNumber, activeRow, location.pathname, action, searchParams, setSearchParams])

  // Snap-back fallback for an URL ?page= that overshoots the actual data
  // (shared link, bookmark, or a streaming source whose stream resolved
  // smaller than the URL anticipated). Wait for the fetch to settle and
  // the total to be known, then redirect to the last valid page and tell
  // the user — silent snap would leave them wondering why their number
  // got rewritten. Mirrors the FileList pager's clamp-on-EOF UX.
  useEffect(() => {
    if (!pageSettled) return
    if (rowNumber && !activeRow && (knownTotal === 0 || (page && !page.hasMore))) {
      toast.info(translate('Row {0} is unavailable. Showing the nearest page.', rowNumber))
      const total = page?.totalRows ?? knownTotal
      setPageIndex(total ? Math.floor((total - 1) / ROWS_PAGE) : 0)
      return
    }
    // Streaming source still in flight — readRows hasn't surfaced a
    // total yet. The next page render will re-trigger this effect once
    // the stream drains and totalRows lands in `knownTotal`.
    if (knownTotal === null) return
    if (pageIndex === 0) return
    if (rows.length > 0) return
    const lastPageIndex =
      knownTotal === 0
        ? 0
        : Math.max(0, Math.ceil(knownTotal / ROWS_PAGE) - 1)
    if (pageIndex === lastPageIndex) return
    if (knownTotal === 0) {
      toast.info(translate("Page {0} doesn't exist — file is empty.", pageIndex + 1))
    } else {
      toast.info(
        translate("Page {0} doesn't exist — showing last page ({1}).", pageIndex + 1, lastPageIndex + 1),
      )
    }
    setPageIndex(lastPageIndex)
  }, [pageSettled, knownTotal, rows.length, pageIndex, setPageIndex, rowNumber, activeRow, page])

  const retry = () => {
    void rowsQuery.refetch()
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col gap-2', (setup || draft) && 'lg:pr-[28rem]')}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1 text-xs tabular-nums text-muted-foreground xl:gap-x-2">
          {!sampling && source.lance?.matches?.length !== 0 && <span>{formatRowRange(renderedPageIndex, ROWS_PAGE, rows.length, totalRows)}</span>}
          {!sampling && source.kind !== 'parquet' && source.kind !== 'folder' && source.kind !== 'lance' && <PartialInfoNotice format={source.kind} compact />}
          {diagnostics?.skippedLines && diagnostics.skippedLines > 0 && (
            <span
              className="rounded-md border border-dashed border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-xs text-amber-700 dark:text-amber-300"
              title={tr("Lines that didn't parse as a JSON object — most often empty or malformed entries")}
            >
              {tr('{0} line{1} skipped', diagnostics.skippedLines.toLocaleString(), diagnostics.skippedLines === 1 ? '' : 's')}
            </span>
          )}
          {!sampling && source.totalRows !== 0 && (pageCount !== 1 || hasMore || pageIndex > 0) && (
            <PageControls
              pageIndex={pageIndex}
              pageCount={pageCount}
              hasMore={hasMore}
              loading={isFetching}
              showLoadingStatus={rowsQuery.isPlaceholderData}
              onPrev={() => setPageIndex((p) => Math.max(0, p - 1))}
              onNext={() => setPageIndex((p) => p + 1)}
              onJump={(p) => setPageIndex(p)}
            />
          )}
          {sampling && sample && <div className="flex flex-wrap items-center gap-1 text-xs">
            <Button size="xs" variant="ghost" title={tr("Edit sample")} onClick={() => setNavigation('sample')}>
              {tr("Sample")} {cursor + 1} / {sequence.length} · #{rowNumber}
              <span className="hidden sm:inline">· {sample.method === 'random' ? tr("Seed") : tr("Stride")} {sample.value}</span>
            </Button>
            <Button size="icon-xs" variant="outline" aria-label={tr("Previous sample")} title={tr("Previous sample")} disabled={!pageSettled || cursor === 0} onClick={() => visit(sequence[cursor - 1], sample)}><ChevronLeft /></Button>
            <Button size="icon-xs" variant="outline" aria-label={tr("Next sample")} title={tr("Next sample")} disabled={!pageSettled || cursor + 1 === sequence.length} onClick={() => visit(sequence[cursor + 1], sample)}><ChevronRight /></Button>
            <Button size="xs" variant="ghost" onClick={() => visit(sequence[cursor])} aria-label={tr("End sample")}>{tr("End")}<span className="hidden sm:inline"> {tr("sample")}</span></Button>
          </div>}
          <Button size="sm" variant="ghost" className="hidden sm:inline-flex max-xl:px-1" title={tr("Go to row (G)")} disabled={!pageSettled || !rows.length}
            onClick={() => setNavigation('jump')}>{tr("Go to")} <kbd className="hidden text-xs text-muted-foreground lg:inline">G</kbd></Button>
          {!sampling && <Button size="sm" variant="ghost" className="hidden sm:inline-flex max-xl:px-1" title={tr("Sample records and check images")} disabled={!pageSettled || !rows.length}
            onClick={() => setNavigation('sample')}><Shuffle />{tr("Sample")}</Button>}
          {pageSettled && rows.length > 0 && !viewing && <CardShortcuts start={pageStart} length={rows.length} more={hasMore}
            current={activeRow ? rowNumber : null} sequence={sampling ? sequence : undefined}
            visit={n => visit(n, sampling && sample ? sample : undefined)} />}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1">
          <CardControls pageFailure={errorMessage ? { message: errorMessage, retry } : undefined}
            rows={pageSettled ? rows : null} preview={setDraft} nested={nested} hasChat={hasChat} view={view} names={fieldNames} images={images?.fields} custom={!!rules.length}
            onChange={(change) => setSearchParams((params) => withCardView(params, change), { replace: true, flushSync: true })} />
          {setup && !pageSettled && (source.kind === 'parquet' || source.lance) && (
            <Button size="sm" variant="ghost" onClick={() => setSetup(null)}>{tr("Cancel image setup")}</Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setSetup({})}
            className={cn('max-sm:px-1', savedImages && 'border-primary/50 text-primary')}
            title={savedImages ? imageSummary(savedImages) : tr("Set up image fields")}>
            <Images /><span className="max-[360px]:sr-only">{tr("Images")}</span>
            {savedImages ? <span>{savedImages.fields.length}</span> : detected.length > 0 && (
              <span className="hidden text-xs text-muted-foreground sm:inline">{detected.length} {tr("detected")}</span>
            )}
          </Button>
          {images && <Button className="hidden xl:inline-flex" variant="ghost" size="sm"
            disabled={!pageSettled || !rows.length} onClick={() => updateGrid('[]')}>
            <Grid2X2 />{tr("Experiment grid")}
          </Button>}
          <span className="mx-1 hidden h-4 border-l sm:block" />
          <ViewPresets pageFailure={errorMessage ? { message: errorMessage, retry } : undefined}
            rows={rows} onDiscovery={setViewsOpen} key={JSON.stringify([storage, fileKey])} storage={storage ?? ''} file={fileKey}
            columns={[...fieldNames, ...nested]} pageReady={pageSettled} storages={storagesData?.storages} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="max-sm:px-1" aria-label={tr("More card tools")} title={tr("More card tools")}>
                <Ellipsis />
                {rules.length > 0 && <span className="text-xs text-primary"><span className="sm:hidden">{rules.length}</span><span className="hidden sm:inline">{tr('{0} rule{1}', rules.length, rules.length === 1 ? '' : 's')}</span></span>}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" onCloseAutoFocus={event => {
              const tool = pendingTool.current
              pendingTool.current = null
              if (!tool) return
              event.preventDefault()
              if (tool === 'rules') setDialogOpen(true)
              else if (tool === 'matrix') updateGrid('[]')
              else setNavigation(tool)
            }}>
              <DropdownMenuItem className="sm:hidden" disabled={!pageSettled || !rows.length}
                onSelect={() => { pendingTool.current = 'jump' }}>{tr("Go to row")}</DropdownMenuItem>
              {!sampling && <DropdownMenuItem className="sm:hidden" disabled={!pageSettled || !rows.length}
                onSelect={() => { pendingTool.current = 'sample' }}><Shuffle />{tr("Sample")}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => { pendingTool.current = 'rules' }}><Settings2 />{tr("Advanced rules")}</DropdownMenuItem>
              {images && <DropdownMenuItem disabled={!pageSettled || !rows.length}
                onSelect={() => { pendingTool.current = 'matrix' }}><Images />{tr("Experiment grid")}</DropdownMenuItem>}
              {images && <DropdownMenuItem disabled={!pageSettled || !rows.length}
                onSelect={() => { pendingTool.current = 'health' }}><Images />{tr("Check images")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {pageSettled && !rawImages && !rules.length && !searchParams.has('fields') && !searchParams.has('rows') &&
        !rowNumber && !pageIndex && !view.pins && view.size === 'm' && view.layout === 'list' && (hasChat || detected.length > 0) &&
        <SetupHint key={historyKey} id={historyKey} chat={hasChat} fields={detected}
          configure={() => setSetup({})} conversation={() => setSearchParams(
            params => withCardView(params, { layout: 'conversation' }), { replace: true })} />}
      <ImageRetryBanner count={loading.count} retryAll={loading.retryAll} />
      {rawImages !== null && (!savedImages || locations?.problem) && (
        <Alert variant="destructive">
          <AlertCircle />
          <AlertTitle>{savedImages ? tr("Check image settings") : tr("Invalid image settings in this link")}</AlertTitle>
          <AlertDescription>
            {locations?.problem && <span className="break-all">{locations.problem.field} · {locations.problem.reason}</span>}
            <Button size="sm" variant="outline" onClick={() => setSetup({ field: locations?.problem?.field })}>{tr("Configure image root")}</Button>
          </AlertDescription>
        </Alert>
      )}
      {decodeError && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>{tr("Couldn't read rules from URL")}</AlertTitle>
          <AlertDescription>
            {tr(decodeError.message)}
            {decodeError.detail && <code className="break-all">{decodeError.detail}</code>}
          </AlertDescription>
        </Alert>
      )}

      {source.parquet && <QuickFilter source={source} storage={storage} file={fileKey} visit={visit} />}
      {!setup && storageAlert}

      <div data-rows-scroll
        aria-busy={isFetching || undefined}
        className={cn(
          'min-h-0 flex-1 overflow-auto transition-opacity',
          rowsQuery.isPlaceholderData && 'opacity-60',
        )}
      >
        <div className="flex flex-col gap-2">
          {rules.length === 0 && <MatchingPresets columns={columns} onApplyPreset={setRules} />}
          {firstLoading ? (
            <RowSkeletons count={3} ruleCount={rules.length || 1} />
          ) : totalRows === 0 && !errorMessage ? (
            <div className="rounded-md border border-dashed bg-muted/30 p-8 text-center text-sm text-muted-foreground">
              {source.lance?.matches ? tr("No matching records") : tr("Empty file")}
            </div>
          ) : (
            <div className={cn('grid min-w-0 items-start gap-2', displayed.layout === 'grid' ? {
              s: 'grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))]',
              m: 'grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))]',
              l: 'grid-cols-[repeat(auto-fill,minmax(min(100%,26rem),1fr))]',
            }[displayed.size] : 'grid-cols-1')}>
              {rows.map((row, i) => {
                const absoluteIndex = renderedPageIndex * ROWS_PAGE + i
                if (tooLarge(row)) return (
                  <Alert key={absoluteIndex} id={'dataset-row-' + (absoluteIndex + 1)} tabIndex={-1}>
                    <AlertTitle>#{absoluteIndex + 1} · {tr("Record too large. Select fewer fields.")}</AlertTitle>
                    <Button size="sm" variant="outline" disabled={isFetching} onClick={retry}>{tr("Retry")}</Button>
                  </Alert>
                )
                return (
                  <DefaultRowCard similarity={source.lance?.vectors?.length ?
                    <SimilarRecords vectors={source.lance.vectors} row={(source.lance.matches?.[absoluteIndex] ?? absoluteIndex) + 1}
                      distance={source.lance.distances?.[absoluteIndex]} /> : undefined}
                    key={rowCardKey(storage, fileKey, absoluteIndex)}
                    onOpen={(image) => showImage(absoluteIndex + 1, image)}
                    selected={absoluteIndex + 1 === rowNumber}
                    onFocusRecord={(image, comparison) => showImage(absoluteIndex + 1, image, comparison, true)}
                    onChange={change => setSearchParams(params => withCardView(params, change), { replace: true })}
                    loadFull={projection ? () => queryClient.fetchQuery(recordOptions(absoluteIndex)) : undefined}
                    index={absoluteIndex} images={images} onRepair={repair}
                    view={displayed} row={row} ctx={renderCtx}>
                    {rules.length ? rules.map((node, j) => (
                      <RowNode key={j} node={node} row={row} ctx={renderCtx} />
                    )) : null}
                  </DefaultRowCard>
                )
              })}
            </div>
          )}
          {errorMessage && (
            <Alert variant="destructive">
              <AlertCircle className="size-4" />
              <AlertTitle>{tr("Failed to load rows")}</AlertTitle>
              <AlertDescription className="flex flex-col gap-3">
                <span>{errorMessage}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={retry}
                  disabled={isFetching}
                  className="self-start"
                >
                  {isFetching ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <RotateCw className="size-4" />
                  )}
                  {tr("Retry")}
                </Button>
              </AlertDescription>
            </Alert>
          )}
        </div>
      </div>

      {grid !== null && images && !viewing && pageSettled && rows.length > 0 &&
        <ExperimentGrid key={JSON.stringify([pageStart, rawImages])} raw={grid} update={updateGrid}
          images={images} start={pageStart} rows={rows} names={[...fieldNames, ...nested]} />}
      {blind && comparison && <BlindTest
        rows={pageSettled ? rows : []} start={pageStart} images={images}
        pair={[position, comparison.second]} seed={seed} file={historyKey} change={changeTest}
        error={waitingForStorage && storagesIsError ? describeError(storagesError) : errorMessage}
        retry={waitingForStorage && storagesIsError ? () => void refetchStorages() : retry} />}
      {!blind && viewing && rowNumber && (
        <DatasetViewer startBlind={() => changeTest(crypto.getRandomValues(new Uint32Array(1))[0] || 1)} number={rowNumber} total={totalRows} row={waitingForStorage ? undefined : projection ? fullRecord.data : activeRow} focus={focus}
          images={images ?? { fields: [], onRepair: repair, baseFor: () => ({ ok: false, reason: tr("No image setup") }) }}
          navigationOpen={navigatorOpen} navigate={() => setNavigation('jump')}
          sample={sampling ? { sequence, cursor } : undefined}
          nextRow={activeRow && nextNumber ? rows[nextNumber - pageStart] : undefined}
          preferred={position} comparison={comparison} fields={view.fields} hasNext={rowNumber < pageIndex * ROWS_PAGE + rows.length || hasMore}
          error={waitingForStorage && storagesIsError ? tr("Unable to load image storages") : projection && fullRecord.error ? describeError(fullRecord.error) : tooLarge(activeRow) ? tr("Record too large. Select fewer fields.") : errorMessage}
          retry={waitingForStorage && storagesIsError ? () => void refetchStorages() : projection && fullRecord.error ? () => void fullRecord.refetch() : retry} go={showImage} close={closeViewer} />
      )}
      {navigatorOpen && pageSettled && !!rows.length && <RowNavigator initial={navigation ?? undefined}
        previous={resume} pageStart={pageStart} current={rowNumber ?? pageStart} rows={rows}
        sample={sampling ? sample : null} images={images} source={source} total={totalRows}
        visit={visit} close={() => setNavigation(null)} />}
      {setup && ((source.kind !== 'parquet' && !source.lance) || pageSettled) && (
        <ImageSetupDialog
          fileKey={fileKey}
          source={storage ?? ''}
          storageAlert={storageAlert}
          storages={storagesData?.storages ?? []}
          rows={rows}
          columns={columns.map((c) => c.name)}
          nested={nested}
          detected={detected}
          saved={savedImages}
          repair={setup}
          onClose={() => setSetup(null)}
          onApply={(next) => {
            setSearchParams((params) => withImageSetup(params, next), { replace: true })
            setSetup(null)
          }}
        />
      )}
      <RulesDialog
        open={dialogOpen}
        rules={rules}
        columns={columns}
        // Live-preview pane in the dialog uses the first row of whatever
        // page the user is currently on — matches the rows they're seeing
        // behind the dialog rather than always anchoring to row 1.
        sampleRow={rows[0]}
        sampleIndex={renderedPageIndex * ROWS_PAGE}
        renderCtx={renderCtx}
        onClose={() => setDialogOpen(false)}
        onSave={(next) => {
          setRules(next)
          setDialogOpen(false)
        }}
      />
    </div>
  )
}

interface MatchingPresetsProps {
  columns: ColumnInfo[]
  onApplyPreset: (rules: Node[]) => void
}

function MatchingPresets({ columns, onApplyPreset }: MatchingPresetsProps) {
  const tr = useTr()
  // Limit suggestions so saved presets do not crowd out the records.
  const presets = useRowsPresets()
  const fittingPresets = useMemo(() => {
    const colNames = columns.map((c) => c.name)
    return presets.presets
      .map((preset) => ({ preset, match: presetMatch(preset.rules, colNames) }))
      .filter((x) => x.match.fits && x.match.referenced.size > 0)
      .slice(0, 6)
  }, [presets.presets, columns])

  if (!fittingPresets.length) return null
  return (
    <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
      {tr("Compatible rule presets")}
      {fittingPresets.map(({ preset }) => (
        <Button key={preset.id} size="sm" variant="outline" className="max-w-full"
          onClick={() => onApplyPreset(preset.rules)}>
          <span className="truncate">{preset.name}</span>
        </Button>
      ))}
    </div>
  )
}

function RowSkeletons({ count, ruleCount }: { count: number; ruleCount: number }) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="rounded-md border bg-card">
          <Skeleton className="h-6 w-32 rounded-none rounded-t-md" />
          <div className="flex flex-col gap-3 p-3">
            {Array.from({ length: ruleCount }).map((__, j) => (
              <Skeleton key={j} className="h-16 w-full" />
            ))}
          </div>
        </div>
      ))}
    </>
  )
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}

// Header counter. Three states map to three phrasings:
//   * totalRows = 0           → "Empty file"
//   * totalRows known         → "Rows X–Y of N"
//   * totalRows null (stream) → "Rows X–Y, still streaming…"
function formatRowRange(
  pageIndex: number,
  pageSize: number,
  rowsInPage: number,
  totalRows: number | null,
): string {
  if (totalRows === 0) return translate("Empty file")
  const firstRow = pageIndex * pageSize + 1
  const lastRow = pageIndex * pageSize + rowsInPage
  if (lastRow < firstRow) {
    // Page index past the actual data (over-shoot via the jump input).
    return totalRows !== null
      ? translate("Past end ({0} rows total)", totalRows.toLocaleString())
      : '—'
  }
  if (totalRows === null) {
    return translate("Rows {0}–{1}, still streaming…", firstRow.toLocaleString(), lastRow.toLocaleString())
  }
  return translate("Rows {0}–{1} of {2}", firstRow.toLocaleString(), lastRow.toLocaleString(), totalRows.toLocaleString())
}

export function ImageRetryBanner({ count, retryAll }: { count: number; retryAll: () => void }) {
  const tr = useTr()
  if (!count) return null
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <span role="status">{tr('{0} image{1} failed to load', count, count === 1 ? '' : 's')}</span>
      <Button size="xs" variant="outline" onClick={retryAll}><RotateCw /> {tr("Retry failed images")}</Button>
    </div>
  )
}
