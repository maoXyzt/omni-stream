// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { aspectRatio, folderLink, imagePoint, copyPixels } from './image-inspection'

it('maps a translated, zoomed, letterboxed image to original pixel coordinates', () => {
  const rect = new DOMRect(-100, 50, 400, 400)
  expect(imagePoint(rect, 100, 50, 0, 200)).toEqual({ col: 25, row: 12 })
  expect(imagePoint(rect, 100, 50, 0, 149)).toBeUndefined()
  expect(imagePoint(rect, 100, 50, 300, 200)).toBeUndefined()
  expect(imagePoint(rect, 100, 50, 100, 250)).toEqual({ col: 50, row: 25 })
})

it('inverts clockwise rotation when inspecting single images', () => {
  const rect = new DOMRect(0, 0, 50, 100)
  expect(imagePoint(rect, 100, 50, 10.5, 5.5, 90)).toEqual({ col: 5, row: 39 })
  expect(imagePoint(rect, 100, 50, 10.5, 5.5, 270)).toEqual({ col: 94, row: 10 })
})

it('keeps storage and folder names separate from query and fragment delimiters', () => {
  expect(folderLink('a b', 'dir #1/中文?/a.png')).toBe('/s/a%20b/dir%20%231/%E4%B8%AD%E6%96%87%3F/')
  expect(folderLink('photos', 'a.jpg')).toBe('/s/photos/')
  expect(aspectRatio(1920, 1080)).toBe('16:9')
})

it('declines unavailable image pixels', async () => {
  expect(await copyPixels(new Image())).toBe(false)
})
