import type { ImagePosition } from './dataset-viewer'
import { csvField } from './file-export'
import { imageValue } from './dataset-viewer'
import { cellValueToPath } from './rows-paths'
import { resolveImage, type ImageBase } from './image-setup'

export type Vote = 0 | 1 | 'tie' | 'skip'
export type Trial = { number: number, left: 0 | 1, urls: (string | null)[], prompt?: string }

// Stable across reloads and recipients. The URL carries the seed, never the votes.
export function trials(rows: Record<string, unknown>[], start: number, pair: ImagePosition[],
  baseFor: (field: string) => ImageBase, seed: number): Trial[] {
  let state = seed
  return rows.map((row, i) => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    const urls = pair.map(({ field, index }) => {
      const value = imageValue(row, field)
      const path = cellValueToPath(Array.isArray(value) ? value[index - 1] : index === 1 ? value : undefined)
      if (!path) return null
      const result = resolveImage(baseFor(field), path)
      return result.ok && result.key ? result.url : null
    })
    return { number: start + i, urls, left: state & 1 ? 1 : 0,
      prompt: typeof row.prompt === 'string' ? row.prompt : undefined }
  })
}

// A local cache identifier only. Do not persist file paths, prompts or credentials.
export function voteKey(file: string, pair: ImagePosition[], seed: number, tests: Trial[]) {
  let hash = 2166136261
  const key = JSON.stringify([file, pair.map(p => [p.field, p.index]), seed, tests.map(t => [t.number, t.urls])])
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619)
  return 'omni:blind:1:' + (hash >>> 0)
}

export function readVotes(raw: string | null, count: number): Vote[] {
  try {
    const votes = JSON.parse(raw ?? '[]')
    if (Array.isArray(votes) && votes.length <= count && votes.every(v => [0, 1, 'skip', 'tie'].includes(v))) return votes
  } catch { /* Ignore corrupt browser data. */ }
  return []
}

export function resultsCsv(tests: Trial[], votes: Vote[], labels: string[], seed: number) {
  return ['row,seed,left,right,winner', ...votes.map((vote, i) => {
    const { number, left } = tests[i]
    return [number, seed, csvField(labels[left]), csvField(labels[1 - left]),
      csvField(typeof vote === 'number' ? labels[vote] : vote)].join(',')
  })].join('\r\n')
}
