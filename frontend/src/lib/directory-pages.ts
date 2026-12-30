import type { ListResult } from '@/types/storage'

export interface DirectoryPages {
  directory: string
  // Entry n fetches page n + 1. Page one never needs a cursor.
  tokens: (string | undefined)[]
  total: number | null
}

export function initialPages(directory: string): DirectoryPages {
  return { directory, tokens: [undefined], total: null }
}

export function pagesForDirectory(saved: DirectoryPages, directory: string) {
  return saved.directory === directory ? saved : initialPages(directory)
}

// LocalFS reports zero pages for an empty directory. Its root view is page one.
export function clampPage(page: number, total: number | null) {
  return total === null ? page : Math.min(page, Math.max(1, total))
}

// A retained result belongs to the previous request. It can keep the list
// visible but must never advance the cursor chain or establish an end page.
export function settledPage(data: ListResult | undefined, placeholder: boolean, walking: boolean) {
  return placeholder || walking ? undefined : data
}

export function recordPage(pages: DirectoryPages, page: number, result: ListResult): DirectoryPages {
  const next = result.next_token
  const changed = next ? pages.tokens[page] !== next : pages.tokens.length > page
  // A changed boundary invalidates every cursor downstream of it.
  let tokens = changed ? pages.tokens.slice(0, page) : pages.tokens
  if (changed && next) tokens.push(next)
  const total = result.total_pages ?? (next ? (changed ? null : pages.total) : page)
  // The directory can shrink without changing the current page boundary.
  const limit = clampPage(tokens.length, total)
  if (limit < tokens.length) tokens = tokens.slice(0, limit)
  return tokens === pages.tokens && total === pages.total ? pages : { ...pages, tokens, total }
}

export function landWalk(pages: DirectoryPages, result: ListResult) {
  const tokens = pages.tokens.concat(result.walked_tokens ?? [])
  const landed = tokens.length
  const token = tokens[landed - 1]
  const data = { entries: result.entries, next_token: result.next_token, total_pages: result.total_pages }
  return { token, data, pages: recordPage({ ...pages, tokens }, landed, data) }
}
