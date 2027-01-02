import { useTr } from '@/i18n'
import { Images, Download, ExternalLink, Maximize2, Minimize2, X } from 'lucide-react'

import { confirmRawOpen, proxyUrl, rawUrl } from '@/api/storage'
import { basenameOf } from '@/lib/path'
import { InvisiblePathLabel } from './InvisiblePathLabel'
import { LargePreviewGate } from './preview/LargePreviewGate'
import { getPreviewType } from './preview/registry'
import type { PreviewKind } from './preview/types'
import { Button } from './ui/button'
import { DialogTitle } from './ui/dialog'

export interface PreviewFrameProps {
  fileKey: string
  kind: PreviewKind
  storage?: string
  size?: number
  version?: string | null
  position?: string
  showInvisible?: boolean
  onClose: () => void
  onGallery?: () => void
  focus?: { active: boolean; toggle: () => void }
}

export function PreviewFrame({
  fileKey, kind, storage, size, version, position, showInvisible, onClose, onGallery, focus,
}: PreviewFrameProps) {
  const tr = useTr()
  const src = proxyUrl(fileKey, storage, version)
  const Previewer = getPreviewType(kind)?.Component
  const Title = focus ? 'h2' : DialogTitle
  const directory = kind === 'lance' && fileKey.endsWith('/')

  return (
    <>
      <div className="flex shrink-0 items-center gap-1 border-b pb-1.5">
        <Button variant="ghost" size="icon-sm" aria-label={tr("Close preview")} title={tr("Close preview")} onClick={onClose}>
          <X />
        </Button>
        <Title className="flex min-w-0 flex-1 text-sm font-medium" title={fileKey}>
          <InvisiblePathLabel value={basenameOf(fileKey) || fileKey} showInvisible={!!showInvisible} />
        </Title>
        {position && (
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-1 text-xs text-muted-foreground tabular-nums"
            title={tr("File position on this filtered page")}>
            {position}
          </span>
        )}
        {onGallery && (
          <Button variant="ghost" size="icon-sm" title={tr("Open gallery")} aria-label={tr("Open gallery")} onClick={onGallery}>
            <Images />
          </Button>
        )}
        {focus && (
          <Button variant="ghost" size="icon-sm" aria-label={tr("Focus preview")} aria-pressed={focus.active}
            className="aria-pressed:bg-selection aria-pressed:text-primary aria-pressed:hover:bg-selection-hover"
            title={focus.active ? tr("Restore panes (Esc)") : tr("Focus preview")} onClick={focus.toggle}>
            {focus.active ? <Minimize2 /> : <Maximize2 />}
          </Button>
        )}
        {!directory && (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={tr("Open in new tab")}
              title={tr("Open in new tab")}
              onClick={() => {
                if (!confirmRawOpen(fileKey, storage)) return
                window.open(storage ? rawUrl(fileKey, storage) : src, '_blank', 'noreferrer')
              }}
            >
              <ExternalLink />
            </Button>
            <Button variant="ghost" size="icon-sm" asChild>
              <a href={src} download={basenameOf(fileKey)} aria-label={tr("Download")} title={tr("Download")}>
                <Download />
              </a>
            </Button>
          </>
        )}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1">
        {!Previewer ? (
          <div className="m-auto text-sm text-muted-foreground">{tr("No preview available. Open or download this file.")}</div>
        ) : kind === 'model3d' || kind === 'numpy' ? (
          <LargePreviewGate key={src} fileKey={fileKey} src={src} storage={storage}
            size={size} kind={kind} previewer={Previewer} />
        ) : (
          <Previewer fileKey={fileKey} src={src} storage={storage} />
        )}
      </div>
    </>
  )
}
