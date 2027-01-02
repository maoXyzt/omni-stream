// @vitest-environment jsdom
import { setLanguage } from '@/i18n'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { apiClient } from '@/api/client'
import { ImageDiagnostic } from './ImageDiagnostic'

let root: Root
let container: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  [401, 'Access denied'], [403, 'Access denied'], [404, 'image root'], [415, 'Open the original'],
  [504, 'timed out'], [200, 'damaged image'], [500, 'Request failed'],
] as const)('uses the browser response status %i without another request', (status, hint) => {
  const head = vi.spyOn(apiClient, 'head')
  vi.stubGlobal('performance', { getEntriesByName: () => [{ initiatorType: 'img', responseStatus: status }] })
  act(() => root.render(<ImageDiagnostic src="/api/thumb/a.jpg" />))
  expect(container.textContent).toContain(hint)
  expect(head).not.toHaveBeenCalled()
})

it('only probes the failed media route after a click and cancels on navigation', async () => {
  const head = vi.spyOn(apiClient, 'head').mockImplementation(() => new Promise(() => {}))
  const src = '/api/proxy/a.jpg?storage=photos'
  act(() => root.render(<ImageDiagnostic src={src} />))
  expect(head).not.toHaveBeenCalled()
  act(() => container.querySelector('button')!.click())
  expect(head).toHaveBeenCalledWith(src, expect.objectContaining({ timeout: 8000 }))
  expect(container.querySelector('button')!.disabled).toBe(true)
  act(() => root.render(null))
  expect(head.mock.calls[0][1]?.signal?.aborted).toBe(true)
})

it('does not offer an authenticated request for an external URL or a known timeout', () => {
  act(() => root.render(<ImageDiagnostic src="https://other.example/api/proxy/a.jpg" />))
  expect(container.textContent).toContain('external')
  expect(container.querySelector('button')).toBeNull()
  act(() => root.render(<ImageDiagnostic key="timeout" src="/api/thumb/a.jpg" timedOut />))
  expect(container.textContent).toContain('timed out')
})

it('reports the checked status and clears it when the failed URL changes', async () => {
  vi.spyOn(apiClient, 'head').mockResolvedValue({ status: 404 })
  act(() => root.render(<ImageDiagnostic src="/api/proxy/a.jpg" />))
  await act(async () => container.querySelector('button')!.click())
  expect(container.textContent).toContain('File not found')
  act(() => root.render(<ImageDiagnostic src="https://other.example/b.jpg" />))
  expect(container.textContent).toContain('external')
  expect(container.querySelector('button')).toBeNull()
})

it('relabels an existing timeout without repeating diagnosis', () => {
  const head = vi.spyOn(apiClient, 'head')
  act(() => root.render(<ImageDiagnostic src="/api/thumb/a.jpg" timedOut />))
  expect(container.textContent).toContain('timed out')
  try {
    act(() => setLanguage('zh-CN'))
    expect(container.textContent).toContain('请求超时')
    expect(head).not.toHaveBeenCalled()
  } finally {
    act(() => setLanguage('auto'))
  }
})
