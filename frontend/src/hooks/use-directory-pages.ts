import { translate } from '@/i18n'
import { useCallback, useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { listFiles } from '@/api/storage'
import { clampPage, initialPages, landWalk, pagesForDirectory, recordPage, settledPage } from '@/lib/directory-pages'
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
  const [saved, setPages] = useState(() => initialPages(directoryKey))
  // Reset before querying, including on history navigation and shared links.
  const pages = pagesForDirectory(saved, directoryKey)
  if (pages !== saved) setPages(pages)

  const target = clampPage(page, pages.total)
  const walking = page !== target || page > pages.tokens.length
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
    if (!storage) return
    // The cursor state can update before React Router replaces an out-of-range
    // URL. Clamp once here instead of issuing another request past EOF.
    if (page !== target) {
      gotoPage(target)
      toast.info(translate("Page {0} doesn't exist — showing last page ({1}).", page.toLocaleString(), target.toLocaleString()))
      return
    }
    if (!walking) return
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
          toast.error(translate("Couldn't load page {0} — the directory listing timed out. Try a smaller jump or open a narrower folder.", page.toLocaleString()))
        } else {
          const message = err instanceof Error ? err.message : translate("unknown error")
          toast.error(translate("Failed to load page {0}: {1}", page.toLocaleString(), message))
        }
        gotoPage(known)
      }
    }
    void walk()
    return () => controller.abort()
  }, [storage, prefix, page, target, pages, walking, client, gotoPage])

  const refresh = useCallback(() => {
    if (walking) return
    setPages((prev) => ({ ...prev, tokens: prev.tokens.slice(0, page), total: null }))
    void client.invalidateQueries({ queryKey: ['list', storage, prefix] })
  }, [client, storage, prefix, page, walking])

  const totalPages = result?.total_pages ?? (result && !result.next_token ? page : pages.total)
  const hasNext = result ? Boolean(result.next_token) : listQuery.isError && page < pages.tokens.length
  return { directoryKey, listQuery, walking, totalPages, hasNext, refresh }
}
