import type { QueryObserverResult } from '@tanstack/react-query'

// A paused query can report success while still showing the previous page.
// Its hasMore flag cannot establish the end of the requested page.
export function canUseRowsPage(
  query: Pick<QueryObserverResult, 'fetchStatus' | 'isPlaceholderData' | 'isError'>,
): boolean {
  return query.fetchStatus === 'idle' && !query.isPlaceholderData && !query.isError
}

export function shouldKeepPreviousRowsPage(
  previousQueryKey: readonly unknown[] | undefined,
  storage: string | undefined,
  fileKey: string,
): boolean {
  return (
    previousQueryKey?.[1] === (storage ?? null) &&
    previousQueryKey[2] === fileKey
  )
}
