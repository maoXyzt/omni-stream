import { uiLabel, useTr } from '@/i18n'
// Rules editor dialog for the Rows View. Extracted from RowsView.tsx so it
// can grow without crowding the main view file.
//
// Features beyond the basic textarea:
//   * Live validation — parses JSON + schema on every keystroke. Save is
//     disabled until the draft is valid; the error banner explains why.
//   * Modified indicator — title shows a bullet when the draft diverges
//     from the saved rules.
//   * Format button — pretty-prints valid JSON with 2-space indent.
//   * Cmd/Ctrl+S shortcut — saves when the draft is valid.
//   * Quick-insert templates — drop common atom/container snippets at the
//     cursor, with the placeholder pre-selected so the user can immediately
//     type the column name.
//   * Column chips — click to insert the column reference at the cursor
//     (wrapped in backticks when the column has special chars).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Popover } from 'radix-ui'
import { inferWidget, isListType, rowCardKey, selectorFor } from '@/lib/row-defaults'
import JSON5 from 'json5'
import { Editor } from '@/lib/code-editor'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useMediaQuery } from '@/hooks/use-media-query'
import { clampEditorWidth, defaultEditorWidth, editorWidthForKey, insertSnippet } from '@/lib/rows-editor'
import { DefaultRowCard } from './DefaultRowCard'
import { RowNode } from '@/components/preview/rows-render'
import { type RenderContext } from '@/components/preview/rows-widgets'
import { buildAiPrompt } from '@/components/preview/rows-ai-prompt'
import { type Preset, useRowsPresets } from '@/hooks/use-rows-presets'
import { type PresetMatch, presetMatch } from '@/lib/rows-applicability'
import { highlightJson5 } from '@/lib/highlight-json5'
import { type Node, parseRules } from '@/lib/rows-schema'
import { type ColumnInfo } from '@/lib/rows-source'
import { cn } from '@/lib/utils'

// Used only when the file has no detectable columns (corrupted schema, or
// the dialog opened before a source resolved). Real templates are derived
// from `columns` — see `defaultTemplateFor` below.
const EXAMPLE_RULES = `[
  "prompt",
  { "image": "image" },
  { "image": "image_edit", "src": "../edits/{value}" }
]`

// Widgets whose default `src` ("{value}") deserves a heads-up when the
// auto-generated template includes them. text widget intentionally
// excluded — the template's name hints don't currently emit it.
const SRC_AWARE_WIDGETS = new Set(['image', 'video', 'audio', 'link', 'text'])

/// Best-effort default template: one node per column, widget inferred from
/// the column name, LIST types fanned out via `.[*]`. Emits sugar JSON
/// (matches how a human would write it) and goes through the same
/// `JSON.stringify(_, null, 2)` formatter as saved rules so the output is
/// idempotent — Save → reopen → no "modified" indicator. When the
/// template contains any media widget, prepends a JSON5 comment block
/// above the array explaining the implicit `src: "{value}"` default and
/// how to override it; safe because the editor parses JSON5 and Save
/// canonicalises the comments away.
function defaultTemplateFor(columns: ColumnInfo[]): string {
  if (columns.length === 0) return EXAMPLE_RULES
  const nodes = columns.map((c) => {
    const list = isListType(c.type)
    const selector = selectorFor(c.name) + (list ? '.[*]' : '')
    const widget = inferWidget(c.name)
    if (!widget) {
      // Sugar: bare string = default-widget atom on this selector.
      return selector
    }
    const node: Record<string, unknown> = { [widget]: selector }
    // Lists of images render best as a grid; a long horizontal flow row
    // either truncates or wraps awkwardly. 3 columns is a reasonable
    // starting point users tweak.
    if (list && widget === 'image') {
      node.layout = 'grid'
      node.columns = 3
    }
    return node
  })
  const json = JSON.stringify(nodes, null, 2)
  const hasMediaWidget = nodes.some(
    (n) =>
      typeof n === 'object' &&
      n !== null &&
      Object.keys(n).some((k) => SRC_AWARE_WIDGETS.has(k)),
  )
  if (!hasMediaWidget) return json
  // Banner sits above the array — keeps the JSON body itself the canonical
  // `JSON.stringify(_, null, 2)` form a Format round-trip would emit (and
  // also reads more like a file-level docstring than an inline aside).
  const banner = [
    '// Each image / video / audio / link / text widget below omits "src",',
    '// which defaults to "{value}" — the cell\'s value is treated as a',
    '// storage path resolved relative to this data file. Override per-node:',
    '//   { "image": "id", "src": "https://cdn/{value}.png" }   ← remote URL',
    '//   { "image": "id", "src": "./images/{value}.jpg" }      ← sibling dir',
    '//   { "image": "id", "src": "/shared/{value}" }           ← absolute key',
    '//   { "image": "id", "src": "s3://bucket/{value}" }       ← s3:// URI (this storage)',
  ].join('\n')
  return `${banner}\n\n${json}`
}

