import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { decodeRules, encodeRules } from '@/lib/rows-url'

import type { Node } from '@/lib/rows-schema'

const URL_PARAM = 'rows'

export interface RowsViewConfig {
  rules: Node[]
  /// Non-null when the URL contained a `rows=` param that couldn't be
  /// decompressed or didn't pass schema validation. The Rows page surfaces
  /// this so a corrupted shared link doesn't silently look "empty".
  decodeError: ReturnType<typeof decodeRules>['decodeError']
  setRules: (next: Node[]) => void
  clear: () => void
  /// True when the URL currently carries a `rows=` param.
  hasUrlConfig: boolean
}

export function useRowsViewConfig(): RowsViewConfig {
  const [searchParams, setSearchParams] = useSearchParams()
  const raw = searchParams.get(URL_PARAM)

  const { rules, decodeError } = useMemo(() => decodeRules(raw), [raw])

  const setRules = useCallback(
    (next: Node[]) => {
      const encoded = encodeRules(next)
      setSearchParams(
        (sp) => {
          const params = new URLSearchParams(sp)
          if (next.length === 0) {
            params.delete(URL_PARAM)
          } else {
            params.set(URL_PARAM, encoded)
          }
          return params
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const clear = useCallback(() => {
    setSearchParams(
      (sp) => {
        const params = new URLSearchParams(sp)
        params.delete(URL_PARAM)
        return params
      },
      { replace: true },
    )
  }, [setSearchParams])

  return {
    rules,
    decodeError,
    setRules,
    clear,
    hasUrlConfig: raw !== null && raw !== '',
  }
}
