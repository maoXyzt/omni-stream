// Substring hints used to map a column name to a widget. Conservative on
// purpose — false positives are worse than no inference (a "url" column
// rendered as a clickable link is fine; a "description" column rendered
// as a link 404s). Order doesn't matter; the first match wins.
const NAME_HINTS: ReadonlyArray<{ pattern: RegExp; widget: 'image' | 'video' | 'audio' | 'link' | 'markdown' }> = [
  {
    widget: 'image',
    pattern: /(^|_)(image|img|thumb(?:nail)?|picture|photo|avatar|cover|poster|icon)(_|s?$)/i,
  },
  { widget: 'video', pattern: /(^|_)(video|clip|movie)(_|s?$)/i },
  { widget: 'audio', pattern: /(^|_)(audio|sound|voice|music|mp3|wav)(_|s?$)/i },
  { widget: 'link', pattern: /(^|_)(url|link|href|uri|homepage|website)(_|s?$)/i },
  { widget: 'markdown', pattern: /(^|_)(markdown|readme)(_|s?$)/i },
]

// LIST-typed columns get a `.[*]` fan-out so every element renders. Covers
// parquet's `LIST<…>` schema strings and the inferred `array` type that the
// jsonl/json sources emit. Anything else (STRUCT, scalar) renders as-is.
export function isListType(type: string): boolean {
  return /^list\b/i.test(type) || /\barray\b/i.test(type)
}

// Selector form of a column name. Plain identifiers can be inserted bare;
// names with dots / spaces / other punctuation need backtick-wrapping so
// the selector parser doesn't try to walk into a nested field. Use JSON quoting for literal backticks.
export function selectorFor(col: string): string {
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(col)) return col
  if (!col.includes('`')) return `\`${col}\``
  return JSON.stringify(col)
}

export function inferWidget(name: string) {
  return NAME_HINTS.find((hint) => hint.pattern.test(name))?.widget
}

// Keep expansion and opt-in media previews scoped to a single record.
export function rowCardKey(storage: string | undefined, fileKey: string, index: number) {
  return JSON.stringify([storage, fileKey, index])
}
