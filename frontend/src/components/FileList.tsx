import { LanguagePicker } from './LanguagePicker'
import { uiLabel, useTr, translate } from '@/i18n'
import {galleryName,galleryParams} from '@/lib/file-gallery'
import { datasetRoute } from '@/lib/route-path'
import { DirectorySearch } from './DirectorySearch'
import { downloadManifest } from '@/lib/file-export'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type {
  PointerEvent as ReactPointerEvent,
  UIEvent as ReactUIEvent,
} from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronsUpDown,
  Copy,
  Keyboard,
  Eye,
  EyeOff,
  FilePlus,
  FolderPlus,
  FolderTree,
  ListFilter,
  KeyRound,
  Loader2,
  LogOut,
  Ellipsis,
  PanelLeft,
  PanelLeftClose,
  RotateCw,
  Search,
  Share2,
  Upload,
  X,
} from 'lucide-react'

import { ApiError, getStoredToken, setStoredToken } from '@/api/client'
import { cachedRelease, hasUpdate, latestRelease, REPO_URL } from '@/api/releases'
import { statFile } from '@/api/storage'
import { useDirectoryPages } from '@/hooks/use-directory-pages'
import {
  canShowInlinePreview,
  getBrowseScrollTarget,
  getFileListEmptyState,
  INLINE_PREVIEW_RESERVED_WIDTH,
  saveScrollPosition,
  type FileListEmptyState as EmptyStateKind,
} from '@/lib/file-list-ux'
import { basenameOf } from '@/lib/path'
import {
  getRovingKey,
  getRovingEntryAction,
  getRovingStep,
  getRovingTabStopKey,
  shouldEnterRovingRing,
  type RovingDirection,
} from '@/lib/roving-navigation'
import { isMultiBucketS3 } from '@/lib/storage-display'
import { resolveStorageUri } from '@/lib/resolve-uri'
import { encodePathSegments, getSidebarEntryRoute } from '@/lib/route-path'
import {
  useServerInfo,
  useStorages,
} from '@/hooks/use-storage'
import {
  getKeyboardResizeWidth,
  useResizableWidth,
} from '@/hooks/use-resizable-width'
import { useSidebarCollapsed } from '@/hooks/use-sidebar-collapsed'
import { useSortDir, useSortField } from '@/hooks/use-sort-dir'
import { useGridFit } from '@/hooks/use-grid-fit'
import { useLocalStorage } from '@/hooks/use-local-storage'
import { useViewMode, type ViewMode } from '@/hooks/use-view-mode'
import { cn } from '@/lib/utils'
import { gridSizes, resolveViewMode, validateGridLayout, type GridLayout, validateGridSize, validateTypeViews, type GridSize } from '@/lib/grid-layout'
import { formatBytes, formatTime } from '@/lib/format'
import { headerSortDirection } from '@/lib/sort-field'
import { sortEntriesBy } from '@/lib/sort'
import { BatchActionBar } from '@/components/BatchActionBar'
import { ShortcutHelpDialog } from '@/components/ShortcutHelpDialog'
import { EntryContextMenu } from '@/components/EntryContextMenu'
import { EntryIcon } from '@/components/EntryIcon'
import { NewFileDialog } from '@/components/NewFileDialog'
import { NewFolderDialog } from '@/components/NewFolderDialog'
import { UploadDialog } from '@/components/UploadDialog'
import { DirectoryPager, FilterPageActions } from './DirectoryPager'
import { FileGrid, GridSkeleton } from '@/components/FileGrid'
import { PathBreadcrumb } from '@/components/PathBreadcrumb'
import { PathNavigator } from '@/components/PathNavigator'
import { PreviewModal } from '@/components/PreviewModal'
import { lanceRoute } from '@/lib/lance-source'
import { BrowseAsCardsButton } from '@/components/preview/BrowseAsCardsButton'
import { PreviewFrame } from './PreviewFrame'
import { Sidebar } from '@/components/Sidebar'
import {
  colorForKey,
  dirVisual,
  iconForKey,
  previewableKind,
  typeLabelForEntry,
} from '@/components/preview/registry'
import { StorageSwitcher } from '@/components/StorageSwitcher'
import { TokenPrompt } from '@/components/TokenPrompt'
import { ViewToggle } from '@/components/ViewToggle'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useGlobalShortcut } from '@/hooks/use-global-shortcut'
import { useRecents } from '@/hooks/use-recents'
import { useSelection } from '@/hooks/use-selection'
import { useCommandItems } from '@/hooks/use-command-items'
import { CommandPalette } from '@/components/CommandPalette'
import { InvisiblePathLabel } from '@/components/InvisiblePathLabel'
import type { FileEntry, StorageEntryRef } from '@/types/storage'

const PREVIEW_PARAM = 'preview'
const PAGE_PARAM = 'page'
const VIEW_PARAM = 'view'

function validateBooleanPreference(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null
}

// Lazy-loaded so `marked` + `dompurify` stay out of the main bundle.
const ReadmePanel = lazy(() => import('./preview/ReadmePanel'))

function isValidViewMode(v: string | null): v is ViewMode {
  return v === 'list' || v === 'grid'
}

// Inline GitHub mark. `lucide-react` is brand-neutral so the official octocat
// isn't shipped there; this is the standard 16x16 path from GitHub's own
// invertocat asset, recoloured via `currentColor` so it inherits the button's
// foreground.
function GithubIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  )
}

const FileGallery = lazy(() => import('./FileGallery'))

