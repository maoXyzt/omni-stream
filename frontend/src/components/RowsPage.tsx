import { useEffect } from 'react'
import { LanguagePicker } from './LanguagePicker'
import { useTr } from '@/i18n'
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowLeft, Link2, Loader2, RotateCw } from 'lucide-react'

import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { proxyUrl } from '@/api/storage'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { TokenPrompt } from '@/components/TokenPrompt'
import { RowsView } from '@/components/preview/RowsView'
import { useStorages } from '@/hooks/use-storage'
import { extractErrorDetail } from '@/lib/api-error'
import { copyText } from '@/lib/clipboard'
import { folderSource } from '@/lib/folder-source'
import { isMultiBucketS3 } from '@/lib/storage-display'
import { datasetPrefix } from '@/lib/route-path'
import { folderLink } from '@/lib/image-inspection'
import { withImageSetup, MAX_IMAGE_FIELDS } from '@/lib/image-setup'
import { hasCardSettings } from '@/lib/card-view'
import { detectEmbedded, embeddedSelection } from '@/lib/lance-images'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from './ui/dropdown-menu'
import { SimilarRecords } from './preview/SimilarRecords'
import { switchVersion } from '@/lib/lance-history'
import { LanceHistory } from './preview/LanceHistory'
import { LanceFilter } from './preview/LanceFilter'
import { lanceSource } from '@/lib/lance-source'
import { loadRowsSource } from '@/lib/rows-source'

