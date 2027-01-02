import { useTr } from '@/i18n'
import { Link } from 'react-router-dom'
import { datasetRoute } from '@/lib/route-path'
import { fileCopies, previewLink } from '@/lib/file-export'
import { copyText as writeClipboard } from '@/lib/clipboard'
import { useCallback, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Copy,
  Download,
  ExternalLink,
  FolderTree,
  Info,
  Link as LinkIcon,
  Pencil,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'

import { ApiError } from '@/api/client'
import { deleteFile, moveFile } from '@/api/files'
import { confirmRawOpen, proxyUrl, rawUrl } from '@/api/storage'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { TokenPrompt } from '@/components/TokenPrompt'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  ContextMenuSub,
  ContextMenuSubTrigger,
  ContextMenuSubContent,
} from '@/components/ui/context-menu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { FileDetailsDialog } from '@/components/FileDetailsDialog'
import { useFavorites } from '@/hooks/use-favorites'
import { lanceRoute } from '@/lib/lance-source'
import { useServerInfo, useStorages } from '@/hooks/use-storage'
import { absolutePathOf, basenameOf } from '@/lib/path'
import type { FileEntry } from '@/types/storage'

interface EntryContextMenuProps {
  entry: FileEntry
  storageName: string
  children: ReactNode
}

