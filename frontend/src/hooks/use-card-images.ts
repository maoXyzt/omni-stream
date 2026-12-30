import { createContext, useMemo, useRef, useState } from 'react'
import { ImageQueue } from '@/lib/card-image-loading'
import { useServerInfo } from './use-storage'

export function useCardImages() {
  const { data, isPending } = useServerInfo()
  const [count, setCount] = useState(0)
  const [queue] = useState(() => new ImageQueue())
  const failures = useRef(new Set<() => void>())
  const context = useMemo(() => ({
    queue,
    sizes: isPending ? null : data?.thumbnail_sizes,
    register(retry: () => void) {
      failures.current.add(retry)
      setCount(failures.current.size)
      return () => {
        failures.current.delete(retry)
        setCount(failures.current.size)
      }
    },
  }), [queue, data?.thumbnail_sizes, isPending])
  return { context, count, retryAll: () => failures.current.forEach((retry) => retry()) }
}

export const CardImageContext = createContext<ReturnType<typeof useCardImages>['context'] | null>(null)