export function FileList() {
  const tr = useTr()
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const navigationType = useNavigationType()
  const params = useParams()
  const [searchParams, setSearchParams] = useSearchParams()

  const storageName = params.storage ?? ''
  // React Router exposes the catch-all match under the `*` key. Normalize so
  // every non-empty prefix ends with `/` to match the backend's directory
  // convention (e.g. `videos/` not `videos`).
  const rawSplat = params['*'] ?? ''
  const prefix = useMemo(() => normalizePrefix(rawSplat), [rawSplat])
  const parentInfo = useMemo(() => parentOf(prefix), [prefix])

  const storagesQuery = useStorages()
  const serverInfo = useServerInfo()
  const version = serverInfo.data?.version
  const release = useQuery({
    queryKey: ['github', 'latest-release'],
    initialData: cachedRelease,
    queryFn: ({ signal }) => latestRelease(signal),
    enabled: !!version,
    // Auth changes invalidate storage queries. Don't recheck GitHub with them.
    staleTime: 'static',
    retryOnMount: false,
    refetchOnReconnect: false,
    networkMode: 'always',
    retry: false,
  })
  const checkFailed = !release.isFetching && (release.isError || release.data === null)
  const update = version && release.data && hasUpdate(version, release.data) ? release.data : null
  // Proactive token entry. Reads stay public in the default gated mode, so a
  // user with no token never hits a read 401 — this lets them enter the token
  // up front (e.g. before running a write) instead of waiting to be prompted.
  const [showTokenPrompt, setShowTokenPrompt] = useState(false)
  // Toggles the "New file" creation dialog (only shown for writeable storages).
  const [showNewFile, setShowNewFile] = useState(false)
  // Toggles the "New folder" creation dialog (only shown for writeable storages).
  const [showNewFolder, setShowNewFolder] = useState(false)
  // Toggles the upload dialog (only shown for writeable storages).
  const [showUpload, setShowUpload] = useState(false)
  const activeStorage = useMemo(
    () => storagesQuery.data?.storages.find((s) => s.name === storageName),
    [storagesQuery.data, storageName],
  )
  // A storage opted into writes, with the server's write gate on. Gates the
  // "New file" entry point (and, downstream, the row context-menu actions).
  const canWrite = Boolean(
    storageName && activeStorage?.writeable && serverInfo.data?.write_enabled,
  )
  // True only when this storage hands out raw buckets at the root (S3
  // multi-bucket mode). Threaded into the list / grid / sidebar so entry
  // icons at the bucket level read as buckets, not folders.
  const multiBucket = isMultiBucketS3(activeStorage)
  const inBucketRoot = multiBucket && prefix === ''

  // For S3 storages configured in multi-bucket mode (`s3.bucket` omitted in
  // the server config → backend reports `bucket: null`), the URL's first
  // path segment IS the bucket name. Surface it to the navbar switcher so it
  // can render "current bucket" instead of just an opaque "*".
  const currentBucket = useMemo<string | null>(() => {
    if (!multiBucket) return null
    const first = prefix.split('/')[0]
    return first || null
  }, [multiBucket, prefix])
  const [typeFilter, setTypeFilter] = useState('')
  const { value: views, set: setTypeViews } = useLocalStorage<Record<string, ViewMode>>({
    key: 'omni-stream:type-views',
    version: 1,
    defaultValue: {},
    validate: validateTypeViews,
    keepOnWriteError: true,
  })
  const gridLayout = useLocalStorage<GridLayout>({
    key: 'omni-stream:grid-layout',
    version: 1,
    defaultValue: 'auto',
    validate: validateGridLayout,
    keepOnWriteError: true,
  })
  const gridSize = useLocalStorage<GridSize>({
    key: 'omni-stream:grid-size',
    version: 1,
    defaultValue: 'Medium',
    validate: validateGridSize,
    keepOnWriteError: true,
  })
  const [storedViewMode, setStoredViewMode] = useViewMode()
  const invisiblePathPreference = useLocalStorage<boolean>({
    key: 'omni-stream:show-invisible-path-chars',
    version: 1,
    defaultValue: false,
    validate: validateBooleanPreference,
  })
  const showInvisiblePathChars = invisiblePathPreference.value
  const urlViewParam = searchParams.get(VIEW_PARAM)
  // Ref keeps the latest urlViewParam without closing over it in callbacks,
  // so goToPath / goToPathOrFile / switchStorage don't rebuild on view toggle.
  const urlViewParamRef = useRef(urlViewParam)
  useEffect(() => {
    urlViewParamRef.current = urlViewParam
  }, [urlViewParam])
  const baseView = isValidViewMode(urlViewParam) ? urlViewParam : storedViewMode
  // Type filters are local to this page. Clearing one restores the shared URL's view.
  const viewMode = resolveViewMode(baseView, typeFilter, views)
  const setViewMode = useCallback(
    (next: ViewMode) => {
      if (typeFilter) {
        setTypeViews({ ...views, [typeFilter]: next })
        return
      }
      setStoredViewMode(next)
      setSearchParams(
        (prev) => {
          const nextParams = new URLSearchParams(prev)
          nextParams.set(VIEW_PARAM, next)
          return nextParams
        },
        { replace: true },
      )
    },
    [setStoredViewMode, setSearchParams, typeFilter, views, setTypeViews],
  )
  // When a shared URL carries ?view=, sync that preference back to localStorage
  // so subsequent visits without the param remember the user's choice.
  useEffect(() => {
    if (isValidViewMode(urlViewParam) && urlViewParam !== storedViewMode) {
      setStoredViewMode(urlViewParam)
    }
  }, [urlViewParam, storedViewMode, setStoredViewMode])
  const [gridFit, setGridFit] = useGridFit()
  const [sortDir, setSortDir] = useSortDir()
  const [sortField, setSortField] = useSortField()
  const { record: recordRecent } = useRecents()
  const [sidebarCollapsed, setSidebarCollapsed] = useSidebarCollapsed()
  // Folder-tree sidebar. Min keeps short folder names readable; max prevents
  // it from eating the main pane on narrower viewports.
  const sidebarResize = useResizableWidth({
    key: 'sidebar',
    defaultPx: 256,
    minPx: 180,
    maxPx: 480,
  })
  const pageParam = Number(searchParams.get(PAGE_PARAM))
  const currentPage = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1
  const gotoPage = useCallback(
    (target: number) => {
      const safe = Math.max(1, Math.floor(target))
      setSearchParams(
        (sp) => {
          if (safe === 1) sp.delete(PAGE_PARAM)
          else sp.set(PAGE_PARAM, String(safe))
          return sp
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const { directoryKey, listQuery, walking, totalPages, hasNext, refresh } =
    useDirectoryPages(storageName, prefix, currentPage, gotoPage)
  const isAuthError =
    (listQuery.isError &&
      listQuery.error instanceof ApiError &&
      listQuery.error.status === 401) ||
    (storagesQuery.isError &&
      storagesQuery.error instanceof ApiError &&
      storagesQuery.error.status === 401)
  const mainRef = useRef<HTMLElement>(null)
  const [mainContentWidth, setMainContentWidth] = useState<number | null>(null)

  useLayoutEffect(() => {
    const main = mainRef.current
    if (!main) return

    const styles = window.getComputedStyle(main)
    const paddingLeft = Number.parseFloat(styles.paddingLeft) || 0
    const paddingRight = Number.parseFloat(styles.paddingRight) || 0
    setMainContentWidth(
      main.clientWidth - paddingLeft - paddingRight,
    )

    const observer = new ResizeObserver(([entry]) => {
      setMainContentWidth(entry.contentRect.width)
    })
    observer.observe(main)
    return () => observer.disconnect()
  }, [isAuthError, storageName])

  // A directly-visited URL without a trailing slash is ambiguous —
  // `normalizePrefix` has already committed to listing it as a directory.
  // Let the listing outcome adjudicate:
  //  - non-empty → it IS a directory → replace-navigate to the canonical
  //    trailing-slash URL (search params preserved);
  //  - settled empty (or the backend errored — local fs rejects listing a
  //    file path, S3 just returns nothing) → stat the path once: a file
  //    redirects to its parent with the preview open (same end state as
  //    clicking it, mirroring goToPathOrFile), an empty-but-real directory
  //    just gets the canonical slash, and a failed stat leaves the page
  //    alone so the existing empty/error state stays visible.
  // `replace: true` everywhere keeps Back from bouncing through redirects;
  // `probedRef` caps the stat probe at one request per ambiguous path.
  const probedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!storageName || !rawSplat || rawSplat.endsWith('/')) return
    const canonical = () => {
      const qs = searchParams.toString()
      navigate(
        {
          pathname: `/s/${encodeURIComponent(storageName)}/${encodePathSegments(prefix)}`,
          search: qs ? `?${qs}` : '',
        },
        { replace: true },
      )
    }
    if (
      listQuery.data &&
      (listQuery.data.entries.length > 0 || listQuery.data.next_token)
    ) {
      canonical()
      return
    }
    // An auth failure is not evidence about the path — and probing through
    // it would permanently occupy probedRef, so the probe would never rerun
    // after the user supplies a token and the listing settles for real.
    const isAuthError =
      listQuery.isError &&
      listQuery.error instanceof ApiError &&
      listQuery.error.isUnauthorized
    const settledEmpty =
      (listQuery.isError && !isAuthError) ||
      (listQuery.data &&
        listQuery.data.entries.length === 0 &&
        !listQuery.data.next_token)
    if (!settledEmpty || currentPage !== 1) return
    const candidate = prefix.replace(/\/$/, '')
    if (!candidate || probedRef.current === candidate) return
    probedRef.current = candidate
    let cancelled = false
    statFile(candidate, storageName || undefined)
      .then((meta) => {
        if (cancelled) return
        if (meta.is_dir) {
          canonical()
          return
        }
        const slash = candidate.lastIndexOf('/')
        const parent = slash >= 0 ? candidate.slice(0, slash + 1) : ''
        const base = slash >= 0 ? candidate.slice(slash + 1) : candidate
        // Carry the visitor's query params along, minus the page cursor —
        // it indexed the bogus directory interpretation of the file path.
        const sp = new URLSearchParams(searchParams)
        sp.set(PREVIEW_PARAM, base)
        sp.delete(PAGE_PARAM)
        navigate(
          {
            pathname: `/s/${encodeURIComponent(storageName)}/${encodePathSegments(parent)}`,
            search: `?${sp.toString()}`,
          },
          { replace: true },
        )
      })
      .catch((err: unknown) => {
        // A 404 settles it — the path doesn't exist, keep the current view
        // for good. Anything else (network blip, 5xx, auth) is transient:
        // release the ref so the next listing settle can probe again.
        if (!(err instanceof ApiError && err.status === 404)) {
          probedRef.current = null
        }
      })
    return () => {
      cancelled = true
    }
  }, [
    rawSplat,
    prefix,
    storageName,
    listQuery.data,
    listQuery.isError,
    listQuery.error,
    currentPage,
    searchParams,
    navigate,
  ])
  // Client-side filters, scoped to the current page only. Filters reset on
  // prefix change (entering a new directory wants a fresh view); they
  // persist across pagination within the same prefix.
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [nameFilter, setNameFilter] = useState('')
  useEffect(() => {
    setNameFilter('')
    setTypeFilter('')
  }, [prefix])

  const inLanceDataset = previewableKind(prefix, serverInfo.data?.lance_enabled) === 'lance'
  const galleryOpen = searchParams.has('gallery')
  function startGallery(first:string,second?:string) {
    setSearchParams(prev => {
      const next = galleryParams(prev,first,second)
      next.delete(PREVIEW_PARAM)
      return next
    })
  }
  const previewName = galleryOpen ? null : searchParams.get(PREVIEW_PARAM)
  const previewState = useMemo(() => {
    if (!previewName) return null
    // "." previews the open dataset alongside its own directory listing.
    if (previewName === '.' && !inLanceDataset) return null
    const key = previewName === '.' ? prefix : prefix + previewName
    const kind = previewableKind(key, serverInfo.data?.lance_enabled)
    if (!kind) return null
    const size = listQuery.data?.entries.find((entry) => entry.key === key)?.size
    return { key, kind, size }
  }, [inLanceDataset, listQuery.data, previewName, prefix, serverInfo.data?.lance_enabled])

  // Look up the entry currently being previewed so we can pass its
  // last_modified into the previewer as a cache buster. Falls back to null
  // when the listing hasn't loaded yet, or when the user shared a URL to a
  // file that's no longer present.
  const previewVersion = useMemo(() => {
    if (!previewState || !listQuery.data) return null
    return (
      listQuery.data.entries.find((e) => e.key === previewState.key)
        ?.last_modified ?? null
    )
  }, [previewState, listQuery.data])

  const showListSkeleton = listQuery.isPending || walking

  // Ignore directory jumps fired within this window after a previous one.
  // Cached + `keepPreviousData` listings can re-render the row layout almost
  // instantly after a click, so the second tick of a double-click lands on a
  // new folder at the same screen position — the user sees one click descend
  // two levels. Throttling at `goToPath` (rather than inside the row click
  // handler) covers the file list, sidebar, and breadcrumb in one place.
  const lastDirNavRef = useRef(0)
  const goToPath = useCallback(
    (nextPrefix: string) => {
      const now = performance.now()
      if (now - lastDirNavRef.current < 300) return
      lastDirNavRef.current = now
      const clean = normalizePrefix(nextPrefix)
      const trail = clean ? encodePathSegments(clean) : ''
      navigate({
        pathname: `/s/${encodeURIComponent(storageName)}/${trail}`,
        search: isValidViewMode(urlViewParamRef.current)
          ? `?${VIEW_PARAM}=${urlViewParamRef.current}`
          : '',
      })
      // Record folder visit in recents — only settled navigations (not every
      // keystroke in PathNavigator). Root (empty prefix) is intentionally
      // included as a valid recent so users can jump back to a storage root.
      if (storageName) recordRecent(storageName, clean, 'folder')
    },
    [navigate, storageName, recordRecent],
  )

  // "Go to path" target may be a file rather than a directory. `goToPath`
  // (used by row clicks / breadcrumb / sidebar) always treats its input as a
  // directory and stays synchronous; this wrapper is only wired to
  // `PathNavigator`, where the pasted value is ambiguous. We first resolve a
  // full `s3://bucket/key` URI down to a path relative to the active storage
  // (rejected with a toast when it belongs elsewhere). Then an explicit
  // trailing slash (or empty input) means "directory" and skips the stat
  // round-trip; otherwise we stat to disambiguate, and for a file we jump to
  // its parent directory with the file's preview open — same end state as
  // clicking it.
  //
  // Returns `false` when the input couldn't be acted on and the user should
  // fix it in place (invalid/foreign URI, or a 401/403/5xx from stat), so
  // `PathNavigator` keeps its dialog open; `true` once we've navigated.
  const goToPathOrFile = useCallback(
    async (input: string, target = activeStorage): Promise<boolean> => {
      const resolved = resolveStorageUri(input, target)
      if (!resolved.ok) {
        toast.error(resolved.reason)
        return false
      }
      const destination = target?.name ?? storageName
      function openFolder(key:string) {
        if (destination === storageName) return goToPath(key)
        const {pathname,search} = getSidebarEntryRoute({storage:destination,key,type:'folder'}, urlViewParamRef.current ?? undefined)
        navigate({pathname,search})
        recordRecent(destination,normalizePrefix(key),'folder')
      }
      const trimmed = resolved.path.replace(/^\/+/, '')
      if (!trimmed || trimmed.endsWith('/')) {
        openFolder(trimmed)
        return true
      }
      let meta
      try {
        meta = await statFile(trimmed, destination || undefined)
      } catch (err) {
        // A 404 (path doesn't exist) or a non-API error (network failure)
        // falls back to directory navigation, so the listing surfaces its
        // existing not-found/error state — the behavior before file paths were
        // supported. Other API errors (401/403/5xx) are reported directly:
        // falling back would misframe an auth/server problem as "directory not
        // found".
        if (err instanceof ApiError && err.status !== 404) {
          toast.error(`${err.status} — ${err.message}`)
          return false
        }
        openFolder(trimmed)
        return true
      }
      if (meta.is_dir) {
        openFolder(trimmed)
        return true
      }
      const slash = trimmed.lastIndexOf('/')
      const parent = slash >= 0 ? trimmed.slice(0, slash + 1) : ''
      const base = slash >= 0 ? trimmed.slice(slash + 1) : trimmed
      const sp = new URLSearchParams()
      sp.set(PREVIEW_PARAM, base)
      if (isValidViewMode(urlViewParamRef.current)) {
        sp.set(VIEW_PARAM, urlViewParamRef.current)
      }
      navigate({
        pathname: `/s/${encodeURIComponent(destination)}/${encodePathSegments(parent)}`,
        search: `?${sp.toString()}`,
      })
      return true
    },
    [goToPath, navigate, storageName, activeStorage, recordRecent],
  )

  const goToSidebarEntry = useCallback(
    (entry: StorageEntryRef) => {
      const view = isValidViewMode(urlViewParamRef.current)
        ? urlViewParamRef.current
        : undefined
      const target = getSidebarEntryRoute(entry, view)

      navigate({ pathname: target.pathname, search: target.search })
      recordRecent(entry.storage, target.cleanKey, entry.type)
    },
    [navigate, recordRecent],
  )

  const switchStorage = useCallback(
    (name: string) => {
      if (name === storageName) return
      const vp = urlViewParamRef.current
      navigate({
        pathname: `/s/${encodeURIComponent(name)}/`,
        search: isValidViewMode(vp) ? `?${VIEW_PARAM}=${vp}` : '',
      })
      // Record the storage root as a folder visit.
      recordRecent(name, '', 'folder')
    },
    [navigate, storageName, recordRecent],
  )

  const openPreview = useCallback(
    (entry: FileEntry) => {
      const rel = stripPrefix(entry.key, prefix)
      setSearchParams(
        (sp) => {
          const next = new URLSearchParams(sp)
          next.set(PREVIEW_PARAM, rel)
          return next
        },
        { replace: false },
      )
      // Record file visit in recents so the sidebar Recent section can surface it.
      if (storageName && !entry.is_dir) {
        recordRecent(storageName, entry.key, 'file')
      }
    },
    [prefix, setSearchParams, storageName, recordRecent],
  )

  const closePreview = useCallback(() => {
    setSearchParams(
      (sp) => {
        const next = new URLSearchParams(sp)
        next.delete(PREVIEW_PARAM)
        return next
      },
      { replace: false },
    )
  }, [setSearchParams])

  const sortedEntries = useMemo(
    () =>
      listQuery.data
        ? sortEntriesBy(listQuery.data.entries, sortField, sortDir)
        : [],
    [listQuery.data, sortField, sortDir],
  )

  const filteredEntries = useMemo(() => {
    const q = nameFilter.trim().toLowerCase()
    if (!q && !typeFilter) return sortedEntries
    return sortedEntries.filter((e) => {
      if (q) {
        const name = displayName(e.key, prefix).toLowerCase()
        if (!name.includes(q)) return false
      }
      if (
        typeFilter &&
        typeLabelForEntry(e.key, e.is_dir, e.is_dir && inBucketRoot) !==
          typeFilter
      ) {
        return false
      }
      return true
    })
  }, [sortedEntries, nameFilter, typeFilter, prefix, inBucketRoot])
  const emptyState = getFileListEmptyState(
    sortedEntries.length,
    filteredEntries.length,
  )

  // ── Multi-select ──────────────────────────────────────────────────────────
  const selection = useSelection()

  const fileEntries = filteredEntries.filter((e) => !e.is_dir)
  const allChecked =
    fileEntries.length > 0 &&
    fileEntries.every((e) => selection.isSelected(e.key))
  const someChecked =
    !allChecked && fileEntries.some((e) => selection.isSelected(e.key))
  const headerChecked = allChecked
    ? true
    : someChecked
      ? 'indeterminate'
      : false

  // Clear the selection whenever the user navigates to a different directory,
  // switches storage, or flips to another page — selected keys from the old
  // page are meaningless in the new context.
  useEffect(() => {
    selection.clear()
    // `selection` itself is stable (referentially equal across renders), so
    // listing `selection.clear` avoids the exhaustive-deps warning without
    // pulling in the whole object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix, storageName, currentPage])

  // Stable callback forwarded to FileRow/GalleryRow/FileGrid so memoized
  // tiles don't invalidate when the selection set changes.
  const handleSelectionToggle = useCallback(
    (entry: FileEntry, shiftKey: boolean) => {
      if (entry.is_dir) return
      if (shiftKey) {
        const orderedKeys = filteredEntries
          .filter((e) => !e.is_dir)
          .map((e) => e.key)
        selection.toggleRange(entry.key, orderedKeys)
      } else {
        selection.toggle(entry.key)
      }
    },
    // filteredEntries changes when filter/sort changes, which is intentional:
    // the shift-click range is always computed against the current visible set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredEntries, selection.toggle, selection.toggleRange],
  )

  const handleSelectAll = useCallback(() => {
    selection.selectAll(
      filteredEntries.filter((e) => !e.is_dir).map((e) => e.key),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredEntries, selection.selectAll])

  // Types that actually appear in the current page — populated before
  // filtering so the dropdown stays stable as the user narrows down.
  const availableTypes = useMemo(() => {
    const set = new Set<string>()
    for (const e of sortedEntries) {
      set.add(typeLabelForEntry(e.key, e.is_dir, e.is_dir && inBucketRoot))
    }
    return Array.from(set).sort()
  }, [sortedEntries, inBucketRoot])

  const filtersActive = nameFilter !== '' || typeFilter !== ''
  const clearFilters = () => {
    setNameFilter('')
    setTypeFilter('')
  }

  // ── README auto-detection ──────────────────────────────────────────────────
  // Fast path: scan the current page's entries (zero extra requests).
  const readmeFromPage = useMemo(() => {
    if (!listQuery.data) return null
    return (
      listQuery.data.entries.find(
        (e) => !e.is_dir && /^readme\.(md|markdown)$/i.test(basenameOf(e.key)),
      ) ?? null
    )
  }, [listQuery.data])

  // Slow path: when the directory spans multiple pages and README isn't on
  // the current page, probe via a single stat call so we still show it.
  // `isMultiPage` is true when more pages exist or we're already past page 1.
  const isMultiPage = hasNext || currentPage > 1

  const readmeProbe = useQuery({
    queryKey: ['readme-probe', storageName, prefix],
    enabled: previewState === null && !filtersActive && !readmeFromPage && isMultiPage && !showListSkeleton,
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<FileEntry | null> => {
      // Try the two most common README naming conventions in order. Using two
      // stat calls avoids enumerating all case variants while still covering
      // case-sensitive filesystems and S3 where `readme.md` is common.
      for (const name of ['README.md', 'readme.md']) {
        try {
          const meta = await statFile(prefix + name, storageName || undefined)
          if (meta.is_dir) continue
          return {
            key: meta.path,
            last_modified: meta.last_modified,
            is_dir: false,
            size: meta.size,
            is_symlink: false,
          }
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) continue
          // Any non-404 error (transient 5xx, auth, network) → give up silently.
          // A missing panel is better than a broken one.
          return null
        }
      }
      return null
    },
  })

  // The entry we'll pass to ReadmePanel — page hit wins over probe result.
  const readmeTarget = readmeFromPage ?? readmeProbe.data ?? null

  // Keyboard navigation only steps through the previewable subset of the
  // current page — pagination boundaries are deliberate stops since the next
  // page hasn't been fetched yet. Filters apply here too so arrow keys
  // skip over rows the user hid.
  const previewableEntries = useMemo(
    () => filteredEntries.filter((entry) => !entry.is_dir),
    [filteredEntries],
  )

  const previewIndex = useMemo(
    () => previewState ? previewableEntries.findIndex((entry) => entry.key === previewState.key) : -1,
    [previewState, previewableEntries],
  )
  const navigatePreview = useCallback(
    (dir: 'prev' | 'next') => {
      if (previewIndex < 0) return
      const nextIdx = dir === 'next' ? previewIndex + 1 : previewIndex - 1
      if (nextIdx < 0 || nextIdx >= previewableEntries.length) return
      openPreview(previewableEntries[nextIdx])
    },
    [previewIndex, previewableEntries, openPreview],
  )

  // Stable across re-renders so memoized `FileTile`s in the grid don't
  // invalidate their cache every time the user types in the filter or flips
  // sort direction.
  const handleEntry = useCallback(
    (entry: FileEntry) => {
      if (entry.is_dir) {
        goToPath(entry.key)
        return
      }
      // Every file is previewable — known types via their dedicated previewer,
      // unknown types via GenericPreview (icon + metadata + iframe fallback
      // for PDFs). The preview toolbar still exposes Open/Download for
      // formats the user'd rather just grab.
      openPreview(entry)
    },
    [goToPath, openPreview],
  )

  const splitResize = useResizableWidth({
    key: `gallery-file-list:${previewState?.kind ?? 'default'}`,
    fallbackKey: 'gallery-file-list',
    defaultPx: 420,
    minPx: 360,
    maxPx: 600,
  })
  // Split layout = list view with enough room for both panes. Measuring the
  // main content box accounts for the resizable folder sidebar; viewport
  // breakpoints do not.
  const inlineListMaxWidth =
    mainContentWidth === null
      ? splitResize.maxWidth
      : Math.max(
          splitResize.minWidth,
          Math.min(
            splitResize.maxWidth,
            mainContentWidth - INLINE_PREVIEW_RESERVED_WIDTH,
          ),
        )
  const inlineListWidth = Math.min(splitResize.width, inlineListMaxWidth)
  const splitView =
    viewMode === 'list' &&
    previewState !== null &&
    canShowInlinePreview(mainContentWidth, splitResize.minWidth)

  const [focusPreview, setFocusPreview] = useState(false)
  if (focusPreview && !splitView) setFocusPreview(false)

  // `?` help dialog state — mounted here so the shortcut is always active
  // while FileList is rendered.
  const [showHelp, setShowHelp] = useState(false)
  const [showCommandPalette, setShowCommandPalette] = useState(false)

  // ---------------------------------------------------------------------------
  // Global keyboard shortcuts (via the shared single-listener registry).
  // Previously four separate `window.addEventListener('keydown', …)` calls —
  // now consolidated to eliminate duplicated input-guard code and ensure there
  // is exactly one window listener for the whole app.
  // ---------------------------------------------------------------------------

  // `?` — open shortcut help (not '/' to avoid conflict with future search)
  useGlobalShortcut('?', () => setShowHelp((v) => !v), {active: !galleryOpen})

  // Cmd+K — open command palette. `allowInEditable` so it works even when the
  // filter input or other text fields have focus (modifier combos don't
  // conflict with text entry).
  useGlobalShortcut(
    'mod+k',
    (e) => { e.preventDefault(); setShowCommandPalette((v) => !v) },
    { allowInEditable: true, active: !galleryOpen },
  )

  // Split-view arrow keys — navigate prev/next file. Active only while the
  // inline split preview is open (modal handles its own nav).
  useGlobalShortcut(
    'arrowdown',
    (e) => { e.preventDefault(); navigatePreview('next') },
    { active: splitView, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowright',
    (e) => { e.preventDefault(); navigatePreview('next') },
    { active: splitView, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowup',
    (e) => { e.preventDefault(); navigatePreview('prev') },
    { active: splitView, includeMedia: true },
  )
  useGlobalShortcut(
    'arrowleft',
    (e) => { e.preventDefault(); navigatePreview('prev') },
    { active: splitView, includeMedia: true },
  )

  // Escape restores the panes before closing the preview.
  useGlobalShortcut(
    'escape',
    (e) => {
      e.preventDefault()
      if (focusPreview) setFocusPreview(false)
      else closePreview()
    },
    { active: splitView },
  )

  // Backspace — go up one directory. No-op at storage root. Skipped when a
  // preview is open (Esc-to-close takes priority) or when modifier keys are
  // held (browser Back / Forward should work normally).
  useGlobalShortcut(
    'backspace',
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (previewState || galleryOpen) return
      if (!parentInfo) return
      e.preventDefault()
      goToPath(parentInfo.parent)
    },
  )

  // Only the file viewport scrolls, so location and listing controls remain
  // available in both the regular and split layouts.
  const browseViewportRef = useRef<HTMLDivElement>(null)
  const pageKey = `${directoryKey}\0${currentPage}`
  const previousBrowseStateRef = useRef({
    directoryKey,
    pageKey,
    splitView,
    locationKey: location.key,
  })
  const scrollPositionsRef = useRef(new Map<string, number>())
  const pendingScrollTopRef = useRef<number | null>(null)
  const [scrolled, setScrolled] = useState(false)

  useLayoutEffect(() => {
    const currentLocationKey = location.key
    const previous = previousBrowseStateRef.current
    const directoryChanged = previous.directoryKey !== directoryKey
    const pageChanged = previous.pageKey !== pageKey
    const splitViewChanged = previous.splitView !== splitView
    const container = browseViewportRef.current
    const scrollPositions = scrollPositionsRef.current
    const scrollTop = getBrowseScrollTarget({
      pageChanged,
      splitViewChanged,
      historyNavigation: navigationType === 'POP',
      savedScrollTop: scrollPositions.get(currentLocationKey),
      previousScrollTop: scrollPositions.get(previous.locationKey),
    })

    if (scrollTop === null) {
      if (container) {
        saveScrollPosition(
          scrollPositions,
          currentLocationKey,
          container.scrollTop,
        )
      }
    } else {
      pendingScrollTopRef.current = scrollTop
      if (container) container.scrollTop = scrollTop
      setScrolled(scrollTop > 100)
      if (directoryChanged) mainRef.current?.focus({ preventScroll: true })
    }
    previousBrowseStateRef.current = {
      directoryKey,
      pageKey,
      splitView,
      locationKey: currentLocationKey,
    }
  }, [directoryKey, location.key, navigationType, pageKey, splitView])

  useLayoutEffect(() => {
    if (showListSkeleton) return
    const scrollTop = pendingScrollTopRef.current
    const container = browseViewportRef.current
    if (scrollTop === null || !container) return
    container.scrollTop = scrollTop
    pendingScrollTopRef.current = null
  }, [pageKey, showListSkeleton, splitView])

  useLayoutEffect(() => {
    const container = mainRef.current
    if (!container) return
    const targetKey = getRovingTabStopKey(
      filteredEntries.map((entry) => entry.key),
      getRovingKey(document.activeElement),
    )
    container.querySelectorAll<HTMLElement>('[data-roving-key]').forEach((entry) => {
      entry.tabIndex = getRovingKey(entry) === targetKey ? 0 : -1
    })
  }, [filteredEntries, viewMode])

  const handleBrowseScroll = useCallback((event: ReactUIEvent<HTMLElement>) => {
    const { scrollTop } = event.currentTarget
    setScrolled(scrollTop > 100)
    saveScrollPosition(scrollPositionsRef.current, location.key, scrollTop)
  }, [location.key])
  const scrollToTop = useCallback(() => {
    pendingScrollTopRef.current = 0
    browseViewportRef.current?.scrollTo({
      top: 0,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth',
    })
  }, [])

  // ---------------------------------------------------------------------------
  // Browsing-state arrow-key roving navigation (B3).
  //
  // Only active when previewState === null (pure browsing, no split or modal
  // preview). The split-view arrow handlers above guard on `splitView`, so the
  // two sets are mutually exclusive — no double-dispatch possible.
  //
  // Focus-driven, no state: current position is read from document.activeElement
  // via the `data-roving-key` attribute on tile buttons (grid) and table rows
  // (list). FileTile is React.memo'd — we never pass a `focused` prop; only a
  // stable `data-roving-key` derived from entry.key (memo-safe).
  // ---------------------------------------------------------------------------

  const moveRovingFocus = useCallback(
    (dir: RovingDirection): boolean => {
      const container = mainRef.current
      if (!container) return false

      const active = document.activeElement
      const curKey = getRovingKey(active)
      let idx = curKey
        ? filteredEntries.findIndex((e) => e.key === curKey)
        : -1

      if (idx === -1) {
        // Focus not on a roving entry. Only enter the roving ring when focus is
        // on the page body / nothing or already belongs to a roving entry, not
        // when it sits on a toolbar button, filter field, or other control.
        if (!shouldEnterRovingRing(active, document.body)) return false
        if (getRovingStep(viewMode, dir, 1) === null) return false
        idx = 0
      } else {
        // Grid: derive column count from the auto-fill computed style so the
        // up/down step is always exact even as the viewport resizes.
        const gridEl = container.querySelector('[data-roving-grid]')
        const cols = gridEl
          ? getComputedStyle(gridEl).gridTemplateColumns.trim().split(/\s+/).length
          : 1
        const step = getRovingStep(viewMode, dir, cols)
        if (step === null) return false
        idx = Math.max(0, Math.min(filteredEntries.length - 1, idx + step))
      }

      const target = filteredEntries[idx]
      if (!target) return false
      const el = container.querySelector(
        `[data-roving-key="${CSS.escape(target.key)}"]`,
      )
      if (!(el instanceof HTMLElement)) return false
      if (active instanceof HTMLElement && getRovingKey(active) !== null) {
        active.tabIndex = -1
      }
      el.tabIndex = 0
      el.focus({ preventScroll: true })
      el.scrollIntoView({ block: 'nearest' })
      return true
    },
    [filteredEntries, mainRef, viewMode],
  )

  const handleRovingShortcut = useCallback(
    (e: KeyboardEvent, dir: RovingDirection) => {
      if (moveRovingFocus(dir)) e.preventDefault()
    },
    [moveRovingFocus],
  )

  useGlobalShortcut(
    'arrowdown',
    (e) => handleRovingShortcut(e, 'down'),
    { active: previewState === null && !galleryOpen },
  )
  useGlobalShortcut(
    'arrowright',
    (e) => handleRovingShortcut(e, 'right'),
    { active: previewState === null && !galleryOpen },
  )
  useGlobalShortcut(
    'arrowup',
    (e) => handleRovingShortcut(e, 'up'),
    { active: previewState === null && !galleryOpen },
  )
  useGlobalShortcut(
    'arrowleft',
    (e) => handleRovingShortcut(e, 'left'),
    { active: previewState === null && !galleryOpen },
  )

  // Cross-storage jump — used by the command palette for recents/favorites that
  // may belong to a different storage. Same-storage folders go via goToPath;
  // cross-storage targets construct the full route URL.
  const jumpTo = useCallback(
    (storage: string, key: string, type: 'folder' | 'file') => {
      if (type === 'folder') {
        if (storage === storageName) {
          goToPath(key)
        } else {
          const trail = key ? encodePathSegments(key.endsWith('/') ? key : `${key}/`) : ''
          navigate({
            pathname: `/s/${encodeURIComponent(storage)}/${trail}`,
            search: isValidViewMode(urlViewParamRef.current)
              ? `?${VIEW_PARAM}=${urlViewParamRef.current}`
              : '',
          })
        }
      } else {
        // File: navigate to its parent directory with the preview param set.
        const slash = key.lastIndexOf('/')
        const parent = slash >= 0 ? key.slice(0, slash + 1) : ''
        const base = slash >= 0 ? key.slice(slash + 1) : key
        const sp = new URLSearchParams()
        sp.set(PREVIEW_PARAM, base)
        if (isValidViewMode(urlViewParamRef.current)) {
          sp.set(VIEW_PARAM, urlViewParamRef.current)
        }
        navigate({
          pathname: `/s/${encodeURIComponent(storage)}/${encodePathSegments(parent)}`,
          search: `?${sp.toString()}`,
        })
      }
    },
    [storageName, goToPath, navigate],
  )

  // ── Command palette items ─────────────────────────────────────────────────
  const commandItems = useCommandItems({
    storageName,
    canWrite,
    viewMode,
    sortField,
    sortDir,
    // Use sortedEntries (not filteredEntries) so the palette's "On this page"
    // group searches across the full loaded page regardless of any active
    // name/type filter in FilterBar.
    entries: sortedEntries,
    goToPath,
    switchStorage,
    openPreview,
    jumpTo,
    setShowNewFile,
    setShowNewFolder,
    setShowUpload,
    setViewMode,
    setSortField,
    setSortDir,
    refresh,
    setShowHelp,
  })

  // Once we know the storages roster, validate the URL's storage name. If it
  // doesn't exist, bounce to the server's default rather than rendering a
  // perpetual 404 for a typo'd / removed backend.
  if (
    storagesQuery.data &&
    !storagesQuery.data.storages.some((s) => s.name === storageName)
  ) {
    return (
      <Navigate
        to={`/s/${encodeURIComponent(storagesQuery.data.default)}/`}
        replace
      />
    )
  }

  if (isAuthError) {
    return (
      <TokenPrompt
        onSubmit={() => {
          queryClient.invalidateQueries()
        }}
      />
    )
  }

  const previewProps = previewState && {
    fileKey: previewState.key,
    kind: previewState.kind,
    storage: storageName || undefined,
    size: previewState.size,
    version: previewVersion,
    position: previewIndex >= 0 ? `${previewIndex + 1} / ${previewableEntries.length}` : undefined,
    showInvisible: showInvisiblePathChars,
    onGallery: galleryName(previewName) ? () => startGallery(previewName!) : undefined,
    onClose: closePreview,
  }

  const hasToken = getStoredToken() !== null

  const emptyActions = {
    canWrite,
    onClearFilters: clearFilters,
    onNext: hasNext ? () => gotoPage(currentPage + 1) : undefined,
    onNewFolder: () => setShowNewFolder(true),
    onNewFile: () => setShowNewFile(true),
    onUpload: () => setShowUpload(true),
    onParent: parentInfo ? () => goToPath(parentInfo.parent) : undefined,
    onRefresh: refresh,
    refreshing: listQuery.isFetching,
  }

  const headerSort = viewMode === 'list' && !splitView && filteredEntries.length > 0
  const sortLabel = fileColumns.find(col => col.field === sortField)?.label ?? 'Name'
  const sortMenu = (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              aria-label={tr("Sort by {0}, {1}", tr(sortLabel), sortDir === 'asc' ? tr('Ascending') : tr('Descending'))}
              className={cn('h-8 gap-1', headerSort && '@3xl/file-list:hidden')}
            >
              <ChevronsUpDown className="size-3.5 text-muted-foreground @sm/file-list:hidden" />
              <span className={cn('text-xs capitalize', !headerSort && 'hidden @sm/file-list:inline')}>{tr(sortLabel)}</span>
              {sortDir === 'asc' ? (
                <ArrowUp className="size-3 text-muted-foreground" aria-hidden />
              ) : (
                <ArrowDown className="size-3 text-muted-foreground" aria-hidden />
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{tr("Sort listing")}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuLabel className="text-xs">{tr("Sort by")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={sortField}
          onValueChange={(v) => setSortField(v as typeof sortField)}
        >
          {fileColumns.map(({ field, label }) => (
            <DropdownMenuRadioItem key={field} value={field}>{tr(label)}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => setSortDir(sortDir === 'asc' ? 'desc' : 'asc')}
          className="gap-2"
        >
          {sortDir === 'asc' ? (
            <ArrowUp className="size-3.5" />
          ) : (
            <ArrowDown className="size-3.5" />
          )}
          {sortDir === 'asc' ? tr("Ascending") : tr("Descending")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const filterBar = sortedEntries.length > 0 && (
    <FilterBar
      inline={!splitView}
      nameValue={nameFilter}
      onNameChange={setNameFilter}
      typeValue={typeFilter}
      onTypeChange={setTypeFilter}
      availableTypes={availableTypes}
      filtersActive={filtersActive}
      onClear={clearFilters}
      shownCount={filteredEntries.length}
      totalCount={sortedEntries.length}
    />
  )
  const pager = (isMultiPage || listQuery.isPlaceholderData) && (
    <DirectoryPager
      key={directoryKey}
      page={currentPage}
      total={totalPages}
      count={filteredEntries.length}
      hasNext={hasNext}
      loading={listQuery.isFetching || walking}
      failed={listQuery.isError && !listQuery.data}
      onGoto={gotoPage}
    />
  )
  // Keep the first file in place when users select several entries.
  const listFooter = (
    <>
      {selection.size > 0 && storageName && (
        <BatchActionBar
          onCompare={(a,b)=>startGallery(stripPrefix(a.key,prefix),stripPrefix(b.key,prefix))}
          pageEntries={sortedEntries}
          selectedKeys={selection.selectedKeys}
          filteredEntries={filteredEntries}
          storage={storageName}
          prefix={prefix}
          canWrite={canWrite}
          onSelectAll={handleSelectAll}
          onClear={selection.clear}
        />
      )}
      {pager}
    </>
  )

  return (
    <div className="flex h-dvh w-full flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-background px-3 py-2 sm:gap-3 sm:px-5">
        <h1 className="shrink-0 text-lg font-semibold tracking-tight">
          OmniStream
          {serverInfo.data?.hostname && (
            <span className="ml-2 hidden max-w-[16vw] truncate align-middle text-sm font-normal tracking-normal text-muted-foreground lg:inline-block">
              {serverInfo.data.hostname}
            </span>
          )}
        </h1>
        {storagesQuery.data && (
          <StorageSwitcher
            className="min-w-0 max-sm:flex-1 sm:max-w-[32vw] xl:max-w-[38vw]"
            storages={storagesQuery.data.storages}
            active={storageName}
            onChange={switchStorage}
            currentBucket={currentBucket}
          />
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="ml-auto h-8 gap-2 text-muted-foreground md:w-[clamp(13rem,22vw,24rem)] xl:w-[min(32vw,24rem)] md:justify-start"
              aria-label={tr("Open quick open and commands")}
              aria-keyshortcuts="Meta+K Control+K"
              onClick={() => setShowCommandPalette(true)}
            >
              <Search className="size-4" />
              <span className="hidden md:inline">{tr("Quick open…")}</span>
              <Kbd
                variant="default"
                className="ml-auto hidden md:inline-flex"
              >
                ⌘/Ctrl K
              </Kbd>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{tr("Quick open & commands")}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button asChild variant="ghost" size="icon" className="hidden text-muted-foreground sm:inline-flex">
              <a href="/docs" target="_blank" rel="noopener noreferrer" aria-label={tr("Documentation")}>
                <BookOpen />
              </a>
            </Button>
          </TooltipTrigger>
          <TooltipContent>{tr("Documentation")}</TooltipContent>
        </Tooltip>
        <LanguagePicker />
      </header>

      <div className="flex min-h-0 flex-1">
        {storageName && !sidebarCollapsed && !focusPreview && (
          <>
            <aside
              style={{ width: sidebarResize.width }}
              className="hidden shrink-0 md:flex md:flex-col md:overflow-hidden md:bg-sidebar"
            >
              <Sidebar
                prefix={prefix}
                storageName={storageName}
                multiBucket={multiBucket}
                showInvisible={showInvisiblePathChars}
                onNavigate={goToPath}
                onNavigateEntry={goToSidebarEntry}
              />
            </aside>
            <ResizeHandle
              onPointerDown={sidebarResize.startResize}
              value={sidebarResize.width}
              min={sidebarResize.minWidth}
              max={sidebarResize.maxWidth}
              onResize={sidebarResize.resizeTo}
              onReset={() => sidebarResize.resizeTo(256)}
              ariaLabel={tr("Resize folder sidebar")}
              className="hidden md:block"
            />
          </>
        )}
        <main
          id="main-content"
          ref={mainRef}
          tabIndex={-1}
          className="@container/file-list flex w-full min-w-0 flex-col gap-2 overflow-hidden px-3 py-2 sm:px-4 sm:py-2.5"
        >
          <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {tr("Opened {0} in {1}", prefix || '/', storageName)}
          </span>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1 @4xl/file-list:min-w-44">
              {storageName && !focusPreview && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={sidebarCollapsed ? tr("Show sidebar") : tr("Hide sidebar")}
                      aria-pressed={!sidebarCollapsed}
                      onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                      className="hidden md:inline-flex"
                    >
                      {sidebarCollapsed ? (
                        <PanelLeft className="size-4" />
                      ) : (
                        <PanelLeftClose className="size-4" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {sidebarCollapsed ? tr("Show folder sidebar") : tr("Hide folder sidebar")}
                  </TooltipContent>
                </Tooltip>
              )}
              <PathBreadcrumb
                prefix={prefix}
                showInvisible={showInvisiblePathChars}
                onNavigate={goToPath}
              />
              <PathNavigator roster={storagesQuery.data?.storages} prefix={prefix} activeStorage={activeStorage} onNavigate={goToPathOrFile} />
              <DirectorySearch key={directoryKey} storage={storageName} prefix={prefix} s3={activeStorage?.type === 's3' && !inBucketRoot} initialName={nameFilter} />
              {inLanceDataset && previewState?.key !== prefix && (
                <>
                  <Button size="sm" variant="outline" onClick={() => setSearchParams((prev) => {
                    const next = new URLSearchParams(prev)
                    next.set(PREVIEW_PARAM, '.')
                    return next
                  })}>{tr("Preview dataset")}</Button>
                  <BrowseAsCardsButton onClick={() => navigate(lanceRoute(storageName, prefix))} />
                </>
              )}
            </div>
            {!splitView && filterBar && (
              <div className={cn('order-last w-full @4xl/file-list:order-none @4xl/file-list:w-auto',
                !filtersOpen && !filtersActive && 'hidden @sm/file-list:block')}>
                {filterBar}
              </div>
            )}
            <div className={cn(
              'flex w-full shrink-0 flex-wrap items-center gap-1 @sm/file-list:gap-2 @2xl/file-list:w-auto',
              !prefix && !canWrite && '@min-[22rem]/file-list:w-auto',
            )}>
              {!headerSort && sortMenu}
              {!splitView && filterBar && !filtersActive && (
                <Button size="sm" variant="outline" className="@sm/file-list:hidden"
                  aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
                  <ListFilter /> {tr("Filter")}
                </Button>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={tr("Refresh listing")}
                    onClick={refresh}
                    disabled={listQuery.isFetching || walking}
                  >
                    <RotateCw
                      className={cn(
                        'size-4',
                        listQuery.isFetching && 'animate-spin',
                      )}
                    />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{tr("Refresh listing")}</TooltipContent>
              </Tooltip>
              {canWrite && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      className="h-8"
                      aria-label={tr("Upload files")}
                      onClick={() => setShowUpload(true)}
                    >
                      <Upload className="size-4" />
                      <span className="hidden @sm/file-list:inline">{tr("Upload")}</span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{tr("Upload files here")}</TooltipContent>
                </Tooltip>
              )}
              <div className="ml-auto">
                <ViewToggle mode={viewMode} onChange={setViewMode} />
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="relative"
                    aria-label={tr("More actions")}
                    aria-description={update ? tr("OmniStream {0} available", update) : undefined}
                  >
                    <Ellipsis className="size-4" />
                    {update && (
                      <span aria-hidden="true" className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
                    )}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-64 overflow-y-auto overscroll-contain">
                  {storageName && !inBucketRoot && !inLanceDataset && (
                    <DropdownMenuItem asChild>
                      <Link to={datasetRoute(storageName, prefix)}><FolderTree /> {tr("Open as dataset")}</Link>
                    </DropdownMenuItem>
                  )}
                  {canWrite && (
                    <>
                      <DropdownMenuItem onSelect={() => setShowNewFolder(true)}>
                        <FolderPlus className="size-4" />
                        {tr("New folder")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setShowNewFile(true)}>
                        <FilePlus className="size-4" />
                        {tr("New file")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  {viewMode === 'grid' && (
                    <>
                      <DropdownMenuLabel className="text-xs">
                        {tr("Grid layout")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={gridLayout.value} onValueChange={(value) => {
                        const next = validateGridLayout(value)
                        if (next) gridLayout.set(next)
                      }}>
                        <DropdownMenuRadioItem value="auto">{tr("Automatic")}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="compact">{tr("Compact")}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="gallery">{tr("Gallery")}</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuLabel className="text-xs">
                        {tr("Thumbnail size")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={gridSize.value}
                        onValueChange={(value) => {
                          const size = validateGridSize(value)
                          if (size) gridSize.set(size)
                        }}
                      >
                        {Object.keys(gridSizes).map((size) => (
                          <DropdownMenuRadioItem key={size} value={size}>{uiLabel(tr, size)}</DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                      <DropdownMenuLabel className="text-xs">
                        {tr("Thumbnail fit")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={gridFit}
                        onValueChange={(value) => setGridFit(value as typeof gridFit)}
                      >
                        <DropdownMenuRadioItem value="cover">
                          {tr("Fill thumbnails")}
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="contain">
                          {tr("Fit thumbnails")}
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                    </>
                  )}
                  <DropdownMenuItem onSelect={() => invisiblePathPreference.set(!showInvisiblePathChars)}>
                    {showInvisiblePathChars ? <EyeOff /> : <Eye />}
                    {showInvisiblePathChars ? tr("Hide") : tr("Show")} {tr("invisible path characters")}
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={!filteredEntries.length || listQuery.isPlaceholderData} onSelect={() => downloadManifest(storageName, filteredEntries)}>
                    {tr("Export visible page as CSV")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void copyValue(prefix || '/', tr("Path"))}>
                    <Copy />
                    {tr("Copy directory path")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setShowHelp(true)}>
                    <Keyboard />
                    {tr("Keyboard shortcuts")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void copyValue(window.location.href, tr("Link"))}>
                    <Share2 />
                    {tr("Copy share link")}
                  </DropdownMenuItem>
                  {serverInfo.data?.auth_enabled && !hasToken && (
                    <DropdownMenuItem onSelect={() => setShowTokenPrompt(true)}>
                      <KeyRound className="size-4" />
                      {tr("Auth token")}
                    </DropdownMenuItem>
                  )}
                  {hasToken && (
                    <DropdownMenuItem
                      onSelect={() => {
                        setStoredToken(null)
                        queryClient.invalidateQueries()
                      }}
                    >
                      <LogOut className="size-4" />
                      {tr("Sign out")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild className="sm:hidden">
                    <a href="/docs" target="_blank" rel="noopener noreferrer">
                      <BookOpen />
                      {tr("Documentation")}
                    </a>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
                      <GithubIcon className="size-4" />
                      {tr("View source on GitHub")}
                    </a>
                  </DropdownMenuItem>
                  {version && (
                    <>
                      {update && (
                        <DropdownMenuItem asChild className="text-primary">
                          <a href={`${REPO_URL}/releases/tag/${update}`} target="_blank" rel="noopener noreferrer">
                            <ArrowUpRight />
                            {update} {tr("available")}
                          </a>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem
                        disabled={release.isFetching}
                        onSelect={(event) => {
                          event.preventDefault()
                          void release.refetch()
                        }}
                      >
                        {release.isFetching ? <Loader2 className="animate-spin" /> : <RotateCw />}
                        {release.isFetching ? tr("Checking GitHub…") : checkFailed ? tr("Retry update check") : tr("Check for updates")}
                      </DropdownMenuItem>
                      {checkFailed && !update && (
                        <DropdownMenuItem asChild>
                          <a href={`${REPO_URL}/releases/latest`} target="_blank" rel="noopener noreferrer">
                            <ArrowUpRight />
                            {tr("View releases on GitHub")}
                          </a>
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuLabel className="text-xs text-muted-foreground" aria-live="polite">
                        OmniStream v{version}
                        {checkFailed ? tr("· Check failed") : release.data && !release.isFetching && !update && tr("· Up to date")}
                      </DropdownMenuLabel>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>

          {showTokenPrompt && (
            <TokenPrompt
              onSubmit={() => {
                setShowTokenPrompt(false)
                queryClient.invalidateQueries()
              }}
              onCancel={() => setShowTokenPrompt(false)}
            />
          )}

          {showNewFolder && storageName && (
            <NewFolderDialog
              storage={storageName}
              prefix={prefix}
              onClose={() => setShowNewFolder(false)}
            />
          )}

          {showNewFile && storageName && (
            <NewFileDialog
              storage={storageName}
              prefix={prefix}
              onClose={() => setShowNewFile(false)}
            />
          )}

          {showUpload && storageName && (
            <UploadDialog
              storage={storageName}
              prefix={prefix}
              onClose={() => setShowUpload(false)}
            />
          )}

          <ShortcutHelpDialog
            open={showHelp}
            onClose={() => setShowHelp(false)}
          />

          <CommandPalette
            open={showCommandPalette}
            onClose={() => setShowCommandPalette(false)}
            items={commandItems}
          />

          {serverInfo.data && !serverInfo.data.lance_enabled && /\.lance\/$/i.test(prefix) && (
            <p className="text-sm text-muted-foreground">
              {tr("Lance preview is unavailable.")}{' '}
              <a className="underline" href={`${REPO_URL}/blob/main/docs/plugins.md`} target="_blank" rel="noopener noreferrer">
                {tr("Check plugin setup")}
              </a>
            </p>
          )}

          {listQuery.isError && (
            <ErrorState
              error={listQuery.error}
              onRetry={() => void listQuery.refetch()}
              isRetrying={listQuery.isFetching}
              onToken={serverInfo.data?.auth_enabled ? () => setShowTokenPrompt(true) : undefined}
            />
          )}

      {showListSkeleton ? (
        <div
          ref={browseViewportRef}
          onScroll={handleBrowseScroll}
          className="min-h-0 flex-1 overflow-auto"
        >
          {walking && (
            <p role="status" className="pb-2 text-sm text-muted-foreground">
              {tr("Loading page")} {currentPage.toLocaleString()}…
            </p>
          )}
          {viewMode === 'grid' ? (
            <GridSkeleton size={gridSize.value} layout={gridLayout.value} />
          ) : splitView ? (
            <GallerySkeleton />
          ) : (
            <ListSkeleton />
          )}
        </div>
      ) : listQuery.data ? (
        splitView ? (
          <div className="flex min-h-0 flex-1">
            <div
              style={{ width: inlineListWidth }}
              className={focusPreview ? 'hidden' : 'flex shrink-0 flex-col gap-2 overflow-hidden pr-3'}
            >
              {filterBar}
              <div
                ref={browseViewportRef}
                onScroll={handleBrowseScroll}
                onClick={(e) => {
                  if (e.target === e.currentTarget) closePreview()
                }}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto"
              >
                {filteredEntries.length === 0 ? (
                  <FileListEmptyState state={emptyState} {...emptyActions} />
                ) : (
                  filteredEntries.map((entry) => (
                    <GalleryRow
                      key={entry.key}
                      entry={entry}
                      prefix={prefix}
                      storageName={storageName}
                      inBucketRoot={inBucketRoot}
                      showInvisible={showInvisiblePathChars}
                      selected={!focusPreview && previewState?.key === entry.key}
                      onSelect={handleEntry}
                      selectionChecked={selection.isSelected(entry.key)}
                      onSelectionToggle={handleSelectionToggle}
                    />
                  ))
                )}
              </div>
              {listFooter}
            </div>
            <ResizeHandle
              onPointerDown={(event) =>
                splitResize.startResize(event, inlineListMaxWidth)
              }
              value={inlineListWidth}
              min={splitResize.minWidth}
              max={inlineListMaxWidth}
              onResize={splitResize.resizeTo}
              onReset={() => splitResize.resizeTo(420)}
              className={focusPreview ? 'hidden' : undefined}
              ariaLabel={tr("Resize file list")}
            />
            <div className={cn('flex min-w-0 flex-1 flex-col gap-2', !focusPreview && 'pl-3')}>
              {previewProps && (
                <PreviewFrame {...previewProps} focus={{ active: focusPreview, toggle: () => setFocusPreview(!focusPreview) }} />
              )}
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col gap-2">
            <div
              ref={browseViewportRef}
              onScroll={handleBrowseScroll}
              className="min-h-0 flex-1 overflow-auto [&>[data-slot=table-container]]:overflow-visible"
            >
              {emptyState ? (
                <FileListEmptyState state={emptyState} {...emptyActions} />
              ) : viewMode === 'grid' ? (
                <FileGrid
                  entries={filteredEntries}
                  prefix={prefix}
                  storageName={storageName}
                  inBucketRoot={inBucketRoot}
                  showInvisible={showInvisiblePathChars}
                  layout={gridLayout.value}
                  size={gridSize.value}
                  fit={gridFit}
                  onSelect={handleEntry}
                  selectedKeys={selection.selectedKeys}
                  onSelectionToggle={handleSelectionToggle}
                />
              ) : (
                <Table aria-label={tr("Files")} className="table-fixed">
                  <TableHeader className="sticky top-0 z-10 bg-background shadow-[inset_0_-1px_0_var(--border)] [&_tr]:border-0 [&_th]:text-xs [&_th]:text-muted-foreground">
                    <TableRow>
                      <TableHead className="w-8 pointer-coarse:w-11 pointer-coarse:px-0">
                        <Checkbox
                          checked={headerChecked}
                          aria-label={tr("Select all files on this page")}
                          disabled={fileEntries.length === 0}
                          onClick={(e) => e.stopPropagation()}
                          onCheckedChange={(checked) => {
                            if (checked) handleSelectAll()
                            else selection.clear()
                          }}
                        />
                      </TableHead>
                      {fileColumns.map(({ field, label, width }) => {
                        const active = sortField === field
                        return (
                          <TableHead
                            key={field}
                            className={width}
                            aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                          >
                            {field === 'name' && sortMenu}
                            <button
                              type="button"
                              className={cn(
                                'inline-flex h-full w-full items-center gap-1 rounded-sm hover:text-foreground browser-focus',
                                field === 'name' && 'hidden @3xl/file-list:inline-flex',
                                field === 'size' && 'justify-end',
                                active && 'text-primary',
                              )}
                              onClick={() => {
                                const direction = headerSortDirection(sortField, sortDir, field)
                                if (field !== sortField) setSortField(field)
                                if (direction !== sortDir) setSortDir(direction)
                              }}
                            >
                              {tr(label)}
                              {active && (sortDir === 'asc' ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                            </button>
                          </TableHead>
                        )
                      })}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredEntries.map((entry, index) => (
                      <FileRow
                        key={entry.key}
                        entry={entry}
                        prefix={prefix}
                        storageName={storageName}
                        inBucketRoot={inBucketRoot}
                        showInvisible={showInvisiblePathChars}
                        onSelect={handleEntry}
                        selectionChecked={selection.isSelected(entry.key)}
                        onSelectionToggle={handleSelectionToggle}
                        rovingTabIndex={index === 0 ? 0 : -1}
                      />
                    ))}
                  </TableBody>
                </Table>
              )}

              {/* README panel — shown when no file is open and the directory
                  contains a README.md (current page or detected via stat). */}
              {previewState === null && !filtersActive && readmeTarget && (
                <Suspense fallback={null}>
                  <ReadmePanel
                    fileKey={readmeTarget.key}
                    storage={storageName || undefined}
                    version={readmeTarget.last_modified}
                    onViewSource={() => openPreview(readmeTarget)}
                  />
                </Suspense>
              )}
            </div>
            {listFooter}
          </div>
        )
      ) : (
        <div className="mt-auto">{pager}</div>
      )}

        </main>
      </div>

      {scrolled && !previewState && !selection.size && (
        <Button
          variant="default"
          size="icon"
          aria-label={tr("Back to top")}
          title={tr("Back to top")}
          onClick={scrollToTop}
          className="fixed bottom-14 right-5 z-40 size-9 rounded-full shadow-sm"
        >
          <ArrowUp className="size-5" />
        </Button>
      )}

      {galleryOpen && (
        <Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-background">{tr("Opening gallery…")}</div>}>
          <FileGallery key={directoryKey} entries={sortedEntries} storage={storageName}
            prefix={prefix} page={currentPage} hasNext={hasNext}
            loading={showListSkeleton || listQuery.isPlaceholderData} failed={listQuery.isError}
            retry={refresh} thumbnails={serverInfo.data?.thumbnail_sizes?.length !== 0} />
        </Suspense>
      )}
      {previewProps && mainContentWidth !== null && !splitView && (
        <PreviewModal
          {...previewProps}
          onNavigate={navigatePreview}
          fallbackFocusRef={mainRef}
        />
      )}
    </div>
  )
}

async function copyValue(value: string, label: string) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      toast.success(translate('{0} copied', label))
      return
    }
  } catch {
    // Fall back to manual copy when clipboard access is blocked.
  }
  window.prompt(translate("Copy this {0}", label.toLowerCase()), value)
}

const fileColumns = [
  { field: 'name', label: 'Name', width: '' },
  { field: 'type', label: 'Type', width: 'hidden w-24 @3xl/file-list:table-cell' },
  { field: 'size', label: 'Size', width: 'hidden w-24 @3xl/file-list:table-cell' },
  { field: 'mtime', label: 'Modified', width: 'hidden w-56 @3xl/file-list:table-cell' },
] as const

interface FileRowProps {
  entry: FileEntry
  prefix: string
  storageName: string
  showInvisible: boolean
  /// True when the rendered listing is the root of an S3 multi-bucket
  /// storage — in that case every directory entry IS a bucket and gets
  /// the bucket visual instead of the folder one.
  inBucketRoot: boolean
  onSelect: (entry: FileEntry) => void
  selectionChecked?: boolean
  onSelectionToggle?: (entry: FileEntry, shiftKey: boolean) => void
  rovingTabIndex: 0 | -1
}

function FileRow({
  entry,
  prefix,
  storageName,
  showInvisible,
  inBucketRoot,
  onSelect,
  selectionChecked,
  onSelectionToggle,
  rovingTabIndex,
}: FileRowProps) {
  const tr = useTr()
  const isBucket = entry.is_dir && inBucketRoot
  const dir = dirVisual(isBucket)
  const Icon = entry.is_dir ? dir.Icon : iconForKey(entry.key)
  const color = entry.is_dir ? dir.color : colorForKey(entry.key)
  const name = displayName(entry.key, prefix)
  const typeLabel = typeLabelForEntry(entry.key, entry.is_dir, isBucket)
  const selectable = !entry.is_dir && onSelectionToggle !== undefined

  return (
    <EntryContextMenu entry={entry} storageName={storageName}>
      <TableRow
        className={cn(
          'cursor-pointer browser-focus',
          selectionChecked && 'bg-selection hover:bg-selection-hover',
        )}
        onClick={() => onSelect(entry)}
        // Roving navigation: make the row focusable and handle Enter so that
        // arrow-key focus works in list view. The <tr> is not a native button,
        // so Enter activation must be explicit. Only the first row joins the
        // natural Tab order; arrow keys move that single roving tab stop.
        tabIndex={rovingTabIndex}
        data-roving-key={entry.key}
        onKeyDown={(e) => {
          const action = getRovingEntryAction(
            e.key,
            e.target,
            e.currentTarget,
            selectable,
          )
          if (!action) return
          e.preventDefault()
          if (action === 'select') {
            onSelectionToggle?.(entry, e.shiftKey)
          } else {
            onSelect(entry)
          }
        }}
      >
        <TableCell
          className="pointer-coarse:p-0"
          onClick={(e) => {
            if (!selectable) return
            e.stopPropagation()
            onSelectionToggle(entry, e.shiftKey)
          }}
        >
          {selectable ? (
            <Checkbox
              checked={selectionChecked ?? false}
              aria-label={tr("Select {0}", name)}
              tabIndex={-1}
            />
          ) : null}
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2">
            <EntryIcon
              Icon={Icon}
              color={color}
              isSymlink={entry.is_symlink}
              className="size-4 shrink-0"
            />
            <div className="flex min-w-0 flex-col">
              <InvisiblePathLabel value={name} keepExtension={!entry.is_dir} showInvisible={showInvisible} />
              {!entry.is_dir && (
                <span className="truncate text-xs text-muted-foreground @3xl/file-list:hidden">
                  {formatBytes(entry.size)} · {formatTime(entry.last_modified)}
                </span>
              )}
            </div>
          </div>
        </TableCell>
        <TableCell className="hidden truncate text-muted-foreground @3xl/file-list:table-cell">
          {uiLabel(tr, typeLabel)}
        </TableCell>
        <TableCell className="hidden text-right tabular-nums text-muted-foreground @3xl/file-list:table-cell">
          {entry.is_dir ? '—' : formatBytes(entry.size)}
        </TableCell>
        <TableCell className="hidden truncate tabular-nums text-muted-foreground @3xl/file-list:table-cell">
          {formatTime(entry.last_modified)}
        </TableCell>
      </TableRow>
    </EntryContextMenu>
  )
}

interface ResizeHandleProps {
  onPointerDown: (e: ReactPointerEvent) => void
  value: number
  min: number
  max: number
  onResize: (width: number) => void
  onReset: () => void
  ariaLabel: string
  /// Extra utility classes — e.g. callers that need to hide the handle at
  /// certain breakpoints (`hidden md:block`).
  className?: string
}

// 4-px-wide column separator that captures pointer drags. `bg-border` matches
// the existing border-color used elsewhere; the hover/active states tint it
// with the primary color so the affordance is discoverable without being
// noisy at rest.
function ResizeHandle({
  onPointerDown,
  value,
  min,
  max,
  onResize,
  onReset,
  ariaLabel,
  className,
}: ResizeHandleProps) {
  const tr = useTr()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={onReset}
      title={tr("Double-click or press Enter to reset width")}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault()
          onReset()
          return
        }
        const next = getKeyboardResizeWidth(event.key, value, min, max)
        if (next === null) return
        event.preventDefault()
        onResize(next)
      }}
      className={cn(
        'group relative w-1 shrink-0 cursor-col-resize bg-border transition-colors hover:bg-primary/50 active:bg-primary focus-visible:bg-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className,
      )}
    >
      {/* Invisible hit area centered over the visible bar so users don't need
          pixel-perfect aim; coarse pointers get the full 44-px target. */}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 -left-1.5 w-4 pointer-coarse:-left-5 pointer-coarse:w-11"
      />
    </div>
  )
}

interface GalleryRowProps {
  entry: FileEntry
  prefix: string
  storageName: string
  showInvisible: boolean
  /// See FileRowProps.inBucketRoot — same semantics.
  inBucketRoot: boolean
  selected: boolean
  onSelect: (entry: FileEntry) => void
  selectionChecked?: boolean
  onSelectionToggle?: (entry: FileEntry, shiftKey: boolean) => void
}

function GalleryRow({
  entry,
  prefix,
  storageName,
  showInvisible,
  inBucketRoot,
  selected,
  onSelect,
  selectionChecked,
  onSelectionToggle,
}: GalleryRowProps) {
  const tr = useTr()
  const isBucket = entry.is_dir && inBucketRoot
  const dir = dirVisual(isBucket)
  const Icon = entry.is_dir ? dir.Icon : iconForKey(entry.key)
  const color = entry.is_dir ? dir.color : colorForKey(entry.key)
  const name = displayName(entry.key, prefix)
  const ref = useRef<HTMLButtonElement>(null)
  const selectable = !entry.is_dir && onSelectionToggle !== undefined

  // Keep DOM focus aligned with the visual "selected" highlight. Arrow-key
  // nav changes `previewState` but does not touch the focused element, so
  // without this the focus ring sits stale on the originally-clicked row
  // while the highlight drifts away — and the new row can scroll out of
  // view since nothing triggers a scrollIntoView. `preventScroll: true` on
  // focus then `block: 'nearest'` keeps the layout from jumping when the
  // row is already visible.
  useEffect(() => {
    if (!selected) return
    const el = ref.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.scrollIntoView({ block: 'nearest' })
  }, [selected])

  return (
    <EntryContextMenu entry={entry} storageName={storageName}>
      {/* Outer row: highlight covers the full row width (including checkbox slot)
          with a square edge, matching the FileRow/TableRow hover style. The
          `group` class lets child elements react to hover/focus-visible on the
          row via `group-hover:` and `group-has-[:focus-visible]:`. */}
      <div
        className={cn(
          'group flex items-center text-sm transition-colors',
          selected && 'browser-current',
          selectionChecked && 'bg-selection hover:bg-selection-hover',
          !selected && !selectionChecked && 'hover:bg-muted/50',
        )}
      >
        {/* Fixed-width checkbox slot — always rendered (even for dirs) so that
            the icon column starts at the same left offset as in the full-width
            TableRow (w-8 slot + px-2 button padding = 40 px, matching
            TableHead w-8 + TableCell p-2). Coarse pointers reserve the full
            44 px checkbox target plus the leading 8 px. */}
        <div
          className="flex w-8 shrink-0 items-center pl-2 pointer-coarse:w-[52px]"
          onClick={(e) => {
            if (!selectable) return
            e.stopPropagation()
            onSelectionToggle(entry, e.shiftKey)
          }}
        >
          {selectable && (
            <Checkbox
              checked={selectionChecked ?? false}
              aria-label={tr("Select {0}", name)}
              tabIndex={-1}
              className={cn(
                'transition-opacity duration-150',
                selectionChecked
                  ? 'opacity-100'
                  : 'opacity-0 group-hover:opacity-100 group-has-[:focus-visible]:opacity-100',
              )}
            />
          )}
        </div>
        <button
          ref={ref}
          aria-current={selected ? 'true' : undefined}
          type="button"
          onClick={() => onSelect(entry)}
          onKeyDown={(e) => {
            if (
              getRovingEntryAction(
                e.key,
                e.target,
                e.currentTarget,
                selectable,
              ) !== 'select'
            ) {
              return
            }
            e.preventDefault()
            onSelectionToggle?.(entry, e.shiftKey)
          }}
          title={name}
          className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left browser-focus"
        >
          <EntryIcon
            Icon={Icon}
            color={color}
            isSymlink={entry.is_symlink}
            className="size-4 shrink-0"
          />
          <InvisiblePathLabel value={name} keepExtension={!entry.is_dir} showInvisible={showInvisible} />
        </button>
      </div>
    </EntryContextMenu>
  )
}

interface FilterBarProps {
  inline: boolean
  nameValue: string
  onNameChange: (next: string) => void
  typeValue: string
  onTypeChange: (next: string) => void
  availableTypes: string[]
  filtersActive: boolean
  onClear: () => void
  shownCount: number
  totalCount: number
}

// Client-side filter controls for the current page. Pure UI — all filtering
// happens in the parent against the already-fetched listing, so changes are
// instant. The type select pulls from the page's actual types (not the
// whole VISUAL_GROUPS roster) so the user only sees options that resolve.
function FilterBar({
  inline,
  nameValue,
  onNameChange,
  typeValue,
  onTypeChange,
  availableTypes,
  filtersActive,
  onClear,
  shownCount,
  totalCount,
}: FilterBarProps) {
  const tr = useTr()
  return (
    <div className={cn(
      'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-2',
      inline && '@4xl/file-list:flex',
    )}>
      <div className={cn('relative min-w-0 flex-1', inline && '@4xl/file-list:w-48 @4xl/file-list:flex-none')}>
        <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={nameValue}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={tr("Filter this page…")}
          aria-label={tr("Filter this page by name")}
          className="pl-8"
        />
      </div>
      <select
        value={typeValue}
        onChange={(e) => onTypeChange(e.target.value)}
        aria-label={tr("Filter this page by type")}
        className="h-8 max-w-28 rounded-lg border border-input bg-background px-2 text-sm transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 pointer-coarse:min-h-11 pointer-coarse:min-w-11 dark:bg-input/30"
      >
        <option value="">{tr("All types")}</option>
        {availableTypes.map((t) => (
          <option key={t} value={t}>
            {uiLabel(tr, t)}
          </option>
        ))}
      </select>
      {filtersActive && (
        <div className={cn('col-span-2 flex items-center gap-1', inline && '@4xl/file-list:order-first')}>
          <Button variant="ghost" size="sm" aria-label={tr("Clear filters on this page")} onClick={onClear}>
            <X className="size-4" />
            <span className={inline ? '@4xl/file-list:hidden' : undefined}>{tr("Clear")}</span>
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {shownCount} / {totalCount}<span className="@4xl/file-list:hidden"> {tr("on this page")}</span>
          </span>
        </div>
      )}
    </div>
  )
}

interface FileListEmptyStateProps {
  state: EmptyStateKind
  onParent?: () => void
  onNewFile: () => void
  onRefresh: () => void
  refreshing: boolean
  canWrite: boolean
  onNext?: () => void
  onClearFilters: () => void
  onNewFolder: () => void
  onUpload: () => void
}

function FileListEmptyState({
  state,
  onParent,
  onNewFile,
  onRefresh,
  refreshing,
  canWrite,
  onNext,
  onClearFilters,
  onNewFolder,
  onUpload,
}: FileListEmptyStateProps) {
  const tr = useTr()
  const noMatches = state === 'no-matches'

  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      {noMatches ? (
        <Search className="size-8 text-muted-foreground" aria-hidden />
      ) : (
        <FolderPlus className="size-8 text-muted-foreground" aria-hidden />
      )}
      <p
        className="text-sm text-muted-foreground"
        role="status"
        aria-live="polite"
      >
        {noMatches
          ? tr("No items match filters on this page.")
          : tr("This directory is empty.")}
      </p>
      {noMatches ? (
        <FilterPageActions onClear={onClearFilters} onNext={onNext} loading={refreshing} />
      ) : canWrite ? (
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" size="sm" onClick={onNewFolder}>
            <FolderPlus className="size-4" />
            {tr("New folder")}
          </Button>
          <Button variant="outline" size="sm" onClick={onNewFile}>
            <FilePlus className="size-4" />
            {tr("New file")}
          </Button>
          <Button size="sm" onClick={onUpload}>
            <Upload className="size-4" />
            {tr("Upload files")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap justify-center gap-2">
          {onParent && (
            <Button variant="outline" size="sm" onClick={onParent}>
              <ArrowUp />
              {tr("Back to parent")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={refreshing}>
            <RotateCw className={refreshing ? 'animate-spin' : undefined} />
            {tr("Refresh")}
          </Button>
        </div>
      )}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="flex flex-col gap-2">
      {Array.from({ length: 8 }).map((_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  )
}

function GallerySkeleton() {
  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex w-72 shrink-0 flex-col gap-2 border-r border-border pr-3">
        {Array.from({ length: 10 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
      <div className="flex min-w-0 flex-1">
        <Skeleton className="h-full w-full" />
      </div>
    </div>
  )
}

interface ErrorStateProps {
  onToken?: () => void
  error: unknown
  onRetry?: () => void
  isRetrying?: boolean
}

function ErrorState({ error, onRetry, isRetrying, onToken }: ErrorStateProps) {
  const tr = useTr()
  const message =
    error instanceof ApiError
      ? `${error.status} — ${error.message}`
      : error instanceof Error
        ? error.message
        : tr("Unknown error.")
  return (
    <Alert variant="destructive">
      <AlertCircle className="size-4" />
      <AlertTitle>{tr("Failed to load directory")}</AlertTitle>
      <AlertDescription className="flex flex-col gap-3">
        <span>{message}</span>
        {onToken && error instanceof ApiError && error.status === 403 && (
          <Button variant="outline" size="sm" onClick={onToken} className="self-start">
            <KeyRound />
            {tr("Enter token")}
          </Button>
        )}
        {onRetry && (
          <Button
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={isRetrying}
            className="self-start"
          >
            {isRetrying ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RotateCw className="size-4" />
            )}
            {tr("Retry")}
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

function normalizePrefix(value: string): string {
  const trimmed = value.replace(/^\/+/, '')
  if (!trimmed) return ''
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`
}

/// Split a normalized prefix into (parent prefix, current dir name). Returns
/// null at the storage root — no sidebar in that case.
function parentOf(prefix: string): { parent: string; currentName: string } | null {
  if (!prefix) return null
  const stripped = prefix.replace(/\/+$/, '')
  const lastSlash = stripped.lastIndexOf('/')
  if (lastSlash < 0) {
    return { parent: '', currentName: stripped }
  }
  return {
    parent: stripped.slice(0, lastSlash + 1),
    currentName: stripped.slice(lastSlash + 1),
  }
}

function stripPrefix(key: string, prefix: string): string {
  return key.startsWith(prefix) ? key.slice(prefix.length) : key
}

function displayName(key: string, prefix: string): string {
  const rel = key.startsWith(prefix) ? key.slice(prefix.length) : key
  return rel.replace(/\/+$/, '') || key
}
