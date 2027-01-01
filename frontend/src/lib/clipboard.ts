// Plain HTTP may lack the API entirely. Secure contexts can still deny a write.
export async function copyText(text: string | (() => Promise<string>)): Promise<boolean> {
  try {
    // WebKit requires write() within the original user activation.
    if (typeof text === 'function' && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      const blob = text().then(value => new Blob([value], { type: 'text/plain' }))
      // A denied write may never consume the deferred payload.
      void blob.catch(() => {})
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
      await blob
      return true
    }
    if (!navigator.clipboard?.writeText) return false
    await navigator.clipboard.writeText(typeof text === 'string' ? text : await text())
    return true
  } catch {
    return false
  }
}