export function RowsPage({ folder = false }: { folder?: boolean }) {
  const tr = useTr()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const params = useParams()
  // ViewPresets writes the resolved folder view (or explicit list layout)
  // to the URL. Until then a bare link could resolve differently elsewhere.
  const [search, setSearch] = useSearchParams()
  const storageName = params.storage ?? ''
  // React Router's catch-all `*` is unescaped. Strip leading slashes so the
  // first segment is the file's top-level directory, not an empty string.
  const path = (params['*'] ?? '').replace(/^\/+/, '')

  const lance = !folder && /\.lance\/?$/i.test(path)
  const dataset = lance && path.endsWith('/')
  const filter = lance ? search.get('lf') : null
  const similar = lance ? search.get('similar') : null
  const version = lance ? search.get('version') : null
  const fileKey = folder ? datasetPrefix(path) : dataset ? path.slice(0, -1) : path
  const storagesQuery = useStorages()
  const storage = storagesQuery.data?.storages.find(s => s.name === storageName)
  const folderRoot = folder && !fileKey
  const bucketList = folderRoot && isMultiBucketS3(storage)
  const src = proxyUrl(fileKey, storageName || undefined)

  const sourceQuery = useQuery({
    queryKey: lance ? ['lance-source', storageName, path, version, ...(similar !== null ? [filter, similar] : filter === null ? [] : [filter])] : [folder ? 'folder-source' : 'rows-source', storageName, fileKey] as const,
    queryFn: lance ? async ({ signal }) => {
      const source = await lanceSource(path, storageName, version, signal, filter, similar)
      if (version === null && source.lance?.version && !signal.aborted) {
        queryClient.setQueryData(['lance-source', storageName, path, String(source.lance.version), ...(similar !== null ? [filter, similar] : filter === null ? [] : [filter])], source)
      }
      return source
    } : folder ? ({ signal }) => folderSource(fileKey, storageName, signal) : () => loadRowsSource(src, fileKey),
    enabled: !!fileKey || (folderRoot && !!storage && !bucketList),
    staleTime: lance && !version ? 0 : filter !== null || similar !== null ? Infinity : 60_000,
    gcTime: lance && !version ? 0 : undefined,
    refetchOnWindowFocus: folder || lance ? false : undefined,
    retry: folder || lance ? false : 1,
  })

  const info = sourceQuery.data?.lance
  const candidates = info?.embedded ?? []
  const rawEmbedded = search.get('embedded')
  const auto = info?.matches?.length !== 0 && !!candidates.length && rawEmbedded === null && (!dataset || !!version)
  const detection = useQuery({
    queryKey: ['lance-images', storageName, path, info?.snapshot],
    queryFn: ({ signal }) => detectEmbedded(candidates, path, storageName, info?.version, sourceQuery.data?.totalRows ?? 0, signal, info?.matches),
    enabled: auto,
    retry: false,
    staleTime: Infinity,
  })
  const embedded = embeddedSelection(candidates, rawEmbedded, detection.data)
  const canCopy = ((filter === null && similar === null) || !!info?.matches) && hasCardSettings(search) && (!dataset || !!version) && !auto

  const location = useLocation()
  useEffect(() => {
    // Preserve the current scroll position, active controls and viewer history
    // when recognition finishes after the first page has rendered.
    if (!auto || !detection.isSuccess || !hasCardSettings(search)) return
    const resolved = new URLSearchParams(search)
    resolved.set('embedded', JSON.stringify(detection.data))
    setSearch(resolved, { replace: true, state: location.state })
  }, [auto, detection.isSuccess, detection.data, search, setSearch, location.state])

  // Validate storage exists in the user's roster — typo'd / removed storage
  // bounces to root instead of looping on a perpetual error.
  if (storagesQuery.data && storageName && !storage) {
    return <Navigate to="/" replace />
  }

  // An empty prefix is valid only for a folder dataset. A multi-bucket
  // storage must select a bucket before we can scan its contents.
  if ((!folder && !fileKey) || bucketList) {
    return (
      <Navigate
        to={`/s/${encodeURIComponent(storageName)}/`}
        replace
      />
    )
  }

  const isAuthError =
    (sourceQuery.error instanceof ApiError && sourceQuery.error.status === 401) ||
    (storagesQuery.isError &&
      storagesQuery.error instanceof ApiError &&
      storagesQuery.error.status === 401)
  if (isAuthError) {
    return (
      <TokenPrompt
        onSubmit={() => {
          queryClient.invalidateQueries()
        }}
      />
    )
  }

  if (dataset && version === null && info?.version && !sourceQuery.isFetching) {
    const pinned = new URLSearchParams(search)
    pinned.set('version', String(info.version))
    return <Navigate replace to={{ search: pinned.toString() }} />
  }
  const listing = sourceQuery.data?.folder
  if (listing && !search.toString()) {
    const preset = withImageSetup(new URLSearchParams({ layout: 'list' }), {
      storage: storageName, root: '', fields: listing.images.slice(0, MAX_IMAGE_FIELDS),
    })
    return <Navigate replace to={{ search: preset.toString() }} />
  }

  const backToBrowser = () => navigate(folderLink(storageName, fileKey))

  const fileName = folderRoot ? storageName : fileKey.replace(/\/$/, '').split('/').pop() ?? fileKey
  const rosterFailed = folderRoot && !storage && storagesQuery.isError
  const request = rosterFailed ? storagesQuery : sourceQuery
  const sourceError = request.error ? extractErrorDetail(request.error) : null

  return (
    <div className="flex h-dvh w-full flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-border bg-background px-3 py-2 sm:px-5">
        <Button
          variant="outline"
          size="sm"
          onClick={backToBrowser}
          aria-label={tr("Back to file browser")}
        >
          <ArrowLeft className="size-4" />
          {tr("Files")}
        </Button>
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="truncate font-mono text-sm" title={fileKey}>
            {fileName}
          </h1>
          <span className="truncate text-[11px] text-muted-foreground" title={fileKey}>
            {storageName} · {folder ? fileKey || '/' : fileKey.slice(0, -fileName.length) || '/'}
          </span>
        </div>
        <Button variant="outline" size="sm" aria-label={tr("Copy card link")} disabled={!canCopy}
          title={canCopy ? tr("Copy card link") : tr("Waiting for card view settings")}
          onClick={async () => {
            if (await copyText(window.location.href)) {
              toast.success(tr("Card link copied"))
            } else {
              toast.error(tr("Copy the link from the address bar."))
            }
          }}>
          <Link2 /><span className="hidden sm:inline">{tr("Copy link")}</span>
        </Button>
        <LanguagePicker />
      </header>

      <main
        id="main-content"
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 py-2 sm:px-5"
      >
        {lance && <div className="flex flex-wrap items-center gap-x-3 pb-1 text-xs text-muted-foreground">
          {dataset && info?.version ? <LanceHistory storage={storageName} path={path} version={info.version} /> :
          <span className="max-w-full truncate font-medium text-foreground">
            {dataset ? 'Lance' + (version ? ' · v' + version : '') : 'Lance · ' + tr("Physical rows · May include deleted records")}
          </span>}
          {version !== null && <button className="cursor-pointer underline underline-offset-2" onClick={() => {
            setSearch(switchVersion(search))
          }}>{tr("Open latest version")}</button>}
          {(dataset || filter !== null) && <LanceFilter key={filter} raw={filter} columns={info?.filterColumns ?? []}
            total={info?.unfiltered} count={similar === null ? info?.matches?.length : undefined} />}
          {similar !== null && <SimilarRecords vectors={info?.vectors ?? []} />}
          {candidates.length > 0 && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="xs">{tr("Embedded images")} · {auto && detection.isPending ? '…' : embedded.length}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-64 max-w-[85vw] overflow-y-auto">
              {candidates.map(field => <DropdownMenuCheckboxItem key={field.id}
                checked={embedded.some(f => f.id === field.id)} onSelect={event => event.preventDefault()}
                onCheckedChange={checked => {
                  const names = new Set(embedded.map(f => f.name))
                  if (checked) names.add(field.name)
                  else names.delete(field.name)
                  const next = new URLSearchParams(search)
                  next.set('embedded', JSON.stringify([...names]))
                  setSearch(next, { replace: true })
                }}><span className="truncate">{field.name}</span></DropdownMenuCheckboxItem>)}
            </DropdownMenuContent>
          </DropdownMenu>}
          {auto && detection.isError && <button className="underline" onClick={() => void detection.refetch()}>{tr("Retry image detection")}</button>}
          {!!info?.omitted.length && <details className="min-w-0">
            <summary className="cursor-pointer">{tr("Not available in cards or Raw JSON ({0})", info.omitted.length)}</summary>
            <p className="max-h-20 overflow-auto break-all">{info.omitted.join(' / ')}</p>
          </details>}
        </div>}
        {listing && <p className="pb-2 text-xs text-muted-foreground">
          {tr("Matched by file stem · Current folder and immediate subfolders.")}
          {listing.partial && <strong className="ml-1 text-amber-700 dark:text-amber-400">{tr("Partial scan (up to 8 subfolders, 2 pages per folder). Unmatched files may be outside this range.")}</strong>}
        </p>}
        {sourceError ? (
          <Alert variant="destructive" className="max-w-xl">
            <AlertCircle className="size-4" />
            <AlertTitle>{rosterFailed ? tr("Could not load storage list") : similar !== null ? tr("Similarity search failed") : filter !== null ? tr("Filter failed") : folder ? tr("Failed to read folder") : tr("Failed to read data file")}</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              {similar !== null && <span>{tr("Check the reference row, vector field and snapshot. Cosine requires a nonzero vector.")}</span>}
              {filter !== null && <span>{tr("Could not apply the filter. Check the conditions or narrow the search.")}</span>}
              <span>{filter !== null && sourceError.message.includes('More than 100000 matches')
                ? tr("More than 100,000 matches. Narrow the filter.") : sourceError.message}</span>
              {sourceError.hint && (
                <span className="text-muted-foreground">
                  {sourceError.hint}
                </span>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => void request.refetch()}
                disabled={request.isFetching}
                className="self-start"
              >
                {request.isFetching ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <RotateCw className="size-4" />
                )}
                {tr("Retry")}
              </Button>
            </AlertDescription>
          </Alert>
        ) : !sourceQuery.data ? (
          // Match the post-load RowsView shape: header strip with metadata
          // + Rules button, then a stack of card-shaped rows. Keeps the
          // transition into the real view visually continuous.
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <Skeleton className="h-5 w-64" />
              <Skeleton className="h-9 w-24" />
            </div>
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-32 w-full rounded-md" />
            ))}
          </div>
        ) : info && !sourceQuery.data.columns.length && !candidates.length ? (
          <p>{tr("No previewable fields")}</p>
        ) : (
          <RowsView key={info?.snapshot} embedded={embedded}
            fileKey={fileKey}
            source={sourceQuery.data}
            storage={storageName || undefined}
          />
        )}
      </main>
    </div>
  )
}
