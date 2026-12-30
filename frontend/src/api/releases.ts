const repository = 'maoXyzt/omni-stream'
export const REPO_URL = `https://github.com/${repository}`

// Release tags use vMAJOR.MINOR.PATCH. Ignore build metadata on local builds.
function parseVersion(version: string) {
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[\w.-]+)?(?:\+[\w.-]+)?$/.exec(version)
  if (!match) return null
  return { parts: match.slice(1, 4).map(Number), prerelease: !!match[4] }
}

function isStableTag(tag: unknown): tag is string {
  if (typeof tag !== 'string') return false
  const version = parseVersion(tag)
  return !!version && !version.prerelease
}

interface GitHubRelease {
  tag_name: string
  draft: boolean
  prerelease: boolean
}

function isStableRelease(data: unknown): data is GitHubRelease {
  return typeof data === 'object' && data !== null
    && 'draft' in data && data.draft === false
    && 'prerelease' in data && data.prerelease === false
    && 'tag_name' in data && isStableTag(data.tag_name)
}

export function hasUpdate(current: string, latest: string) {
  const local = parseVersion(current)
  const release = parseVersion(latest)
  if (!local || !release || release.prerelease) return false
  for (const [index, part] of release.parts.entries()) {
    if (part !== local.parts[index]) return part > local.parts[index]
  }
  return local.prerelease
}

const releaseKey = 'omni-stream:github-release'
const hour = 60 * 60 * 1000

// TanStack Query treats undefined as a cache miss. A recent failed check
// uses null so it triggers neither a request nor an "up to date" message.
export function cachedRelease(): string | null | undefined {
  try {
    const raw = localStorage.getItem(releaseKey)
    if (!raw) return undefined
    const entry: unknown = JSON.parse(raw)
    if (!entry || typeof entry !== 'object' || !('checkedAt' in entry) || !('tag' in entry)) {
      return undefined
    }
    const { checkedAt, tag } = entry
    if (typeof checkedAt !== 'number' || !Number.isFinite(checkedAt)) return undefined
    const age = Date.now() - checkedAt
    if (age < 0 || age >= (tag === null ? hour : 24 * hour)) return undefined
    if (tag === null) return null
    return isStableTag(tag) ? tag : undefined
  } catch {
    return undefined
  }
}

function saveRelease(tag: string | null) {
  try {
    localStorage.setItem(releaseKey, JSON.stringify({ checkedAt: Date.now(), tag }))
  } catch {
    // Browsing and manual checks still work without persistent storage.
  }
}

export async function latestRelease(signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw new DOMException('Release check cancelled', 'AbortError')
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const timeout = setTimeout(cancel, 6000)
  try {
    const tag = await fetchRelease(controller.signal)
    saveRelease(tag)
    return tag
  } catch (error) {
    if (!signal.aborted) saveRelease(null)
    throw error
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
  }
}

async function fetchRelease(signal: AbortSignal): Promise<string> {
  // The same-origin API client attaches OmniStream credentials. Never use it for GitHub.
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    signal,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  if (!response.ok) throw new Error('GitHub release check failed')
  const release: unknown = await response.json()
  if (!isStableRelease(release)) throw new Error('Invalid stable release')
  return release.tag_name
}
