// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { listFiles } from '@/api/storage'
import { DirectorySearch } from './DirectorySearch'

vi.mock('@/api/storage', () => ({ listFiles: vi.fn() }))

it('restores conditions on history changes and keeps an active scan on URL replacement', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const route = (name: string, min: string) =>
    '/?' + new URLSearchParams({ find: JSON.stringify({ name, min, max: '5' }) })
  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: <DirectorySearch storage="local" prefix="" s3={false} initialName="" />,
      },
    ],
    { initialEntries: [route('invalid', '6'), route('valid', '1')] },
  )
  const name = () => document.querySelector<HTMLInputElement>('input[type=search]')!.value
  try {
    await act(async () => root.render(<RouterProvider router={router} />))
    expect(name()).toBe('valid')
    await act(async () => router.navigate(-1))
    expect(name()).toBe('invalid')
    expect(document.querySelector('[role=alert]')?.textContent).toBe(
      'Minimum size exceeds maximum.',
    )
    await act(async () => router.navigate(1))
    expect(name()).toBe('valid')
    expect(listFiles).not.toHaveBeenCalled()
    vi.mocked(listFiles).mockImplementationOnce(() => new Promise(() => {}))
    await act(async () => document.querySelector('form')!.requestSubmit())
    const signal = vi.mocked(listFiles).mock.calls[0][4]!
    expect(document.querySelector('button[aria-busy=true]:disabled .animate-spin')).toBeTruthy()
    expect(signal.aborted).toBe(false)
    await act(async () => router.navigate(-1))
    expect(signal.aborted).toBe(true)
    expect(name()).toBe('invalid')
  } finally {
    act(() => root.unmount())
    router.dispose()
    container.remove()
    vi.unstubAllGlobals()
  }
})
