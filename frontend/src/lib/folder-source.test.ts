import { datasetRoute, datasetPrefix } from './route-path'
import { beforeEach, expect, it, vi } from 'vitest'
import { listFiles } from '@/api/storage'
import { folderSource } from './folder-source'

vi.mock('@/api/storage', () => ({ listFiles: vi.fn() }))
const list = vi.mocked(listFiles)
const signal = new AbortController().signal
function page(paths: string[], next_token: string | null = null) {
  return { next_token, entries: paths.map(key => ({
    key, is_dir: key.endsWith('/'), size: 0, last_modified: null, is_symlink: key === 'run/link/',
  })) }
}
beforeEach(() => { list.mockReset() })

it('joins directory stems and sidecars, preserving duplicates and incomplete rows', async () => {
  list.mockResolvedValueOnce(page(['run/b/', 'run/link/', 'run/a/', 'run/1.jpg', 'run/1_mask.png', 'outside/1.png']))
    .mockResolvedValueOnce(page(['run/a/1.png', 'run/a/1.jpg', 'run/a/sub/']))
    .mockResolvedValueOnce(page(['run/b/1.txt', 'run/b/2.png']))
  const source = await folderSource('run/', 'store', signal)
  expect(list).toHaveBeenCalledTimes(3)
  expect(source.folder?.partial).toBe(false)
  expect(await source.readRows(0, 1)).toEqual({ totalRows: 2, hasMore: true, rows: [{
    id: '1', image: './1.jpg', mask: './1_mask.png', 'folder:a': ['./a/1.jpg', './a/1.png'], 'file:folder:b.txt': './b/1.txt',
  }] })
  expect((await source.readRows(1, 2)).rows).toEqual([{ id: '2', 'folder:b': './b/2.png' }])
})

it('limits S3 pages and fan-out, retaining partial results and supporting cancellation', async () => {
  list.mockResolvedValueOnce(page(Array.from({ length: 10 }, (_, i) => 'run/' + i + '/'), 'next'))
    .mockResolvedValueOnce(page(['run/img.webp'], 'more')).mockResolvedValue(page([]))
  const result = await folderSource('run/', 's', signal)
  expect(list).toHaveBeenNthCalledWith(2, 'run/', 'next', 's', undefined, signal)
  expect(list).toHaveBeenCalledTimes(10)
  expect(result.folder?.partial).toBe(true)
  await expect(folderSource('run/', 's', AbortSignal.abort())).rejects.toThrow()
  await expect(folderSource('run/', 's', signal)).rejects.toThrow('No supported images')
})

it('canonicalizes and escapes folder links without changing the storage key', () => {
  expect(datasetPrefix('/r #?/a///')).toBe('r #?/a/')
  expect(datasetRoute('a b', '/r #?/a/')).toBe('/dataset/a%20b/r%20%23%3F/a/')
  expect(datasetRoute('s', 'x')).toBe(datasetRoute('s', 'x/'))
})

it('pairs storage-root images with direct subfolders and preserves root-relative paths', async () => {
  list.mockResolvedValueOnce(page(['1.jpg', '1_result.jpg', 'labels/']))
    .mockResolvedValueOnce(page(['labels/1.png']))
  const source = await folderSource('', 'data', signal)
  expect(list).toHaveBeenNthCalledWith(1, '', undefined, 'data', undefined, signal)
  expect((await source.readRows(0, 1)).rows).toEqual([{
    id: '1', image: './1.jpg', result: './1_result.jpg', 'folder:labels': './labels/1.png',
  }])
})