/// Right-click menu for any directory entry. Shared across grid tiles, list
/// rows, and the sidebar's folder list so users see the same actions
/// regardless of view. Folder entries get only the name/URL pair; files add
/// open-in-new-tab and download, plus rename/delete on writeable storages.
export function EntryContextMenu({
  entry,
  storageName,
  children,
}: EntryContextMenuProps) {
  const tr = useTr()
  const name = basenameOf(entry.key)
  // Cached forever (see useStorages) — cheap to read from any tile / row.
  const lance = useServerInfo().data?.lance_enabled && /\.lance\/?$/i.test(entry.key)
  const { data: storagesData } = useStorages()
  const storage = storagesData?.storages.find((s) => s.name === storageName)
  const absPath = storage ? absolutePathOf(storage, entry.key) : null
  // Write actions appear only for files on a writeable storage. A storage's
  // `writeable` already implies the server's write gate is on, so no extra
  // check is needed; the token itself is verified lazily (401 → prompt).
  const canWrite = !entry.is_dir && Boolean(storage?.writeable) && !!storageName

  const { favorites, add: addFavorite, remove: removeFavorite } = useFavorites()
  // Derive directly from the `favorites` array so the toggle reflects the
  // latest state immediately (avoids the one-render lag of a ref-backed read).
  const favorited = favorites.some(
    (f) => f.storage === storageName && f.key === entry.key,
  )

  const queryClient = useQueryClient()
  // Directory prefix of this entry, in the trailing-slash form the listing
  // cache is keyed by. Used to build the rename target and to invalidate the
  // right listing after a write.
  const dir = entry.key.includes('/')
    ? entry.key.slice(0, entry.key.lastIndexOf('/') + 1)
    : ''

  const [showDetails, setShowDetails] = useState(false)
  const [busy, setBusy] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)
  const [renameValue, setRenameValue] = useState(name)
  const [overwriteOpen, setOverwriteOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  // 401 retry intents: rename carries the overwrite flag; delete is a plain bool.
  const [renameAuth, setRenameAuth] = useState<boolean | null>(null)
  const [deleteAuth, setDeleteAuth] = useState(false)

  const renameTarget = renameValue.trim()
  const canRename =
    renameTarget.length > 0 &&
    !renameTarget.includes('/') &&
    renameTarget !== '.' &&
    renameTarget !== '..' &&
    renameTarget !== name &&
    !busy

  const doRename = useCallback(
    async (overwrite: boolean) => {
      const target = renameValue.trim()
      if (!target) return
      const newKey = `${dir}${target}`
      setBusy(true)
      try {
        await moveFile(storageName, entry.key, newKey, overwrite)
        toast.success(tr("Renamed to {0}", target))
        queryClient.invalidateQueries({ queryKey: ['list', storageName, dir] })
        setOverwriteOpen(false)
        setRenameOpen(false)
      } catch (err) {
        setOverwriteOpen(false)
        if (err instanceof ApiError && err.status === 401) {
          setRenameAuth(overwrite)
        } else if (err instanceof ApiError && err.status === 409) {
          setOverwriteOpen(true)
        } else if (err instanceof ApiError) {
          toast.error(err.message)
        } else {
          toast.error(String(err))
        }
      } finally {
        setBusy(false)
      }
    },
    [tr, renameValue, dir, storageName, entry.key, queryClient],
  )

  const doDelete = useCallback(async () => {
    setBusy(true)
    try {
      await deleteFile(storageName, entry.key)
      toast.success(tr("Deleted {0}", name))
      queryClient.invalidateQueries({ queryKey: ['list', storageName, dir] })
      setDeleteOpen(false)
    } catch (err) {
      setDeleteOpen(false)
      if (err instanceof ApiError && err.status === 401) {
        setDeleteAuth(true)
      } else if (err instanceof ApiError) {
        toast.error(err.message)
      } else {
        toast.error(String(err))
      }
    } finally {
      setBusy(false)
    }
  }, [tr, storageName, entry.key, name, dir, queryClient])

  async function copyText(text: string, label: string) {
    if (await writeClipboard(text)) toast.success(tr("Copied {0}", label))
    else window.prompt(tr("Copy {0}", label), text)
  }

  function entryUrl(): string {
    return entry.is_dir ? previewLink(window.location.origin,storageName,entry) : window.location.origin + fileUrl()
  }

  function fileUrl(): string {
    return storageName
      ? rawUrl(entry.key, storageName)
      : proxyUrl(entry.key)
  }

  function openInNewTab() {
    if (!confirmRawOpen(entry.key, storageName)) return
    window.open(fileUrl(), '_blank', 'noreferrer')
  }

  function downloadFile() {
    // The `download` attribute on a same-origin anchor triggers a download
    // dialog instead of rendering inline. The backend doesn't set
    // Content-Disposition so this client-side trick is the simplest cross-
    // browser approach.
    const link = document.createElement('a')
    link.href = proxyUrl(entry.key, storageName || undefined)
    link.download = name
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
        <ContextMenuContent>
          {lance && storageName && (
            <ContextMenuItem asChild>
              <Link to={lanceRoute(storageName, entry.key)}><FolderTree /> {tr("Browse as cards")}</Link>
            </ContextMenuItem>
          )}
          {entry.is_dir && storageName && !lance && (
            <ContextMenuItem asChild>
              <Link to={datasetRoute(storageName, entry.key)}>
                <FolderTree /> {tr("Open as dataset")}
              </Link>
            </ContextMenuItem>
          )}
          <ContextMenuItem onClick={() => copyText(name, tr('name'))}>
            <Copy />
            {tr("Copy name")}
          </ContextMenuItem>
          {absPath && (
            <ContextMenuItem onClick={() => copyText(absPath, tr('path'))}>
              <FolderTree />
              {storage?.s3 ? tr("Copy S3 URI") : tr("Copy path")}
            </ContextMenuItem>
          )}
          <ContextMenuSub>
            <ContextMenuSubTrigger><Copy /> {tr("Copy as")}</ContextMenuSubTrigger>
            <ContextMenuSubContent>
                {fileCopies(storageName,entry,window.location.origin,entryUrl()).map(([label,text])=>(
                  <ContextMenuItem key={label} onSelect={()=>void copyText(text,label)}>{label}</ContextMenuItem>
                ))}
              </ContextMenuSubContent>
          </ContextMenuSub>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => copyText(entryUrl(), 'URL')}>
            <LinkIcon />
            {entry.is_dir ? tr("Copy URL") : tr("Copy raw URL")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onClick={() => {
              if (favorited) {
                removeFavorite(storageName, entry.key)
              } else {
                addFavorite(storageName, entry.key, entry.is_dir ? 'folder' : 'file')
              }
            }}
          >
            {favorited ? <StarOff /> : <Star />}
            {favorited ? tr("Remove from Favorites") : tr("Add to Favorites")}
          </ContextMenuItem>
          {!entry.is_dir && (
            <>
              <ContextMenuItem onClick={openInNewTab}>
                <ExternalLink />
                {tr("Open in new tab")}
              </ContextMenuItem>
              <ContextMenuItem onClick={downloadFile}>
                <Download />
                {tr("Download")}
              </ContextMenuItem>
            </>
          )}
          {canWrite && (
            <>
              <ContextMenuSeparator />
              <ContextMenuItem
                onClick={() => {
                  setRenameValue(name)
                  setRenameOpen(true)
                }}
              >
                <Pencil />
                {tr("Rename")}
              </ContextMenuItem>
              <ContextMenuItem
                className="text-destructive focus:text-destructive focus:bg-destructive/10"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 />
                {tr("Delete")}
              </ContextMenuItem>
            </>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => setShowDetails(true)}>
            <Info />
            {tr("Properties")}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {showDetails && (
        <FileDetailsDialog
          fileKey={entry.key}
          storageName={storageName}
          isDir={entry.is_dir}
          onClose={() => setShowDetails(false)}
        />
      )}

      {/* Rename — the dialog (old → new) is itself the deliberate confirmation;
          a 409 escalates to an explicit overwrite confirm. */}
      <Dialog
        open={renameOpen}
        onOpenChange={(o) => {
          if (!o && !busy) setRenameOpen(false)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr("Rename file")}</DialogTitle>
            <DialogDescription className="break-all">
              {name}
            </DialogDescription>
          </DialogHeader>
          <label htmlFor="rename-file-name" className="text-sm font-medium">
            {tr("New file name")}
          </label>
          <Input
            id="rename-file-name"
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canRename) {
                e.preventDefault()
                void doRename(false)
              }
            }}
          />
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setRenameOpen(false)}
            >
              {tr("Cancel")}
            </Button>
            <Button disabled={!canRename} onClick={() => void doRename(false)}>
              <Pencil className="size-3.5" />
              {tr("Rename")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={overwriteOpen}
        title={tr("Overwrite existing file?")}
        description={
          <>
            <span className="font-mono break-all text-foreground">
              {dir}
              {renameTarget}
            </span>{' '}
            {tr("already exists. Overwrite it?")}
          </>
        }
        confirmLabel={tr("Overwrite")}
        destructive
        busy={busy}
        onConfirm={() => void doRename(true)}
        onCancel={() => setOverwriteOpen(false)}
      />

      <ConfirmDialog
        open={deleteOpen}
        title={tr("Delete file?")}
        description={
          <>
            <span className="font-mono break-all text-foreground">
              {entry.key}
            </span>{' '}
            {tr("will be permanently deleted.")}
          </>
        }
        confirmLabel={tr("Delete")}
        destructive
        busy={busy}
        onConfirm={() => void doDelete()}
        onCancel={() => setDeleteOpen(false)}
      />

      {renameAuth !== null && (
        <TokenPrompt
          onSubmit={() => {
            const ow = renameAuth
            setRenameAuth(null)
            void doRename(ow)
          }}
          onCancel={() => setRenameAuth(null)}
        />
      )}
      {deleteAuth && (
        <TokenPrompt
          onSubmit={() => {
            setDeleteAuth(false)
            void doDelete()
          }}
          onCancel={() => setDeleteAuth(false)}
        />
      )}
    </>
  )
}
