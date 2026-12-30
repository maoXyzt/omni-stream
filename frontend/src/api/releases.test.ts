import { afterEach, describe, expect, it, vi } from 'vitest'
import { cachedRelease, hasUpdate, latestRelease } from './releases'

const stable = { tag_name: 'v0.18.0', draft: false, prerelease: false }

describe('OmniStream release check', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    ['0.9.9', 'v0.10.0', true],
    ['0.18.0', 'v0.18.1', true],
    ['0.18.0', 'v1.0.0', true],
    ['0.18.0+local', 'v0.18.0', false],
    ['0.18.0-rc.1', 'v0.18.0', true],
    ['0.19.0', 'v0.18.1', false],
    ['0.18.0', 'v0.19.0-beta.1', false],
    ['unknown', 'v0.19.0', false],
  ] as const)('compares %s to %s', (current, tag, expected) => {
    expect(hasUpdate(current, tag)).toBe(expected)
  })

  it('checks only the public GitHub release without the OmniStream client', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json(stable))
    vi.stubGlobal('fetch', fetch)
    expect(await latestRelease(new AbortController().signal)).toBe('v0.18.0')
    expect(fetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/maoXyzt/omni-stream/releases/latest',
      { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: expect.any(AbortSignal) },
    )
  })

  it.each([
    { ...stable, draft: true },
    { ...stable, prerelease: true },
    { ...stable, tag_name: 'v1.0.0-beta' },
    { ...stable, tag_name: '../bad' },
    { tag_name: 'v1.0.0' },
    { ...stable, draft: 0 },
    null,
    {},
  ])('rejects unusable release metadata %j', async (data) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(data)))
    await expect(latestRelease(new AbortController().signal)).rejects.toThrow()
  })

  it('reports rate limits as a failed check', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403 })))
    await expect(latestRelease(new AbortController().signal)).rejects.toThrow()
  })
})

describe('persistent release cache', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function setup() {
    const values = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key),
      setItem: (key: string, value: string) => values.set(key, value),
    })
    vi.useFakeTimers()
    return new AbortController()
  }

  it('reuses the tag for 24 hours and lets a manual check replace it', async () => {
    const { signal } = setup()
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json(stable))
      .mockResolvedValueOnce(Response.json({ ...stable, tag_name: 'v0.19.0' }))
    vi.stubGlobal('fetch', fetch)
    expect(cachedRelease()).toBeUndefined()
    await latestRelease(signal)
    vi.advanceTimersByTime(23 * 3600_000)
    expect(cachedRelease()).toBe('v0.18.0')
    await latestRelease(signal)
    vi.advanceTimersByTime(3600_000)
    expect(cachedRelease()).toBe('v0.19.0')
    vi.advanceTimersByTime(23 * 3600_000)
    expect(cachedRelease()).toBeUndefined()
  })

  it('suppresses automatic checks for one hour after failure but not cancellation', async () => {
    const controller = setup()
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    controller.abort()
    await expect(latestRelease(controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(fetch).not.toHaveBeenCalled()
    expect(cachedRelease()).toBeUndefined()
    await expect(latestRelease(new AbortController().signal)).rejects.toThrow()
    vi.advanceTimersByTime(3600_000 - 1)
    expect(cachedRelease()).toBeNull()
    vi.advanceTimersByTime(1)
    expect(cachedRelease()).toBeUndefined()
  })

  it.each(['null', '42', '[]', 'false', '"invalid"', '{', '{}'])('ignores invalid cache value %s', raw => {
    setup()
    localStorage.setItem('omni-stream:github-release', raw)
    expect(cachedRelease()).toBeUndefined()
  })

  it.each(['timeout', 'cancel'])('cleans up after an in-flight %s', async reason => {
    const controller = setup()
    vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    })))
    const pending = latestRelease(controller.signal)
    if (reason === 'timeout') vi.advanceTimersByTime(6000)
    else controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(vi.getTimerCount()).toBe(0)
    expect(cachedRelease()).toBe(reason === 'timeout' ? null : undefined)
  })

  it('ignores malformed records and tolerates blocked storage', async () => {
    const { signal } = setup()
    localStorage.setItem('omni-stream:github-release', JSON.stringify({ checkedAt: Date.now(), tag: '../bad' }))
    expect(cachedRelease()).toBeUndefined()
    vi.stubGlobal('localStorage', undefined)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ...stable, tag_name: 'v1.0.0' })))
    expect(cachedRelease()).toBeUndefined()
    await expect(latestRelease(signal)).resolves.toBe('v1.0.0')
  })
})
