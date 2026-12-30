import { describe, expect, it } from 'vitest'
import { clampPage, initialPages, landWalk, pagesForDirectory, recordPage, settledPage } from './directory-pages'

const first = { entries: [], next_token: 'second' }
const last = { entries: [], next_token: null }
const start = initialPages('bucket/reports')
const pageTwo = recordPage(start, 1, first)

describe('directory cursor history', () => {
  it('resets cursors and totals immediately on a storage or prefix change', () => {
    const end = recordPage(pageTwo, 2, last)
    expect(pagesForDirectory(end, start.directory)).toBe(end)
    for (const key of ['bucket/photos', 'other/reports']) {
      expect(pagesForDirectory(end, key)).toEqual(initialPages(key))
    }
  })

  it('drops cached cursors beyond a smaller total even if the first boundary is unchanged', () => {
    const previous = recordPage(pageTwo, 2, { ...first, next_token: 'third' })
    const updated = recordPage(previous, 1, { ...first, total_pages: 2 })
    expect(updated.tokens).toEqual([undefined, 'second'])
    expect(clampPage(3, updated.total)).toBe(2)
    expect(clampPage(1, updated.total)).toBe(1)
  })

  it('recovers when the current page disappears, including an empty directory', () => {
    const previous = recordPage(pageTwo, 2, { ...first, next_token: 'third' })
    for (const total of [2, 1, 0]) {
      const updated = recordPage(previous, 3, { ...last, total_pages: total })
      expect(clampPage(3, updated.total)).toBe(Math.max(1, total))
      expect(updated.tokens).toHaveLength(Math.max(1, total))
    }
    expect(clampPage(3, null)).toBe(3)
  })

  it('never attributes the previous page to a slow next request or a pending walk', () => {
    expect(settledPage(first, true, false)).toBeUndefined()
    expect(settledPage(first, false, true)).toBeUndefined()
    expect(settledPage(undefined, false, false)).toBeUndefined()
    expect(settledPage(last, false, false)).toBe(last)
    expect(pageTwo.tokens).toEqual([undefined, 'second'])
    expect(pageTwo.total).toBeNull()
  })

  it('remembers the S3 end on return without inventing a third cursor', () => {
    const end = recordPage(pageTwo, 2, last)
    const back = recordPage(end, 1, first)
    expect(back.total).toBe(2)
    expect(back.tokens).toEqual([undefined, 'second'])
    expect(back).toBe(end)
  })

  it('discards downstream tokens and totals if a refreshed boundary changes', () => {
    const middle = recordPage(pageTwo, 2, { ...first, next_token: 'third' })
    const end = recordPage(middle, 3, last)
    const updated = recordPage(end, 1, { ...first, next_token: 'different' })
    expect(updated.tokens).toEqual([undefined, 'different'])
    expect(updated.total).toBeNull()
    expect(recordPage(end, 1, last).tokens).toEqual([undefined])
    expect(recordPage(end, 1, last).total).toBe(1)
    expect(end.tokens).toHaveLength(3)
  })

  it('seeds both the target query and the pager with the local total after a jump', () => {
    const walk = landWalk(start, { ...first, walked_tokens: ['second'], next_token: 'third', total_pages: 5 })
    expect(walk.token).toBe('second')
    expect(walk.data.total_pages).toBe(5)
    expect(walk.pages.total).toBe(5)
    expect(walk.pages.tokens).toEqual([undefined, 'second', 'third'])
    expect(walk.data).not.toHaveProperty('walked_tokens')
  })

  it('distinguishes a capped walk from actual end of directory', () => {
    const tokens = Array.from({ length: 100 }, (_, i) => String(i + 2))
    const partial = landWalk(start, { ...first, walked_tokens: tokens, next_token: '102' })
    expect(partial.pages.total).toBeNull()
    expect(partial.pages.tokens.at(-1)).toBe('102')
    const end = landWalk(partial.pages, last)
    expect(end.token).toBe('102')
    expect(end.pages.total).toBe(102)
  })
})
