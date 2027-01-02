import { useTr } from '@/i18n'
import { useRef, type RefObject } from 'react'
import { PreviewFrame, type PreviewFrameProps } from './PreviewFrame'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { getPreviewReturnFocus } from '@/lib/accessibility'
import { Dialog, DialogContent, DialogDescription } from '@/components/ui/dialog'

export type { PreviewKind } from '@/components/preview/types'

interface Props extends Omit<PreviewFrameProps, 'focus'> {
  onNavigate?: (dir: 'prev' | 'next') => void
  fallbackFocusRef?: RefObject<HTMLElement | null>
}

export function PreviewModal({
  onNavigate,
  fallbackFocusRef,
  ...frame
}: Props) {
  const tr = useTr()
  const contentRef = useRef<HTMLDivElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  // Arrow-key navigation between files — active only when an `onNavigate`
  // callback is wired. Both axes work: up/down match the list view's vertical
  // flow; left/right match the grid's horizontal tile layout. Video/audio
  // elements use arrow keys for scrubbing/volume, so we skip when they're
  // focused (includeMedia guard).
  useGlobalShortcut(
    'arrowdown',
    (e) => { e.preventDefault(); onNavigate?.('next') },
    { active: !!onNavigate, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowright',
    (e) => { e.preventDefault(); onNavigate?.('next') },
    { active: !!onNavigate, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowup',
    (e) => { e.preventDefault(); onNavigate?.('prev') },
    { active: !!onNavigate, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowleft',
    (e) => { e.preventDefault(); onNavigate?.('prev') },
    { active: !!onNavigate, includeMedia: true },
  )

  return (
    <Dialog open onOpenChange={(open) => !open && frame.onClose()}>
      <DialogContent
        ref={contentRef}
        tabIndex={-1}
        // Keep initial focus inside the modal without landing on TextPreview's
        // language select, where arrow keys change the option instead of
        // navigating files. Users can still Tab into every control.
        onOpenAutoFocus={(e) => {
          e.preventDefault()
          previousFocusRef.current =
            document.activeElement instanceof HTMLElement
              ? document.activeElement
              : null
          contentRef.current?.focus({ preventScroll: true })
        }}
        onCloseAutoFocus={(e) => {
          const focusTarget = getPreviewReturnFocus(
            previousFocusRef.current,
            fallbackFocusRef?.current ?? null,
          )
          if (!focusTarget) return
          e.preventDefault()
          focusTarget.focus({ preventScroll: true })
        }}
        showCloseButton={false}
        className="flex h-[96dvh] w-[96vw] max-w-[96vw] flex-col gap-2 p-2 sm:max-w-[96vw] sm:p-3"
      >
        <DialogDescription className="sr-only">{tr("Preview of")} {frame.fileKey}</DialogDescription>
        <PreviewFrame {...frame} />
      </DialogContent>
    </Dialog>
  )
}
