export const defaultEditorWidth = 52

export function clampEditorWidth(percent: number) {
  return Math.min(70, Math.max(30, Math.round(percent)))
}

export function editorWidthForKey(width: number, key: string) {
  if (key === 'Enter') return defaultEditorWidth
  if (key === 'ArrowLeft') return clampEditorWidth(width - 5)
  if (key === 'ArrowRight') return clampEditorWidth(width + 5)
  return null
}

// Templates select the text inside the quotes so typing still works.
// A column chip supplies a complete JSON string, including its own quotes.
export function insertSnippet(draft: string, start: number, end: number, snippet: string) {
  if (start > 0 && draft.slice(start - 1, end + 1) === '"column_name"') {
    start--
    end++
  }
  return { value: draft.slice(0, start) + snippet + draft.slice(end), start }
}
