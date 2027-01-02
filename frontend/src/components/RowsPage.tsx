import { LanguagePicker } from './LanguagePicker'
import { useTr } from '@/i18n'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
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
import { loadRowsSource } from '@/lib/rows-source'

export function RowsPage({ folder = false }: { folder?: boolean }) {
  const tr = useTr()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const params = useParams()
  // ViewPresets writes the resolved folder view (or explicit list layout)
  // to the URL. Until then a bare link could resolve differently elsewhere.
  const [search] = useSearchParams()
  const canCopy = !!search.toString()
  const storageName = params.storage ?? ''
  // React Router's catch-all `*` is unescaped. Strip leading slashes so the
  // first segment is the file's top-level directory, not an empty string.
  const path = (params['*'] ?? '').replace(/^\/+/, '')

  const fileKey = folder ? datasetPrefix(path) : path
  const storagesQuery = useStorages()
  const storage = storagesQuery.data?.storages.find(s => s.name === storageName)
  const folderRoot = folder && !fileKey
  const bucketList = folderRoot && isMultiBucketS3(storage)
  const src = proxyUrl(fileKey, storageName || undefined)

  const sourceQuery = useQuery({
    queryKey: [folder ? 'folder-source' : 'rows-source', storageName, fileKey] as const,
    queryFn: folder ? ({ signal }) => folderSource(fileKey, storageName, signal) : () => loadRowsSource(src, fileKey),
    enabled: !!fileKey || (folderRoot && !!storage && !bucketList),
    staleTime: 60_000,
    refetchOnWindowFocus: folder ? false : undefined,
    retry: folder ? false : 1,
  })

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
        {listing && <p className="pb-2 text-xs text-muted-foreground">
          {tr("Matched by file stem · Current folder and immediate subfolders.")}
          {listing.partial && <strong className="ml-1 text-amber-700 dark:text-amber-400">{tr("Partial scan (up to 8 subfolders, 2 pages per folder). Unmatched files may be outside this range.")}</strong>}
        </p>}
        {sourceError ? (
          <Alert variant="destructive" className="max-w-xl">
            <AlertCircle className="size-4" />
            <AlertTitle>{rosterFailed ? tr("Could not load storage list") : folder ? tr("Failed to read folder") : tr("Failed to read data file")}</AlertTitle>
            <AlertDescription className="flex flex-col gap-3">
              <span>{sourceError.message}</span>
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
        ) : (
          <RowsView
            fileKey={fileKey}
            source={sourceQuery.data}
            storage={storageName || undefined}
          />
        )}
      </main>
    </div>
  )
}
