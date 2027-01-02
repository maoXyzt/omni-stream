// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { gridPng } from './experiment-grid'

it('labels the sheet and only exports unambiguous, loaded previews', async () => {
  const table = document.createElement('table')
  table.innerHTML = '<tr><th title="A"></th><td><div data-grid-tile></div><div data-grid-tile></div></td></tr>'
  const ctx = { fillRect: vi.fn(), fillText: vi.fn(), drawImage: vi.fn(), textBaseline: '' }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob()))
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:grid', revokeObjectURL: vi.fn() })
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.isConnected).toBe(true)
  })
  vi.useFakeTimers()
  try {
    expect(() => gridPng(table)).toThrow('Multiple records')
    table.querySelector('div')!.remove()
    expect(() => gridPng(table)).toThrow('load all images')
    const img = document.createElement('img')
    Object.defineProperties(img, { naturalWidth: { value: 50 }, naturalHeight: { value: 100 } })
    table.querySelector('div')!.append(img)
    await gridPng(table)
    expect(ctx.textBaseline).toBe('middle')
    expect(ctx.drawImage).toHaveBeenCalledOnce()
    expect(click).toHaveBeenCalledOnce()
    expect(document.querySelector('a[download]')).toBeNull()
    vi.runAllTimers()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:grid')
  } finally {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
