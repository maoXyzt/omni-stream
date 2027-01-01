import { afterEach, expect, it, vi } from 'vitest'
import { copyText } from './clipboard'

afterEach(() => vi.unstubAllGlobals())

it('offers manual copying when the clipboard is unavailable', async () => {
  vi.stubGlobal('navigator', {})
  expect(await copyText('row')).toBe(false)
})

it('handles clipboard permission denial', async () => {
  const writeText = vi.fn().mockRejectedValue(new Error('Not allowed'))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  expect(await copyText('row')).toBe(false)
})

it('copies the exact text when the clipboard is available', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  expect(await copyText('{"id":1}')).toBe(true)
  expect(writeText).toHaveBeenCalledWith('{"id":1}')
})

it('starts a deferred clipboard write synchronously before row data arrives', async () => {
  const write = vi.fn(async () => {})
  vi.stubGlobal('navigator', { clipboard: { write } })
  vi.stubGlobal('ClipboardItem', class {})
  let finish!: (value: string) => void
  const result = copyText(() => new Promise(resolve => { finish = resolve }))
  expect(write).toHaveBeenCalledOnce()
  finish('full row')
  expect(await result).toBe(true)
})