interface Template {
  label: string
  /// Snippet inserted at cursor. The substring matching `placeholder`
  /// (if provided) is selected after insert so the user can type over it.
  snippet: string
  placeholder?: string
}

// Curated set of common building blocks. Atom widgets come first since
// they're the most common starting point; containers below for grouping.
const TEMPLATES: Template[] = [
  { label: 'Text', snippet: '"column_name"', placeholder: 'column_name' },
  {
    label: 'Image',
    snippet: '{ "image": "column_name" }',
    placeholder: 'column_name',
  },
  {
    label: 'Video',
    snippet: '{ "video": "column_name" }',
    placeholder: 'column_name',
  },
  {
    label: 'Audio',
    snippet: '{ "audio": "column_name" }',
    placeholder: 'column_name',
  },
  {
    label: 'Link',
    snippet: '{ "link": "column_name" }',
    placeholder: 'column_name',
  },
  {
    label: 'Markdown',
    snippet: '{ "markdown": "column_name" }',
    placeholder: 'column_name',
  },
  {
    label: 'Highlight',
    snippet: '{ "highlight": "column_name", "lang": "json" }',
    placeholder: 'column_name',
  },
  {
    label: 'Text file',
    snippet: '{ "text": "column_name" }',
    placeholder: 'column_name',
  },
  { label: 'Row', snippet: '{ "row": [] }' },
  { label: 'Column', snippet: '{ "column": [] }' },
  { label: 'Grid', snippet: '{ "grid": [], "columns": 2 }' },
]

const panels = [
  { id: 'presets', label: 'Presets' },
  { id: 'insert', label: 'Insert' },
  { id: 'help', label: 'Help' },
] as const

interface RulesDialogProps {
  open: boolean
  rules: Node[]
  columns: ColumnInfo[]
  /// First loaded data row, used for the live-preview pane. Undefined while
  /// rows are still loading or the file is empty.
  sampleIndex: number
  sampleRow: Record<string, unknown> | undefined
  /// Forwarded to the preview RowNodes so image / video / link widgets
  /// resolve paths the same way the real renderer does.
  renderCtx: RenderContext
  onClose: () => void
  onSave: (next: Node[]) => void
}

