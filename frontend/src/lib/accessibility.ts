import { translate } from '@/i18n'
export function getPreviewReturnFocus(
  previousFocus: HTMLElement | null,
  fallbackFocus: HTMLElement | null,
): HTMLElement | null {
  if (previousFocus?.isConnected) return previousFocus
  if (!fallbackFocus?.isConnected) return null
  return (
    fallbackFocus.querySelector<HTMLElement>('[data-roving-key]') ??
    fallbackFocus
  )
}

export function getUploadStatusMessage(
  uploading: boolean,
  doneCount: number,
  errorCount: number,
  pendingCount: number,
  uploadableCount: number,
): string {
  if (uploading) {
    return translate('Uploading files. {0} of {1} complete.', doneCount, uploadableCount)
  }
  if (doneCount + errorCount === 0 || pendingCount !== errorCount) return ''
  const plural = doneCount === 1 ? '' : 's'
  return errorCount > 0
    ? translate('Upload finished. {0} file{1} uploaded, {2} failed.', doneCount, plural, errorCount)
    : translate('Upload finished. {0} file{1} uploaded.', doneCount, plural)
}
