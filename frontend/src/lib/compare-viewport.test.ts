import { expect, it } from 'vitest'
import { fit, pan, zoomAt } from './compare-viewport'

it('keeps the cursor anchor fixed and reverses a zoom', () => {
  const view = zoomAt(fit, 2, 0.25, -0.125)
  expect(view).toEqual({ zoom: 2, x: -0.25, y: 0.125 })
  expect(zoomAt(view, 0.5, 0.25, -0.125)).toEqual(fit)
})

it('bounds shared pan and zoom and recenters both panels on fit', () => {
  expect(pan(fit, 1, 1)).toEqual(fit)
  const offset = pan(zoomAt(fit, 3), 2, -3)
  expect(offset).toEqual({ zoom: 3, x: 1, y: -1 })
  expect(zoomAt(offset, 0.1)).toEqual(fit)
  expect(zoomAt(fit, 20).zoom).toBe(16)
})

it('bounds actual-size pan independently and recenters when the next image fits', () => {
  const actual = { ...fit, actual: true }
  const moved = pan(actual, 3, 2, { w: 4, h: 0.5 })
  expect(moved).toEqual({ ...actual, x: 1.5, y: 0 })
  expect(pan(moved, 0, 0, { w: 0.8, h: 1 })).toEqual(actual)
  expect(zoomAt(actual, 0.5)).toEqual({ ...actual, zoom: 0.5 })
})
