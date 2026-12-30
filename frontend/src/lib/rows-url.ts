import LZString from 'lz-string'
import { type Node, parseRules } from './rows-schema'

export function encodeRules(rules: Node[]) {
  return LZString.compressToEncodedURIComponent(JSON.stringify(rules))
}

export function decodeRules(raw: string | null): { rules: Node[]; decodeError: string | null } {
  if (!raw) return { rules: [], decodeError: null }
  let json: string | null
  try {
    json = LZString.decompressFromEncodedURIComponent(raw)
  } catch (err) {
    return { rules: [], decodeError: `failed to decompress: ${describe(err)}` }
  }
  if (!json) return { rules: [], decodeError: 'config in URL is empty or corrupted' }
  let parsed: unknown
  try {
    parsed = JSON.parse(json)
  } catch (err) {
    return { rules: [], decodeError: `invalid JSON: ${describe(err)}` }
  }
  const result = parseRules(parsed)
  if (result.error) return { rules: [], decodeError: result.error }
  return { rules: result.rules, decodeError: null }
}

function describe(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
