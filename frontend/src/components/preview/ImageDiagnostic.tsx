import { type Message, useTr } from '@/i18n'
import { useEffect, useRef, useState } from 'react'
import { apiClient } from '@/api/client'
import { Button } from '@/components/ui/button'

function diagnosis(status: number, thumbnail: boolean): Message {
  if (status === 401 || status === 403) return "Access denied. Check storage permissions and sign-in."
  if (status === 404) return thumbnail
    ? "Thumbnail not found. Check the image root or open the original."
    : "File not found. Check the image root and storage."
  if (status === 415) return thumbnail ? "Unsupported thumbnail. Open the original." : "Unsupported image format."
  if (status === 408 || status === 504) return "Request timed out. Retry the image."
  if (status >= 200 && status < 300) return "Reachable. Retry or check for an unsupported or damaged image."
  return "Request failed. Check storage or retry."
}

// Only inspect our media routes. A shared dataset may contain external URLs.
function initialMessage(src: string, timedOut: boolean): Message | undefined {
  if (src.startsWith('/api/lance/')) return "Cannot preview this embedded image."
  if (timedOut) return diagnosis(408, false)
  if (!/^\/api\/(thumb|proxy)\//.test(src)) return "Check the external URL and image format."
  const entries = performance.getEntriesByName?.(new URL(src, location.href).href, 'resource')
  const last = entries?.at(-1) as PerformanceResourceTiming | undefined
  if (last?.initiatorType === 'img' && last.responseStatus) {
    return diagnosis(last.responseStatus, src.startsWith('/api/thumb/'))
  }
}

interface Props {
  src: string
  timedOut?: boolean
}

export function ImageDiagnostic(props: Props) {
  return <Failure key={props.src} {...props} />
}

function Failure({ src, timedOut = false }: Props) {
  const tr = useTr()
  const [message, setMessage] = useState(() => initialMessage(src, timedOut))
  const [checking, setChecking] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function check() {
    const controller = new AbortController()
    request.current = controller
    setChecking(true)
    try {
      // HEAD is opt-in. Even without a response body it may hit object storage.
      const { status } = await apiClient.head(src, {
        signal: controller.signal, timeout: 8000, validateStatus: () => true,
      })
      if (!controller.signal.aborted) setMessage(diagnosis(status, src.startsWith('/api/thumb/')))
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error && /timeout/i.test(error.message)
        ? diagnosis(408, false) : "Network error. Check your connection and retry.")
    }
  }

  return message ? <p role="status" className="max-w-sm text-center text-xs text-muted-foreground">{tr(message)}</p> : (
    <Button size="xs" variant="outline" disabled={checking} onClick={check}>
      {checking ? tr("Checking…") : tr("Diagnose image")}
    </Button>
  )
}
