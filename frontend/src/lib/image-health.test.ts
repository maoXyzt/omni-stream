import { afterEach, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { available, imageChecks, pending, probeImages, skipped } from './image-health'

afterEach(() => { vi.restoreAllMocks() })
const base = () => ({ ok: true as const, prefix: 'masks/', target: {
  name: 'labels', type: 'local' as const, valid: true, writeable: false,
} })

it('checks resolved storage paths, skips external URLs and reports missing fields', async () => {
  const checks = imageChecks(5, { mask: [null, 'b.png', 'https://example.org/private'] }, ['mask', 'source'], base)
  const head = vi.spyOn(apiClient, 'head').mockResolvedValue({ status: 403 })
  await probeImages(checks, new AbortController().signal, vi.fn())
  expect(head).toHaveBeenCalledExactlyOnceWith('/api/proxy/masks/b.png?storage=labels', expect.anything())
  expect(checks.map(c => c.result)).toEqual(['Access denied', skipped, 'Missing image path'])
  expect(checks[0].index).toBe(2)
  expect(JSON.stringify(checks)).not.toContain('private')
})

it('stops scheduling after cancellation and bounds concurrency', async () => {
  const controller = new AbortController()
  const checks = imageChecks(1, { a: Array(8).fill('a.jpg') }, ['a'], base)
  const head = vi.spyOn(apiClient, 'head').mockResolvedValue({ status: 200 })
  await probeImages(checks, controller.signal, () => controller.abort())
  expect(head).toHaveBeenCalledTimes(3)
  expect(checks[0].result).toBe(available)
  expect(checks[3].result).toBe(pending)
})

it('retries only pending requests and distinguishes missing paths from timeouts', async () => {
  const checks = imageChecks(1, { a: ['1.jpg', '2.jpg', '3.jpg'] }, ['a'], base)
  const head = vi.spyOn(apiClient, 'head').mockResolvedValueOnce({ status: 200 })
    .mockResolvedValueOnce({ status: 404 }).mockRejectedValueOnce(Error('timeout')).mockResolvedValue({ status: 200 })
  await probeImages(checks, new AbortController().signal, vi.fn())
  expect(checks.map(c => c.result)).toEqual([available, 'Not found', 'Timed out'])
  checks[1].result = pending
  await probeImages(checks, new AbortController().signal, vi.fn())
  expect(head).toHaveBeenCalledTimes(4)
  expect(checks[1].result).toBe(available)
})
