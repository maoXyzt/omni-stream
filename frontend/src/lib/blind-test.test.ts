import { expect, it } from 'vitest'
import { readVotes, resultsCsv, trials, voteKey } from './blind-test'

const pair = [{ field: 'a', index: 1 }, { field: 'b', index: 2 }]
const base = () => ({ ok: true as const, prefix: 'images/', target: { type: 'local' as const, name: 's', valid: true, writeable: false } })
const data = [{ a: 'x.png', b: [null, 'y.png'] }, { a: 'https://outside.invalid/a', b: ['z'] }]

it('shares a deterministic assignment, respecting missing array slots and external images', () => {
  const rounds = trials(data, 21, pair, base, 42)
  expect(rounds).toEqual(trials(data, 21, pair, base, 42))
  expect(rounds[0].urls[1]).toContain('images/y.png')
  expect(rounds[1].urls).toEqual([null, null])
  expect(voteKey('file', pair, 42, rounds)).not.toBe(voteKey('file', pair, 42, rounds.slice(1)))
  expect(resultsCsv(rounds, [1, 'skip'], ['=danger', 'model'], 42)).toContain('"\'=danger"')
  expect(resultsCsv(rounds, [1, 'skip'], ['a', 'b'], 42).split('\r\n')[1]).toMatch(/^21,42,.*,"b"$/)
})

it('rejects corrupted and oversized progress', () => {
  expect(readVotes('[1,0,"tie","skip"]', 4)).toEqual([1, 0, 'tie', 'skip'])
  expect(readVotes('[1,0]', 1)).toEqual([])
  expect(readVotes('["other"]', 1)).toEqual([])
  expect(readVotes('{', 1)).toEqual([])
})
