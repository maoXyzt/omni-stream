import { useTr } from '@/i18n'
import { useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Loader2, RotateCw } from 'lucide-react'
import { Navigate } from 'react-router-dom'

import { ApiError } from '@/api/client'
import { useStorages } from '@/hooks/use-storage'
import { TokenPrompt } from '@/components/TokenPrompt'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * `/` has no storage context yet — fetch the list and route the user to the
 * default storage at the root prefix. Keeping the redirect inside React (rather
 * than as a server-side rewrite) means the URL the user lands on already
 * encodes the active storage and is therefore directly shareable.
 */
export function StorageRedirect() {
  const tr = useTr()
  const queryClient = useQueryClient()
  const query = useStorages()
  const { data, error, isPending, isFetching, refetch } = query

  if (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403)
  ) {
    return (
      <TokenPrompt
        onSubmit={() => queryClient.invalidateQueries()}
      />
    )
  }

  if (isPending) {
    return (
      <main
        id="main-content"
        tabIndex={-1}
        aria-busy="true"
        className="mx-auto flex max-w-5xl flex-col gap-2 p-6"
      >
        <h1 className="sr-only">OmniStream</h1>
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-10 w-full" />
      </main>
    )
  }

  if (error || !data) {
    const message = error instanceof Error ? error.message : tr("unknown error")
    return (
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto max-w-5xl p-6"
      >
        <h1 className="sr-only">OmniStream</h1>
        <Alert variant="destructive">
          <AlertCircle className="size-4" />
          <AlertTitle>{tr("Failed to load storages")}</AlertTitle>
          <AlertDescription className="flex flex-col gap-3">
            <span>{message}</span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void refetch()}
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
      </main>
    )
  }

  return <Navigate to={`/s/${encodeURIComponent(data.default)}/`} replace />
}