export function RulesDialog({
  open,
  rules,
  columns,
  sampleIndex,
  sampleRow,
  renderCtx,
  onClose,
  onSave,
}: RulesDialogProps) {
  const tr = useTr()
  const seededDraft = useMemo(
    () =>
      rules.length > 0
        ? JSON.stringify(rules, null, 2)
        : defaultTemplateFor(columns),
    [rules, columns],
  )
  const [pane, setPane] = useState<'Editor' | 'Preview'>('Editor')
  const [editorWidth, setEditorWidth] = useState(defaultEditorWidth)
  const [panel, setPanel] = useState<(typeof panels)[number]['id'] | null>(null)
  const wide = useMediaQuery('(min-width: 48rem)')
  const [draft, setDraft] = useState(seededDraft)
  // Reseed when the dialog reopens — the saved rules might have changed in
  // another tab, or an earlier session bailed without saving.
  useEffect(() => {
    if (open) {
      setDraft(seededDraft)
    } else {
      setPane('Editor')
      setPanel(null)
    }
  }, [open, seededDraft])

  // Live validation: every keystroke parses + validates. Cheap enough that
  // running on every change is fine (parseRules on a typical config is
  // sub-ms). We accept JSON5 (comments, trailing commas, unquoted keys,
  // single-quoted strings) — strict JSON still parses since JSON5 is a
  // superset. Save canonicalises back to plain JSON before storing in the
  // URL, so the JSON5 conveniences are editor-time helpers only and any
  // comments are lost on save.
  const validation = useMemo<Validation>(() => {
    if (draft.trim().length === 0) {
      return { ok: false, error: tr("empty config") }
    }
    let parsed: unknown
    try {
      parsed = JSON5.parse(draft)
    } catch (err) {
      return {
        ok: false,
        error: tr("invalid JSON5: {0}", err instanceof Error ? err.message : String(err)),
      }
    }
    const result = parseRules(parsed)
    if (result.error) return { ok: false, error: result.error }
    return { ok: true, rules: result.rules }
  }, [tr, draft])

  const modified = draft !== seededDraft

  // The Editor component renders its own div + pre + textarea; we wrap it in
  // our own div both to hang the border / focus-within styling on and to
  // anchor a ref we can use to locate the underlying textarea (the lib
  // doesn't expose a textarea ref directly).
  const editorWrapperRef = useRef<HTMLDivElement | null>(null)
  const getTextarea = useCallback(
    () => editorWrapperRef.current?.querySelector('textarea') ?? null,
    [],
  )

  const insertAtCursor = useCallback(
    (snippet: string, selectPlaceholder?: string) => {
      setPanel(null)
      setPane('Editor')
      const ta = getTextarea()
      if (!ta) {
        setDraft((prev) => prev + snippet)
        return
      }
      const { value: next, start } = insertSnippet(draft, ta.selectionStart, ta.selectionEnd, snippet)
      setDraft(next)
      // Defer cursor placement until React applies the new value.
      requestAnimationFrame(() => {
        ta.focus()
        if (selectPlaceholder) {
          const phStart = next.indexOf(selectPlaceholder, start)
          if (phStart >= 0) {
            ta.setSelectionRange(phStart, phStart + selectPlaceholder.length)
            return
          }
        }
        ta.setSelectionRange(start + snippet.length, start + snippet.length)
      })
    },
    [draft, getTextarea],
  )

  const handleSave = useCallback(() => {
    if (!validation.ok) return
    onSave(validation.rules)
  }, [validation, onSave])

  const handleFormat = useCallback(() => {
    try {
      // Parse with JSON5 (accept whatever the editor accepts), emit
      // canonical JSON — Format gives the user a preview of what Save
      // will actually persist, so comments / trailing commas / unquoted
      // keys drop here just like on Save.
      const parsed = JSON5.parse(draft)
      setDraft(JSON.stringify(parsed, null, 2))
    } catch {
      // Invalid input can't be formatted — leave the draft alone so the
      // user can see what's wrong without losing context.
    }
  }, [draft])

  // Cmd/Ctrl+S in the dialog content saves when valid. We scope the handler
  // to the dialog (not window) so it doesn't fire while the dialog is closed.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        handleSave()
      }
    },
    [handleSave],
  )

  const handleClear = () => {
    onSave([])
  }

  const formattable = isFormattableJson(draft)
  const [aiPromptOpen, setAiPromptOpen] = useState(false)

  const presets = useRowsPresets()
  // Load a preset by replacing the draft with its serialized canonical form.
  // Goes through the normal `setDraft` path so live validation, the modified
  // dot, and Save behave exactly as if the user typed it.
  const handleLoadPreset = useCallback(
    (preset: Preset) => {
      setPanel(null)
      setPane('Editor')
      setDraft(JSON.stringify(preset.rules, null, 2))
    },
    [],
  )

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent
        className="flex h-[92dvh] w-[95vw] max-w-7xl flex-col gap-2 p-3 sm:max-w-7xl"
        onKeyDown={handleKeyDown}
      >
        <DialogHeader>
          <DialogTitle className="flex min-h-7 items-center gap-2 pr-10">
            {tr("Card layout")}
            {modified && (
              <span
                className="inline-block size-2 rounded-full bg-amber-500"
                aria-label={tr("unsaved changes")}
                title={tr("Unsaved changes")}
              />
            )}
          </DialogTitle>
        </DialogHeader>

        <DialogDescription className="sr-only">{tr("Edit JSON5 rules and preview a sample record.")}</DialogDescription>
        <div className="flex flex-wrap items-center gap-1 border-b pb-2">
          {panels.map(({ id, label }) => (
            <Popover.Root key={id} open={panel === id} onOpenChange={(show) => setPanel(show ? id : null)}>
              <Popover.Trigger asChild>
                <Button type="button" variant="outline" size="sm" className="px-2">{uiLabel(tr, label)}</Button>
              </Popover.Trigger>
              <Popover.Content
                aria-label={uiLabel(tr, label)}
                align="start"
                sideOffset={6}
                collisionPadding={12}
                className="z-50 flex max-h-[min(60dvh,var(--radix-popover-content-available-height))] w-[min(20rem,85vw)] flex-col gap-3 overflow-auto rounded-lg border bg-popover p-3 shadow-md"
              >
                {id === 'presets' ? (
                  <PresetsSection
                    presets={presets}
                    currentRules={validation.ok ? validation.rules : null}
                    columns={columns}
                    onLoad={handleLoadPreset}
                  />
                ) : id === 'insert' ? (
                  <>
                    <Section title={tr("Insert")}>
                      <div className="flex flex-wrap gap-1">
                        {TEMPLATES.map((t) => (
                          <Button
                            key={t.label}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() => insertAtCursor(t.snippet, t.placeholder)}
                          >
                            {uiLabel(tr, t.label)}
                          </Button>
                        ))}
                      </div>
                      <p className="mt-1 text-[10px] text-muted-foreground">
                        {tr("Click to insert at cursor.")}
                      </p>
                    </Section>

                    <Section title={tr("Columns · {0}", columns.length)}>
                      {columns.length === 0 ? (
                        <p className="text-xs italic text-muted-foreground">
                          {tr("No columns detected.")}
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {columns.map((c) => (
                            <button
                              key={c.name}
                              type="button"
                              onClick={() => insertAtCursor(JSON.stringify(selectorFor(c.name)))}
                              title={c.type}
                              className="inline-block max-w-full truncate rounded-md border bg-muted/40 px-2 py-0.5 pointer-coarse:min-h-11 font-mono text-[11px] text-foreground hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {c.name}
                            </button>
                          ))}
                        </div>
                      )}
                      {columns.length > 0 && (
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          {tr("Click to insert as")} <span className="font-mono">"col"</span>.
                        </p>
                      )}
                    </Section>
                  </>
                ) : (
                  <div className="space-y-2 text-xs text-muted-foreground">
                    <p>{tr("Write a JSON5 array. Each entry displays a column or groups fields together.")}</p>
                    <pre className="overflow-auto rounded bg-muted p-2 text-foreground">{`[
  "title",
  { image: "photo" },
  { row: ["city", "country"] }
]`}</pre>
                    <p>{tr("Saving converts JSON5 to JSON and removes comments.")}</p>
                    <a className="text-primary underline" target="_blank" rel="noopener noreferrer"
                      href="https://github.com/maoXyzt/omni-stream/blob/main/docs/parquet_rows_view_user_guide.md">
                      {tr("View rules reference")}
                    </a>
                  </div>
                )}
              </Popover.Content>
            </Popover.Root>
          ))}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={tr("Format")}
            title={tr("Format")}
            onClick={handleFormat}
            disabled={!formattable}
            className="px-2"
          >
            <Wand2 className="size-4" />
            <span className="hidden sm:inline">{tr("Format")}</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={tr("AI prompt")}
            title={tr("AI prompt")}
            onClick={() => setAiPromptOpen(true)}
          >
            <Sparkles className="size-4" />
            <span className="hidden sm:inline">{tr("AI prompt")}</span>
          </Button>
        </div>
        <div className="flex gap-1 md:hidden" role="group" aria-label={tr("Layout pane")}>
          {(['Editor', 'Preview'] as const).map((name) => (
            <Button key={name} size="sm" variant="ghost" aria-pressed={pane === name}
              className="flex-1 aria-pressed:bg-selection aria-pressed:text-primary" onClick={() => setPane(name)}>
              {tr(name)}
            </Button>
          ))}
        </div>
        <div className="flex min-h-0 flex-1">
          <div
            className={cn('min-h-0 min-w-0 flex-1 flex-col gap-2 md:flex md:flex-none', pane === 'Editor' ? 'flex' : 'hidden')}
            style={{ width: editorWidth + '%' }}
          >
            <label className="sr-only" htmlFor="rows-rule-editor">{tr("JSON5 layout rules")}</label>
            <div
              ref={editorWrapperRef}
              className={cn(
                // `json5-editor` scopes the prism token CSS to just this
                // surface (see lib/highlight-json5.css).
                'json5-editor min-h-0 flex-1 overflow-auto rounded-md border border-input bg-transparent font-mono text-xs leading-relaxed',
                'transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50',
                'dark:bg-input/30',
              )}
            >
              <Editor
                value={draft}
                onValueChange={setDraft}
                highlight={highlightJson5}
                padding={12}
                tabSize={2}
                insertSpaces
                textareaClassName="outline-none"
                textareaId="rows-rule-editor"
                className="min-h-full"
                style={{ fontFamily: 'inherit' }}
              />
            </div>
            <StatusLine validation={validation} />
          </div>

          <div
            role="separator"
            aria-label={tr("Resize editor")}
            aria-orientation="vertical"
            aria-valuenow={editorWidth}
            aria-valuemin={30}
            aria-valuemax={70}
            tabIndex={0}
            title={tr("Drag to resize or double-click to reset")}
            className="hidden w-3 shrink-0 cursor-col-resize touch-none items-center justify-center md:flex before:h-10 before:w-1 before:rounded-full before:bg-border hover:before:bg-primary"
            onDoubleClick={() => setEditorWidth(defaultEditorWidth)}
            onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
            onPointerMove={(event) => {
              const bar = event.currentTarget
              if (!bar.hasPointerCapture(event.pointerId)) return
              const bounds = bar.parentElement?.getBoundingClientRect()
              if (!bounds?.width) return
              setEditorWidth(clampEditorWidth(100 * (event.clientX - bounds.left) / bounds.width))
            }}
            onKeyDown={(event) => {
              const next = editorWidthForKey(editorWidth, event.key)
              if (next === null) return
              setEditorWidth(next)
              event.preventDefault()
            }}
          />
          <PreviewPane
            visible={open && (wide || pane === 'Preview')}
            validation={validation}
            sampleIndex={sampleIndex}
            sampleRow={sampleRow}
            renderCtx={renderCtx}
          />
        </div>

        <DialogFooter className="mx-0 mb-0 flex-row flex-wrap justify-end bg-transparent p-0 pt-2">
          {rules.length > 0 && (
            <Button variant="ghost" className="mr-auto px-1" onClick={handleClear}>
              {tr("Reset")}
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            {tr("Cancel")}
          </Button>
          <Button onClick={handleSave} disabled={!validation.ok}>
            {tr("Save")}{' '}
            <kbd className="ml-1 hidden sm:inline-flex h-4 items-center rounded border border-primary-foreground/30 bg-primary-foreground/15 px-1 font-mono text-[10px] leading-none">
              ⌘S
            </kbd>
          </Button>
        </DialogFooter>
      </DialogContent>
      <AiPromptDialog
        open={aiPromptOpen}
        columns={columns}
        onClose={() => setAiPromptOpen(false)}
      />
    </Dialog>
  )
}

