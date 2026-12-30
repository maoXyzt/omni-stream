import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { listFiles } from '@/api/storage'
import { initialPages, landWalk, recordPage, settledPage } from '@/lib/directory-pages'
import { useListFiles, usePrefetchListFiles } from './use-storage'

export function useDirectoryPages(
  storage: string,
  prefix: string,
  page: number,
  gotoPage: (page: number) => void,
) {
  const directoryKey = `${storage}\0${prefix}`
  const client = useQueryClient()
  const prefetch = usePrefetchListFiles()
  const [pages, setPages] = useState(() => initialPages(directoryKey))
  // Reset before querying, including on history navigation and shared links.
  if (pages.directory !== directoryKey) setPages(initialPages(directoryKey))

  const walking = page > pages.tokens.length
  const token = pages.tokens[page - 1]
  const listQuery = useListFiles(prefix, token, walking ? undefined : storage || undefined)
  const result = settledPage(listQuery.data, listQuery.isPlaceholderData, walking)
  const fetching = listQuery.isFetching

  useEffect(() => {
    if (!storage || !result || fetching) return
    setPages((prev) => recordPage(prev, page, result))
    if (result.next_token) prefetch(prefix, result.next_token, storage)
  }, [storage, prefix, page, result, fetching, prefetch])

  useEffect(() => {
    if (!storage || !walking) return
    // The cursor state can update before React Router replaces an out-of-range
    // URL. Clamp once here instead of issuing another request past EOF.
    if (pages.total !== null && page > pages.total) {
      const last = Math.max(1, pages.total)
      gotoPage(last)
      toast.info(`Page ${page.toLocaleString()} doesn't exist — showing last page (${last.toLocaleString()}).`)
      return
    }
    const controller = new AbortController()
    const known = pages.tokens.length
    // The server caps each walk. Continue from the last returned cursor
    // when the target is still beyond reach and the listing has more data.
    async function walk() {
      try {
        const response = await listFiles(prefix, pages.tokens[known - 1], storage, page - known, controller.signal)
        if (controller.signal.aborted) return
        const landed = landWalk(pages, response)
        client.setQueryData(['list', storage, prefix, landed.token ?? null], landed.data)
        setPages(landed.pages)
      } catch (err) {
        if (controller.signal.aborted) return
        if (err instanceof ApiError && err.status === 408) {
          toast.error(`Couldn't load page ${page.toLocaleString()} — the directory listing timed out. Try a smaller jump or open a narrower folder.`)
        } else {
          const message = err instanceof Error ? err.message : 'unknown error'
          toast.error(`Failed to load page ${page.toLocaleString()}: ${message}`)
        }
        gotoPage(known)
      }
    }
    void walk()
    return () => controller.abort()
  }, [storage, prefix, page, pages, walking, client, gotoPage])

  const refresh = useCallback(() => {
    if (walking) return
    setPages((prev) => ({ ...prev, tokens: prev.tokens.slice(0, page), total: null }))
    void client.invalidateQueries({ queryKey: ['list', storage, prefix] })
  }, [client, storage, prefix, page, walking])

  const totalPages = result?.total_pages ?? (result && !result.next_token ? page : pages.total)
  const hasNext = result ? Boolean(result.next_token) : listQuery.isError && page < pages.tokens.length
  return { directoryKey, listQuery, walking, totalPages, hasNext, refresh }
}
