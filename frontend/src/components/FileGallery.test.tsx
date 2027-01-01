// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import FileGallery from './FileGallery'
import { loadCameraInfo } from '@/lib/jpeg-info'
import { proxyUrl } from '@/api/storage'

vi.mock('./preview/ImagePreview', () => ({ ImagePreview: () => null }))
vi.mock('@/lib/jpeg-info', () => ({ loadCameraInfo: vi.fn(async () => 'Camera') }))

const entry = {
  key: 'frame.jpg',
  size: 200,
  last_modified: '123',
  is_dir: false,
  is_symlink: false,
}
const props = {
  storage: 'local',
  prefix: '',
  page: 1,
  hasNext: true,
  loading: false,
  failed: false,
  retry: vi.fn(),
  thumbnails: false,
}
it.each([null, '123'])(
  'hides the empty strip and caches JPEG metadata by source version %s',
  async (version) => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const client = new QueryClient()
    const router = createMemoryRouter(
      [
        { path: '/', element: <FileGallery {...props} entries={[]} /> },
        {
          path: '/images',
          element: <FileGallery {...props} entries={[{ ...entry, last_modified: version }]} />,
        },
      ],
      { initialEntries: ['/?gallery='] },
    )
    try {
      await act(async () =>
        root.render(
          <QueryClientProvider client={client}>
            <RouterProvider router={router} />
          </QueryClientProvider>,
        ),
      )
      expect(document.querySelector('[aria-label=Filmstrip]')).toBeNull()
      expect(document.querySelector('[role=status]')?.textContent).toContain('No other images')
      await act(async () => router.navigate('/images?gallery=frame.jpg'))
      expect(document.querySelector('[aria-label=Filmstrip]')).toBeTruthy()
      const toggle = document.querySelector<HTMLButtonElement>('[aria-label="JPEG camera info"]')!
      await act(async () => toggle.click())
      const url = proxyUrl(entry.key, 'local', version)
      const key = ['jpeg-camera', url]
      expect(client.getQueryData(key)).toBe('Camera')
      await act(async () => toggle.click())
      client.setQueryData(key, 'Camera', { updatedAt: Date.now() - 120000 })
      vi.mocked(loadCameraInfo).mockClear()
      await act(async () => toggle.click())
      expect(loadCameraInfo).toHaveBeenCalledTimes(version ? 0 : 1)
    } finally {
      act(() => root.unmount())
      router.dispose()
      client.clear()
      container.remove()
      vi.unstubAllGlobals()
    }
  },
)
