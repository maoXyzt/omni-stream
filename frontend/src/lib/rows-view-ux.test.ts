import { describe, expect, it } from 'vitest'

import { canUseRowsPage, shouldKeepPreviousRowsPage } from '@/lib/rows-view-ux'

describe('shouldKeepPreviousRowsPage', () => {
  it('keeps pagination data only within the same storage and file', () => {
    expect(
      shouldKeepPreviousRowsPage(
        ['rows-data', 'primary', 'events.jsonl', 0],
        'primary',
        'events.jsonl',
      ),
    ).toBe(true)
    expect(
      shouldKeepPreviousRowsPage(
        ['rows-data', 'archive', 'events.jsonl', 0],
        'primary',
        'events.jsonl',
      ),
    ).toBe(false)
    expect(
      shouldKeepPreviousRowsPage(
        ['rows-data', 'primary', 'other.jsonl', 0],
        'primary',
        'events.jsonl',
      ),
    ).toBe(false)
  })
})

describe('canUseRowsPage', () => {
  it('waits for the requested page when crossing from the last page offline', () => {
    const paused = { fetchStatus: 'paused', isPlaceholderData: true, isError: false } as const
    expect(canUseRowsPage(paused)).toBe(false)
    expect(canUseRowsPage({ ...paused, isPlaceholderData: false })).toBe(false)
    expect(canUseRowsPage({ ...paused, fetchStatus: 'fetching' })).toBe(false)
    expect(canUseRowsPage({ ...paused, fetchStatus: 'idle' })).toBe(false)
    expect(canUseRowsPage({ ...paused, fetchStatus: 'idle', isPlaceholderData: false })).toBe(true)
  })

  it('does not treat a failed page as end of file', () => {
    expect(canUseRowsPage({ fetchStatus: 'idle', isPlaceholderData: false, isError: true })).toBe(false)
  })
})
