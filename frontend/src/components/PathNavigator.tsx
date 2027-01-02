import { useTr } from '@/i18n'
import { pathTargets } from '@/lib/file-export'
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { ArrowRight, CircleX, FolderInput, Loader2, X } from 'lucide-react'

import { cn } from '@/lib/utils'
import {
  canSubmitResolvedPath,
  cleanPathInput,
  resolveStorageUri,
} from '@/lib/resolve-uri'
import { describeInvisibleChars, findInvisibleChars } from '@/lib/path'
import type { StorageDescriptor } from '@/types/storage'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'

interface PathNavigatorProps {
  prefix: string
  activeStorage?: StorageDescriptor
  roster?: StorageDescriptor[]
  // May be async: a file path is resolved via a stat round-trip in the parent
  // before navigating, so we await it and show a pending state meanwhile.
  // Resolving to `false` means navigation didn't happen and the input should
  // be corrected in place, so we keep the dialog open; anything else closes it.
  onNavigate: (prefix: string, target?: StorageDescriptor) => void | Promise<boolean | void>
}

export function PathNavigator({ prefix, onNavigate, activeStorage, roster }: PathNavigatorProps) {
  const tr = useTr()
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const submittingRef = useRef(false)
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(prefix)
  const [submitting, setSubmitting] = useState(false)
  const [invisibleConfirmed, setInvisibleConfirmed] = useState(false)

  // Reset the input to the live `prefix` whenever the dialog opens, so the
  // user always starts from "current path" rather than whatever they typed
  // last time. Tracking this in onOpenChange avoids a useEffect.
  function handleOpenChange(next: boolean) {
    if (next) {
      setChoice('')
      setValue(prefix)
      setInvisibleConfirmed(false)
    }
    setOpen(next)
  }

  // Strip stray newlines (from paste) and whitespace. Computed once and reused
  // in both the preview and handleSubmit so the two are always in sync.
  const cleaned = cleanPathInput(value)
  const targets = pathTargets(cleaned, activeStorage, roster)
  const [choice, setChoice] = useState('')
  const target = targets.find(t=>t.name === choice) ?? targets.find(t=>t.name === activeStorage?.name) ?? targets[0]
  const resolved = resolveStorageUri(cleaned, target ?? activeStorage)
  const resolvedKey = resolved.ok ? resolved.path.replace(/^\/+/, '') : null
  const invisibleChars = findInvisibleChars(cleaned)
  const hasInvisibleChars = invisibleChars.length > 0
  const canSubmit =
    canSubmitResolvedPath(resolved, submitting) &&
    (!hasInvisibleChars || invisibleConfirmed)

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // e.isComposing guards against IME Enter (e.g. Chinese/Japanese candidate
    // selection) being misinterpreted as a form submission.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      e.currentTarget.form?.requestSubmit()
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSubmit || submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      // Keep the dialog open on an explicit `false` (bad/foreign path) so the
      // user can fix their input; close on success or a void return.
      const result = await onNavigate(cleaned, target)
      if (result !== false) setOpen(false)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="min-w-7 flex-1 justify-start px-1 text-muted-foreground"
            aria-label={tr("Go to path")}
            onClick={() => handleOpenChange(true)}
          >
            <FolderInput />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tr("Jump to a folder or file path")}</TooltipContent>
      </Tooltip>
      <DialogContent
        className="sm:max-w-2xl"
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          inputRef.current?.focus()
          inputRef.current?.select()
        }}
      >
        <DialogHeader>
          <DialogTitle>{tr("Go to path")}</DialogTitle>
          <DialogDescription>
            {tr("A path relative to the current storage root, or a full s3:// URI for a configured storage. Paste a folder to browse or a file to open it; leave empty to jump to root.")}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          {(targets.length > 1 || (target && target !== activeStorage)) && (
            <label className="text-sm">{tr("Open in")}
              <select className="ml-2 rounded border bg-background p-1" value={target?.name} disabled={submitting} onChange={e=>setChoice(e.target.value)}>
                {targets.map(t=><option key={t.name} value={t.name}>{t.name} ({t.s3?.bucket ?? tr("all buckets")})</option>)}
              </select>
            </label>
          )}
          <label htmlFor="path-navigator-input" className="text-sm font-medium">
            {tr("Storage path")}
          </label>
          <div className="relative">
            <textarea
              ref={inputRef}
              id="path-navigator-input"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setInvisibleConfirmed(false)
              }}
              onKeyDown={handleKeyDown}
              placeholder="foo/bar/"
              spellCheck={false}
              autoComplete="off"
              rows={3}
              disabled={submitting}
              aria-invalid={cleaned ? !resolved.ok : undefined}
              aria-describedby={
                hasInvisibleChars
                  ? 'path-navigator-result path-navigator-warning'
                  : 'path-navigator-result'
              }
              className={cn(
                'w-full min-w-0 resize-y rounded-lg border border-input bg-transparent py-1.5 pl-2.5 pr-12',
                'font-mono text-sm leading-relaxed transition-colors outline-none',
                'placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                'disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20',
                'dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40',
              )}
            />
            {value && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute right-1.5 top-1.5 text-muted-foreground"
                aria-label={tr("Clear path")}
                title={tr("Clear path")}
                disabled={submitting}
                onClick={() => {
                  setValue('')
                  inputRef.current?.focus()
                }}
              >
                <X />
              </Button>
            )}
          </div>
          {hasInvisibleChars && (
            <div
              id="path-navigator-warning"
              role="alert"
              className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-900 dark:text-amber-200"
            >
              <p>
                {tr("Detected invisible characters:")} {describeInvisibleChars(cleaned)}.
                {tr('They are part of the path and may cause an S3 path mismatch.')}
              </p>
              <label className="flex items-start gap-2 font-medium">
                <Checkbox
                  checked={invisibleConfirmed}
                  onCheckedChange={(checked) => {
                    setInvisibleConfirmed(checked === true)
                  }}
                  className="mt-0.5"
                />
                <span>{tr("Keep these characters and use the exact path")}</span>
              </label>
            </div>
          )}
          <div
            id="path-navigator-result"
            aria-live="polite"
            className={cn(
              'flex items-start gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-mono',
              resolved.ok
                ? 'bg-muted text-muted-foreground'
                : 'bg-destructive/10 text-destructive dark:bg-destructive/20',
            )}
          >
            {resolved.ok ? (
              <ArrowRight className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <CircleX className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="break-all">
              {resolved.ok
                ? resolvedKey === ''
                  ? tr('(root)')
                  : resolvedKey
                : resolved.reason}
            </span>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={submitting}
            >
              {tr("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit}
            >
              {submitting && <Loader2 className="size-4 animate-spin" />}
              {tr("Go")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
