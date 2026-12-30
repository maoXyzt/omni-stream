import { useEffect, useState } from 'react'
import { parseViews, serializeViews, viewsKey, type SavedView } from '@/lib/view-presets'

function read() {
  try {
    const raw = localStorage.getItem(viewsKey)
    return { raw, views: parseViews(raw), error: '' }
  } catch {
    return { raw: null, views: [], error: 'Could not read saved views in this browser.' }
  }
}

export function useViewPresets() {
  const [{ views, error, raw }, setLibrary] = useState(read)
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!event.key || event.key === viewsKey) setLibrary(read())
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])

  function write(next: SavedView[]) {
    try {
      if (localStorage.getItem(viewsKey) !== raw) {
        const latest = read()
        setLibrary({ ...latest, error: latest.error || 'Views changed in another tab. Check the list and try again.' })
        return false
      }
      const serialized = serializeViews(next)
      localStorage.setItem(viewsKey, serialized)
      setLibrary({ raw: serialized, views: next, error: '' })
      return true
    } catch {
      setLibrary({ raw, views, error: 'Could not save changes. Check browser storage permissions and space.' })
      return false
    }
  }
  return { views, error, write }
}