// Nested dialog: presents the AI prompt as an editable textarea with one-
// click clipboard copy. Rebuilds the prompt on open so the column list
// reflects whichever file the user is currently viewing.
function AiPromptDialog({
  open,
  columns,
  onClose,
}: {
  open: boolean
  columns: ColumnInfo[]
  onClose: () => void
}) {
  const tr = useTr()
  const initial = useMemo(() => buildAiPrompt(columns), [columns])
  const [text, setText] = useState(initial)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (open) {
      setText(initial)
      setCopied(false)
    }
  }, [open, initial])

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard API can refuse under insecure contexts / denied perms;
      // a silent no-op is acceptable — the user can still select all + copy.
    }
  }, [text])

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="flex h-[85vh] w-[92vw] max-w-3xl flex-col gap-3 sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4" />
            {tr("Generate rules with AI")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {tr("Copy this prompt into ChatGPT / Claude / Gemini. Replace the")}
            <span className="font-mono"> {'<<<…>>>'} </span>
            {tr("placeholder with what you want each card to look like, send, then paste the JSON the AI returns into the editor.")}
          </DialogDescription>
        </DialogHeader>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
          className={cn(
            'min-h-0 flex-1 resize-none rounded-md border border-input bg-transparent p-3 font-mono text-[11px] leading-relaxed',
            'transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
            'dark:bg-input/30',
          )}
        />
        <DialogFooter className="gap-2 sm:gap-2">
          <p className="mr-auto text-[10px] text-muted-foreground">
            {tr("Prompt is editable — tweak anything before copying.")}
          </p>
          <Button variant="outline" onClick={onClose}>
            {tr("Close")}
          </Button>
          <Button onClick={handleCopy} aria-live="polite">
            {copied ? (
              <>
                <Check className="size-4" />
                {tr("Copied")}
              </>
            ) : (
              <>
                <Copy className="size-4" />
                {tr("Copy")}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Validation =
  | { ok: true; rules: Node[] }
  | { ok: false; error: string }

// Live preview pane — renders the first loaded row using the current draft
// (when valid). Mirrors the body layout of the real RowCard so the user
// sees something close to the production rendering.
export function PreviewPane({
  visible,
  validation,
  sampleIndex,
  sampleRow,
  renderCtx,
}: {
  visible: boolean
  validation: Validation
  sampleIndex: number
  sampleRow: Record<string, unknown> | undefined
  renderCtx: RenderContext
}) {
  const tr = useTr()
  // CSS alone would leave audio and video loading or playing in the background.
  if (!visible) return null
  return (
    <aside className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Eye className="size-3.5" />
        {tr("Live preview")}
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-card">
        <div className="border-b bg-muted/40 px-3 py-1.5 font-mono text-xs text-muted-foreground">
          {sampleRow ? tr("First row on this page") : '—'}
        </div>
        <div className="flex flex-wrap items-start gap-3 p-3">
          <PreviewBody
            validation={validation}
            sampleIndex={sampleIndex}
            sampleRow={sampleRow}
            renderCtx={renderCtx}
          />
        </div>
      </div>
    </aside>
  )
}

function PreviewBody({
  validation,
  sampleIndex,
  sampleRow,
  renderCtx,
}: {
  validation: Validation
  sampleIndex: number
  sampleRow: Record<string, unknown> | undefined
  renderCtx: RenderContext
}) {
  const tr = useTr()
  if (!validation.ok) {
    return (
      <div className="w-full rounded-md border border-dashed bg-muted/20 px-3 py-6 text-center text-xs italic text-muted-foreground">
        {tr("Fix the errors above to see the live preview.")}
      </div>
    )
  }
  if (!sampleRow) {
    return (
      <div className="w-full rounded-md border border-dashed bg-muted/20 px-3 py-6 text-center text-xs italic text-muted-foreground">
        {tr("No row loaded yet. Open a non-empty file to preview.")}
      </div>
    )
  }
  if (validation.rules.length === 0) {
    return (
      <div className="w-full min-w-0">
        <DefaultRowCard
          key={rowCardKey(renderCtx.storage, renderCtx.fileKey, sampleIndex)}
          index={sampleIndex}
          row={sampleRow}
          ctx={renderCtx}
        />
      </div>
    )
  }
  return (
    <>
      {validation.rules.map((node, i) => (
        <RowNode key={i} node={node} row={sampleRow} ctx={renderCtx} />
      ))}
    </>
  )
}

function StatusLine({ validation }: { validation: Validation }) {
  const tr = useTr()
  if (validation.ok) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 className="size-3.5" />
        <span>
          {tr('{0} node{1} — valid', validation.rules.length, validation.rules.length === 1 ? '' : 's')}
        </span>
      </div>
    )
  }
  return (
    <Alert variant="destructive" className="py-2">
      <AlertCircle className="size-4" />
      <AlertTitle className="text-xs">{tr("Invalid rules")}</AlertTitle>
      <AlertDescription className="font-mono text-[11px] break-words">
        {validation.error}
      </AlertDescription>
    </Alert>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <section>
      <h4 className="mb-1 text-xs font-medium text-muted-foreground">{title}</h4>
      {children}
    </section>
  )
}

// Presets stored in localStorage. Disabled save when the current draft is
// invalid or the name is blank; loading a preset replaces the draft so it
// flows through the same validation + modified-indicator path as typing.
//
// Each preset is annotated with its applicability against the current
// file's columns (rows-applicability.ts). Fully-fitting presets float to
// the top of the list with a green "fits" badge; partial matches show
// `matched/total` in amber so the user can decide whether to load and
// tweak. The applicability signal also drives the per-section summary
// line right above the list.
function PresetsSection({
  presets,
  currentRules,
  columns,
  onLoad,
}: {
  presets: ReturnType<typeof useRowsPresets>
  /// Canonical rules from the current draft, or null when the draft is
  /// invalid (Save is disabled in that case).
  currentRules: Node[] | null
  columns: ColumnInfo[]
  onLoad: (preset: Preset) => void
}) {
  const tr = useTr()
  const [name, setName] = useState('')
  const trimmed = name.trim()
  const canSave = currentRules !== null && trimmed.length > 0

  const handleSave = () => {
    if (!canSave || currentRules === null) return
    const saved = presets.save(trimmed, currentRules)
    if (saved) setName('')
  }

  // Pair each preset with its match status against the open file. Sort
  // fitting presets first, then partials (by matched-column count desc),
  // then unrelated presets — the user's eye lands on what's relevant
  // without us hiding anything.
  const annotated = useMemo(() => {
    const colNames = columns.map((c) => c.name)
    return presets.presets
      .map((preset) => ({ preset, match: presetMatch(preset.rules, colNames) }))
      .sort((a, b) => {
        if (a.match.fits !== b.match.fits) return a.match.fits ? -1 : 1
        if (a.match.matched.size !== b.match.matched.size) {
          return b.match.matched.size - a.match.matched.size
        }
        return b.preset.updatedAt - a.preset.updatedAt
      })
  }, [presets.presets, columns])

  const fittingCount = annotated.filter((a) => a.match.fits).length

  return (
    <Section title={tr("Presets · {0}", presets.presets.length)}>
      <div className="flex gap-1">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              handleSave()
            }
          }}
          placeholder={tr("Preset name")}
          aria-label={tr("Preset name")}
          className="h-7 text-xs"
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 px-2 text-xs"
          onClick={handleSave}
          disabled={!canSave}
          title={
            currentRules === null
              ? tr("Fix validation errors first")
              : trimmed.length === 0
                ? tr("Enter a name")
                : tr("Save current rules")
          }
        >
          {tr("Save")}
        </Button>
      </div>
      {presets.error && (
        <p className="mt-1 text-[10px] text-destructive">{presets.error}</p>
      )}
      {fittingCount > 0 && (
        <p className="mt-1.5 flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
          <Check className="size-3" />
          {tr('{0} preset{1} fit{2} this file', fittingCount, fittingCount === 1 ? '' : 's', fittingCount === 1 ? 's' : '')}
        </p>
      )}
      {presets.presets.length === 0 ? (
        <p className="mt-2 text-[10px] italic text-muted-foreground">
          {tr("No saved presets. Save the current rules to reuse them later.")}
        </p>
      ) : (
        <ul className="mt-1.5 space-y-0.5">
          {annotated.map(({ preset: p, match }) => (
            <li
              key={p.id}
              className="group flex items-center gap-1 rounded hover:bg-muted"
            >
              <button
                type="button"
                onClick={() => onLoad(p)}
                title={tr("Load \"{0}\"", p.name)}
                className="flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{p.name}</span>
                <PresetMatchBadge match={match} />
              </button>
              <button
                type="button"
                onClick={() => presets.remove(p.id)}
                title={tr("Delete \"{0}\"", p.name)}
                aria-label={tr("Delete preset {0}", p.name)}
                className="mr-1 rounded p-0.5 text-muted-foreground opacity-0 hover:text-destructive focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-hover:opacity-100"
              >
                <Trash2 className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

// Small per-row indicator. Three buckets keep the visual language tight:
//   * fits     — green check, "fits"            (preset will render cleanly)
//   * partial  — amber count, "N/M"             (some columns won't resolve)
//   * none     — nothing (avoid noise on unrelated presets, but the tooltip
//                still explains *why* it's grey when the user hovers)
function PresetMatchBadge({ match }: { match: PresetMatch }) {
  const tr = useTr()
  if (match.referenced.size === 0) return null
  if (match.fits) {
    return (
      <span
        className="inline-flex shrink-0 items-center gap-0.5 rounded-sm bg-emerald-500/15 px-1 py-0.5 text-[9px] font-medium uppercase tracking-wide text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300"
        title={tr("All {0} referenced columns are in this file", match.matched.size)}
      >
        <Check className="size-2.5" />
        {tr("fits")}
      </span>
    )
  }
  if (match.matched.size > 0) {
    const missing = [...match.missing].slice(0, 6).join(', ')
    const more =
      match.missing.size > 6 ? tr(', +{0} more', match.missing.size - 6) : ''
    return (
      <span
        className="inline-flex shrink-0 items-center rounded-sm bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-medium text-amber-700 tabular-nums dark:bg-amber-400/15 dark:text-amber-300"
        title={tr("Missing columns: {0}{1}", missing, more)}
      >
        {match.matched.size}/{match.referenced.size}
      </span>
    )
  }
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-sm bg-muted px-1 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground"
      title={tr("None of the {0} referenced column{1} ({2}) are in this file", match.referenced.size, match.referenced.size === 1 ? '' : 's', [...match.referenced].slice(0, 6).join(', '))}
    >
      {tr("other")}
    </span>
  )
}

// Cheap check: only run the Format button when JSON5.parse will succeed.
// Avoids enabling the button on a typo and silently dropping the user's
// in-progress edits.
function isFormattableJson(text: string): boolean {
  if (text.trim().length === 0) return false
  try {
    JSON5.parse(text)
    return true
  } catch {
    return false
  }
}
