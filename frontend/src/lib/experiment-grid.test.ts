import { expect, it } from 'vitest'
import { gridOptions, matrix, scalarAxes } from './experiment-grid'

const fields = ['image', 'result']
const names = ['model', 'steps', 'prompt']
const rows = [
  { model: 'A', steps: 20, prompt: 'x', image: 'a', result: ['r'] },
  { model: 'A', steps: 20, prompt: 'x', image: 'b' },
  { model: 'B', steps: '20', prompt: 'x', image: 'c' },
  { model: 'B', steps: 40, prompt: 'y', image: 'd' },
]

it('defaults to image fields by row and keeps the original record numbers', () => {
  const { table, columns } = matrix(rows, 21, fields, gridOptions('broken', names, fields))
  expect(columns).toEqual(fields)
  expect(table.get('#21')?.get('result')?.[0].path).toBe('r')
  expect(table.get('#22')?.has('result')).toBe(false)
})

it('keeps repeated cells, typed axis labels and isolated groups', () => {
  const options = gridOptions('["model","steps","image","prompt",0]', names, fields)
  const grid = matrix(rows, 1, fields, options)
  expect(grid.columns).toEqual(['20', '"20"'])
  expect(grid.table.get('"A"')?.get('20')?.map(i => i.path)).toEqual(['a', 'b'])
  expect(grid.labels).toEqual(['"x"', '"y"'])
  expect(matrix(rows, 1, fields, { ...options, page: 9 }).columns).toEqual(['40'])
})

it('omits composite axes from controls and restores safe defaults for old links', () => {
  const axes = scalarAxes([{ model: ['A'], step: 1 }, { model: ['B'], step: null, info: {} }], ['model', 'step', 'info'])
  expect(axes).toEqual(['step'])
  expect(gridOptions('["model","step","image","info",0]', axes, fields)).toMatchObject({ row: '', column: 'step', group: '' })
})

it('separates non-finite measurements from nulls and text', () => {
  const data = [NaN, null, Infinity, -Infinity, 'NaN'].map(steps => ({ steps, image: 'a' }))
  const options = gridOptions('["","","image","steps",0]', names, fields)
  expect(matrix(data, 1, fields, options).labels).toEqual(['NaN', 'null', 'Infinity', '-Infinity', '"NaN"'])
})
