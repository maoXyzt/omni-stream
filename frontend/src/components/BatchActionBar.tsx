import { useTr } from '@/i18n'
import {galleryFiles} from '@/lib/file-gallery'
import { downloadManifest, pathLists, selectedForExport } from '@/lib/file-export'
import { copyText } from '@/lib/clipboard'
import { useStorages } from '@/hooks/use-storage'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuItem, DropdownMenuContent } from './ui/dropdown-menu'
import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Download, FolderInput, Loader2, Trash2, X } from 'lucide-react'

import { ApiError } from '@/api/client'
import { deleteFile, moveFile } from '@/api/files'
import { proxyUrl } from '@/api/storage'
import { basenameOf } from '@/lib/path'
import { BatchMoveDialog } from '@/components/BatchMoveDialog'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { TokenPrompt } from '@/components/TokenPrompt'
import { Button } from '@/components/ui/button'
import type { FileEntry } from '@/types/storage'

interface BatchActionBarProps {
  selectedKeys: ReadonlySet<string>
  /// Current page's entries — used to resolve metadata (is_dir, etc.) and to
  /// build the "select all" key list.
  filteredEntries: FileEntry[]
  pageEntries: FileEntry[]
  onCompare: (a: FileEntry,b: FileEntry)=>void
  storage: string
  prefix: string
  canWrite: boolean
  onSelectAll: () => void
  onClear: () => void
}

/// Returns the keys from `selectedKeys` that correspond to file entries (not
/// directories) in the current listing. Preserves the listing order.
function fileKeysInOrder(
  selectedKeys: ReadonlySet<string>,
  filteredEntries: FileEntry[],
): string[] {
  return filteredEntries
    .filter((e) => !e.is_dir && selectedKeys.has(e.key))
    .map((e) => e.key)
}

