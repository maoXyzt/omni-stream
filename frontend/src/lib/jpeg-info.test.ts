import { expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { cameraInfo, loadCameraInfo } from './jpeg-info'

it('reads only bounded EXIF camera tags and tolerates truncated JPEG segments', () => {
  const bytes = Uint8Array.from([
    255, 216, 255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0, 1, 0, 15, 1, 2,
    0, 4, 0, 0, 0, 65, 66, 67, 0, 0, 0, 0, 0,
  ])
  expect(cameraInfo(bytes)).toBe('ABC')
  for (let i = 0; i < bytes.length; i++) expect(cameraInfo(bytes.slice(0, i))).toBe('')
  bytes[26] = 30
  expect(cameraInfo(bytes)).toBe('')
})
it('cancels a response that ignores Range after a bounded prefix', async () => {
  const cancel = vi.fn()
  const data = new ReadableStream({
    start(c) {
      c.enqueue(new Uint8Array(200000))
    },
    cancel,
  })
  const get = vi.spyOn(apiClient, 'get').mockResolvedValue({ data })
  try {
    expect(await loadCameraInfo('/api/proxy/file.jpg', new AbortController().signal)).toBe('')
    expect(cancel).toHaveBeenCalledOnce()
    expect(get).toHaveBeenCalledWith(
      '/api/proxy/file.jpg',
      expect.objectContaining({ headers: { Range: 'bytes=0-131071' } }),
    )
  } finally {
    get.mockRestore()
  }
})
