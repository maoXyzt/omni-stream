import { expect, it } from 'vitest'
import { headerSortDirection } from './sort-field'

it('only reverses sorting on a repeated header click', () => {
  expect(headerSortDirection('name', 'desc', 'size')).toBe('desc')
  expect(headerSortDirection('name', 'asc', 'size')).toBe('asc')
  expect(headerSortDirection('size', 'asc', 'size')).toBe('desc')
  expect(headerSortDirection('size', 'desc', 'size')).toBe('asc')
})