export function BatchActionBar({
  selectedKeys,
  pageEntries,
  onCompare,
  filteredEntries,
  storage,
  prefix,
  canWrite,
  onSelectAll,
  onClear,
}: BatchActionBarProps) {
  const tr = useTr()
  const queryClient = useQueryClient()

  // --- Delete state ---------------------------------------------------------

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  // Remaining keys to delete after a 401 interruption (resume on re-auth).
  const [deleteQueue, setDeleteQueue] = useState<string[] | null>(null)

  // --- Move state -----------------------------------------------------------

  const [moveDialogOpen, setMoveDialogOpen] = useState(false)
  const [moving, setMoving] = useState(false)
  const [moveQueue, setMoveQueue] = useState<
    Array<{ from: string; to: string }> | null
  >(null)

  // --- Auth state (shared between delete and move) --------------------------

  const [authPending, setAuthPending] = useState(false)

  // Which operation triggered the 401 so we know what to resume.
  const [pendingOp, setPendingOp] = useState<'delete' | 'move' | null>(null)

  // --- Overwrite confirm (batch move, per-file 409) -------------------------

  const [overwriteTarget, setOverwriteTarget] = useState<{
    from: string
    to: string
    remaining: Array<{ from: string; to: string }>
  } | null>(null)

  // -------------------------------------------------------------------------

  function invalidateList() {
    void queryClient.invalidateQueries({ queryKey: ['list', storage, prefix] })
  }

  // --- Batch download -------------------------------------------------------

  const handleDownload = useCallback(() => {
    const keys = fileKeysInOrder(selectedKeys, filteredEntries)
    if (keys.length === 0) return
    let i = 0
    function downloadNext() {
      if (i >= keys.length) return
      const key = keys[i++]
      const link = document.createElement('a')
      link.href = proxyUrl(key, storage || undefined)
      link.download = basenameOf(key)
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      // Delay subsequent triggers so browsers don't block them as pop-ups.
      if (i < keys.length) window.setTimeout(downloadNext, 280)
    }
    downloadNext()
  }, [selectedKeys, filteredEntries, storage])

  // --- Batch delete ---------------------------------------------------------

  const runDeletes = useCallback(
    async (keys: string[]) => {
      setDeleting(true)
      let succeeded = 0
      let failed = 0
      for (let i = 0; i < keys.length; i++) {
        try {
          await deleteFile(storage, keys[i])
          succeeded++
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            setDeleteQueue(keys.slice(i))
            setPendingOp('delete')
            setAuthPending(true)
            setDeleting(false)
            if (succeeded > 0)
              toast.info(tr("Deleted {0} file{1} before auth expired", succeeded, succeeded !== 1 ? 's' : ''))
            return
          }
          failed++
          toast.error(
            tr("Failed to delete {0}: {1}", basenameOf(keys[i]), err instanceof ApiError ? err.message : String(err)),
          )
        }
      }
      setDeleting(false)
      invalidateList()
      onClear()
      if (failed === 0)
        toast.success(tr("Deleted {0} file{1}", succeeded, succeeded !== 1 ? 's' : ''))
      else
        toast.warning(tr("Deleted {0} file{1}, {2} failed", succeeded, succeeded !== 1 ? 's' : '', failed))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tr, storage, prefix],
  )

  const handleDeleteConfirm = useCallback(() => {
    setDeleteConfirmOpen(false)
    const keys = fileKeysInOrder(selectedKeys, filteredEntries)
    void runDeletes(keys)
  }, [selectedKeys, filteredEntries, runDeletes])

  // --- Batch move -----------------------------------------------------------

  const runMoves = useCallback(
    async (pairs: Array<{ from: string; to: string }>) => {
      setMoving(true)
      let succeeded = 0
      let failed = 0
      for (let i = 0; i < pairs.length; i++) {
        const { from, to } = pairs[i]
        try {
          await moveFile(storage, from, to, false)
          succeeded++
        } catch (err) {
          if (err instanceof ApiError && err.status === 401) {
            setMoveQueue(pairs.slice(i))
            setPendingOp('move')
            setAuthPending(true)
            setMoving(false)
            if (succeeded > 0)
              toast.info(tr("Moved {0} file{1} before auth expired", succeeded, succeeded !== 1 ? 's' : ''))
            return
          }
          if (err instanceof ApiError && err.status === 409) {
            // Offer per-file overwrite confirmation; remaining queue saved.
            setOverwriteTarget({ from, to, remaining: pairs.slice(i + 1) })
            setMoving(false)
            if (succeeded > 0)
              toast.info(tr("Moved {0} file{1} so far", succeeded, succeeded !== 1 ? 's' : ''))
            return
          }
          failed++
          toast.error(
            tr("Failed to move {0}: {1}", basenameOf(from), err instanceof ApiError ? err.message : String(err)),
          )
        }
      }
      setMoving(false)
      invalidateList()
      onClear()
      if (failed === 0)
        toast.success(tr("Moved {0} file{1}", succeeded, succeeded !== 1 ? 's' : ''))
      else
        toast.warning(tr("Moved {0} file{1}, {2} failed", succeeded, succeeded !== 1 ? 's' : '', failed))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tr, storage, prefix],
  )

  const handleMoveConfirm = useCallback(
    (targetPrefix: string) => {
      setMoveDialogOpen(false)
      const pairs = fileKeysInOrder(selectedKeys, filteredEntries).map(
        (key) => ({ from: key, to: `${targetPrefix}${basenameOf(key)}` }),
      )
      void runMoves(pairs)
    },
    [selectedKeys, filteredEntries, runMoves],
  )

  // --- Auth resume ----------------------------------------------------------

  const handleAuthSubmit = useCallback(() => {
    setAuthPending(false)
    if (pendingOp === 'delete' && deleteQueue) {
      const q = deleteQueue
      setDeleteQueue(null)
      setPendingOp(null)
      void runDeletes(q)
    } else if (pendingOp === 'move' && moveQueue) {
      const q = moveQueue
      setMoveQueue(null)
      setPendingOp(null)
      void runMoves(q)
    }
  }, [pendingOp, deleteQueue, moveQueue, runDeletes, runMoves])

  const handleAuthCancel = useCallback(() => {
    setAuthPending(false)
    setDeleteQueue(null)
    setMoveQueue(null)
    setPendingOp(null)
  }, [])

  // --- Overwrite confirm resume ---------------------------------------------

  const handleOverwriteConfirm = useCallback(() => {
    if (!overwriteTarget) return
    const { from, to, remaining } = overwriteTarget
    setOverwriteTarget(null)
    // Overwrite the conflicting file then continue.
    async function overwriteThenContinue() {
      setMoving(true)
      try {
        await moveFile(storage, from, to, true)
      } catch (err) {
        toast.error(tr("Failed to overwrite {0}: {1}", basenameOf(to), err instanceof ApiError ? err.message : String(err)))
      }
      void runMoves(remaining)
    }
    void overwriteThenContinue()
  }, [tr, overwriteTarget, storage, runMoves])

  const handleOverwriteSkip = useCallback(() => {
    if (!overwriteTarget) return
    const { remaining } = overwriteTarget
    setOverwriteTarget(null)
    void runMoves(remaining)
  }, [overwriteTarget, runMoves])

  // -------------------------------------------------------------------------

  const busy = deleting || moving
  const roster = useStorages()
  const selected = selectedForExport(pageEntries, selectedKeys)
  const fileCount = fileKeysInOrder(selectedKeys, filteredEntries).length
  const allFileKeys = filteredEntries.filter((e) => !e.is_dir).map((e) => e.key)
  const allSelected =
    allFileKeys.length > 0 &&
    allFileKeys.every((k) => selectedKeys.has(k))

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-selection px-3 py-2 text-sm motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-1 motion-safe:duration-150">
        <span className="font-medium text-primary tabular-nums" role="status">
          {selectedKeys.size} {tr("selected")}
        </span>
        {!allSelected && allFileKeys.length > 0 && (
          <button
            className="text-xs text-primary underline-offset-2 hover:underline"
            onClick={onSelectAll}
          >
            {tr("Select all")} {allFileKeys.length} {tr("on this page")}
          </button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tr("Clear selection")}
          onClick={onClear}
          disabled={busy}
        >
          <X className="size-3.5" />
        </Button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {selectedKeys.size===2 && galleryFiles(selected).length===2 && (
            <Button size="sm" variant="outline" disabled={busy} onClick={()=>onCompare(selected[0],selected[1])}>{tr("Compare images")}</Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="outline" disabled={busy || selected.length !== selectedKeys.size}>{tr("Copy / export")}</Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              {pathLists(selected,roster.data?.storages.find(s=>s.name===storage)).map(([label,value])=>(
                <DropdownMenuItem key={label} onSelect={async()=>{
                  if(await copyText(value)) toast.success(tr("Copied {0} paths", selected.length))
                  else window.prompt(tr("Copy {0}", label),value)
                }}>{label}</DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={()=>downloadManifest(storage,selected)}>{tr("Export selection as CSV")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            size="sm"
            className="h-7"
            disabled={busy || fileCount === 0}
            onClick={handleDownload}
          >
            <Download className="size-3.5" />
            {tr("Download")} {fileCount > 1 ? tr("{0} files", fileCount) : ''}
          </Button>
          {canWrite && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="h-7"
                disabled={busy || fileCount === 0}
                onClick={() => setMoveDialogOpen(true)}
              >
                {moving ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <FolderInput className="size-3.5" />
                )}
                {moving ? tr("Moving…") : tr("Move")}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                className="h-7"
                disabled={busy || fileCount === 0}
                onClick={() => setDeleteConfirmOpen(true)}
              >
                {deleting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
                {deleting ? tr("Deleting…") : tr("Delete")}
              </Button>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title={tr("Delete {0} file{1}?", fileCount, fileCount !== 1 ? 's' : '')}
        description={tr("This will permanently delete {0} file{1}. This action cannot be undone.", fileCount, fileCount !== 1 ? 's' : '')}
        confirmLabel={tr("Delete")}
        destructive
        busy={deleting}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteConfirmOpen(false)}
      />

      {moveDialogOpen && (
        <BatchMoveDialog
          count={fileCount}
          defaultPrefix={prefix}
          busy={moving}
          onConfirm={handleMoveConfirm}
          onCancel={() => setMoveDialogOpen(false)}
        />
      )}

      {overwriteTarget && (
        <ConfirmDialog
          open
          title={tr("File already exists")}
          description={
            <>
              <span className="font-mono break-all text-foreground">
                {overwriteTarget.to}
              </span>{' '}
              {tr("already exists. Overwrite it?")}
            </>
          }
          confirmLabel={tr("Overwrite")}
          destructive
          busy={moving}
          onConfirm={handleOverwriteConfirm}
          onCancel={handleOverwriteSkip}
        />
      )}

      {authPending && (
        <TokenPrompt onSubmit={handleAuthSubmit} onCancel={handleAuthCancel} />
      )}
    </>
  )
}
