import { afterEach, describe, expect, it, vi } from 'vitest'

import { saveLocalValue } from './use-local-storage'

const grid = { key: 'omni-stream:grid-size', version: 1, keepOnWriteError: true }

afterEach(() => vi.unstubAllGlobals())

describe('local preference writes', () => {
  it.each(['QuotaExceededError', 'SecurityError'])(
    'applies thumbnail sizes during %s and persists the next successful choice',
    (name) => {
      const setItem = vi.fn().mockImplementationOnce(() => {
        throw new DOMException('Blocked', name)
      })
      vi.stubGlobal('localStorage', { setItem })
      const apply = vi.fn()

      expect(saveLocalValue(grid, 'Large', apply)).toBeTruthy()
      expect(apply).toHaveBeenCalledWith('Large')
      expect(saveLocalValue(grid, 'Small', apply)).toBeNull()
      expect(apply).toHaveBeenLastCalledWith('Small')
      expect(setItem).toHaveBeenLastCalledWith(
        grid.key,
        JSON.stringify({ version: grid.version, value: 'Small' }),
      )
    },
  )

  it('keeps the prior value by default when a write fails', () => {
    vi.stubGlobal('localStorage', { setItem: () => { throw new Error('Blocked') } })
    const apply = vi.fn()
    expect(saveLocalValue({ key: 'other', version: 1 }, true, apply)).toBe('Blocked')
    expect(apply).not.toHaveBeenCalled()
  })
})
