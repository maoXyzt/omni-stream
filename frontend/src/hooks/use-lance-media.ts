import { useEffect, useState } from 'react'
import { apiClient, getStoredToken } from '@/api/client'

// Native image loads cannot attach a Bearer header. Never send credentials to
// an external image URL, or store the token in the shared link.
export function needsBearer(src: string) {
  return src.startsWith('/api/lance/') && !!getStoredToken()
}

export async function loadLanceMedia(src: string, signal: AbortSignal) {
  if (!src.startsWith('/api/lance/')) throw new Error('Invalid Lance media URL')
  const { data } = await apiClient.get<Blob>(src, { responseType: 'blob', signal })
  signal.throwIfAborted()
  return URL.createObjectURL(data)
}

export function useLanceMedia(src: string) {
  const enabled = needsBearer(src)
  const [media, setMedia] = useState<{ src: string; url: string }>()
  if (media && (!enabled || media.src !== src)) setMedia(undefined)
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    let active: string | undefined
    void loadLanceMedia(src, controller.signal).then(url => {
      if (controller.signal.aborted) return URL.revokeObjectURL(url)
      active = url
      setMedia({ src, url })
    }, () => {
      // Trigger the same error and retry path as a failed native image.
      if (!controller.signal.aborted) setMedia({ src, url: 'data:,' })
    })
    return () => {
      controller.abort()
      if (active) URL.revokeObjectURL(active)
    }
  }, [enabled, src])
  return enabled ? (media?.src === src ? media.url : undefined) : src
}
