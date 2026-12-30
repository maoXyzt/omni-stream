import { createContext, useMemo, useState } from 'react'
import { ImageQueue } from '@/lib/card-image-loading'
import { useServerInfo } from './use-storage'

export function useCardImages() {
  const { data, isPending } = useServerInfo()
  const [count, setCount] = useState(0)
  const [queue] = useState(() => new ImageQueue())
  const [failures] = useState(() => new Set<() => void>())
  const context = useMemo(() => ({
    queue,
    sizes: isPending ? null : data?.thumbnail_sizes,
    register(retry: () => void) {
      failures.add(retry)
      setCount(failures.size)
      return () => {
        failures.delete(retry)
        setCount(failures.size)
      }
    },
  }), [queue, failures, data?.thumbnail_sizes, isPending])
  return { context, count, retryAll: () => failures.forEach((retry) => retry()) }
}

export const CardImageContext = createContext<ReturnType<typeof useCardImages>['context'] | null>(null)
