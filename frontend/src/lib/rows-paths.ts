// Path / URL resolver for path-bearing widgets (image / video / audio / link).
//
// Two responsibilities:
//   1. Render the `src` template — substitute `{value}` with the cell value's
//      string form, leave the rest of the template verbatim.
//   2. Classify the rendered string and produce something an `<img>` /
//      `<video>` / `<a>` can use:
//        * absolute http(s) URL  → returned as-is (CDN / external case)
//        * s3:// / s3a:// / s3n:// URI → resolved via resolveStorageUri,
//          same rules as the "Go to path" navigator (bucket matched against
//          the active storage descriptor), then proxied
//        * leading-`/` local host path → resolved against `root_path`; other
//          storages resolve it relative to the source file directory
//        * everything else        → resolved relative to the source data
//          file's directory (`..` walks up, escape past root rejected),
//          then proxied
//
// Pure logic outside of the proxy URL builder; testable without React.

import { proxyUrl } from '@/api/storage'
import { hasUriScheme, resolveStorageUri } from '@/lib/resolve-uri'
import type { StorageDescriptor } from '@/types/storage'

export type SrcResolution =
  | {
      ok: true
      /// Final URL ready to drop into an <img>/<video>/<a> element.
      url: string
      /// Storage key for the resolved path, when the URL goes through the
      /// internal proxy. Unset for external http(s) URLs. Lets callers that
      /// need additional storage operations (file stat, alt nav, etc.)
      /// recover the key without re-parsing the URL.
      key?: string
      embeddedThumbnail?: string
      /// The widget's `src` template with `{value}` substituted but no
      /// path-relative resolution applied. This is what the user wrote into
      /// the rules (e.g. `"../edits/{value}"` rendered as `"../edits/42"`)
      /// — exposed so widgets can surface that human-readable form in their
      /// caption rather than the post-resolve proxy URL or storage key.
      rendered: string
    }
  | { ok: false; reason: string }

/// Resolve a widget's `src` template + cell value into a final URL.
///
/// `template` is the widget's `src` field (defaulting to `"{value}"` upstream
/// when the user didn't set one). When the template contains the literal
/// `{value}`, the cell's value is substituted in. Otherwise the template is
/// taken verbatim — useful for "all rows show this static URL" cases.
///
/// `storageDescriptor` is optional but required for `s3://` URI resolution —
/// it carries the bucket layout needed to map `s3://bucket/key` to the
/// correct storage-relative path (same logic as the "Go to path" navigator).
/// When omitted, `s3://` src values are rejected with a clear error rather
/// than silently producing a broken key.
export function resolveSrc(
  template: string,
  value: unknown,
  fileKey: string,
  storage: string | undefined,
  storageDescriptor?: StorageDescriptor,
): SrcResolution {
  if (template.length === 0) {
    // Defensive: schema rejects empty src, but keep a clear runtime message.
    return { ok: false, reason: 'empty src' }
  }
  const needsValue = template.includes('{value}')

  let rendered: string
  if (needsValue) {
    const asStr = cellValueToPath(value)
    if (asStr === null) {
      return { ok: false, reason: 'no usable path in value' }
    }
    rendered = template.split('{value}').join(asStr)
  } else {
    rendered = template
  }

  if (rendered.length === 0) {
    return { ok: false, reason: 'rendered src is empty' }
  }

  // External http(s) URL → use as-is. Lets the CDN-template case work
  // without dragging the storage proxy in.
  if (/^https?:\/\//i.test(rendered)) {
    return { ok: true, url: rendered, rendered }
  }

  // URI with a non-http(s) scheme (s3:// / s3a:// / s3n://) — resolve via
  // the same logic as the "Go to path" navigator: bucket matched against
  // the active storage descriptor, then proxied. Requires the descriptor
  // (carries bucket layout); without it we reject with a clear message
  // rather than falling through to the relative-path branch and producing
  // a silently broken key like "s3:/bucket/...".
  if (hasUriScheme(rendered)) {
    if (!storageDescriptor) {
      return {
        ok: false,
        reason:
          's3:// URIs require storage info (not yet loaded). Try again in a moment.',
      }
    }
    const resolved = resolveStorageUri(rendered, storageDescriptor)
    if (!resolved.ok) return resolved
    // resolveStorageUri may return a trailing slash for bare-bucket paths;
    // strip it so the proxy receives a file key, not a directory marker.
    const key = resolved.path.replace(/\/+$/, '')
    if (key.length === 0) {
      return { ok: false, reason: 'path resolves to storage root with no file' }
    }
    return { ok: true, url: proxyUrl(key, storage), key, rendered }
  }

  if (rendered.startsWith('/')) {
    if (storageDescriptor?.type === 'local') {
      // Local card values may contain the host path returned by a pipeline.
      if (!storageDescriptor.local?.root_path) {
        return { ok: false, reason: 'local storage has no root path' }
      }
      const resolved = resolveStorageUri(rendered, storageDescriptor)
      if (!resolved.ok) return resolved
      if (resolved.path.length === 0) {
        return { ok: false, reason: 'path resolves to storage root with no file' }
      }
      return {
        ok: true,
        url: proxyUrl(resolved.path, storage),
        key: resolved.path,
        rendered,
      }
    }
    // Other storages treat /... as relative to the source file directory.
    const resolved = resolveStorageKey(fileKey, rendered.slice(1))
    if (!resolved.ok) return resolved
    return {
      ok: true,
      url: proxyUrl(resolved.key, storage),
      key: resolved.key,
      rendered,
    }
  }

  // Relative — anchor at the source file's directory.
  const resolved = resolveStorageKey(fileKey, rendered)
  if (!resolved.ok) return resolved
  return {
    ok: true,
    url: proxyUrl(resolved.key, storage),
    key: resolved.key,
    rendered,
  }
}

/// Pull a usable path string out of a cell value. Most parquet image columns
/// are plain strings, but some pipelines wrap them as `{path: ...}` / `{uri:
/// ...}` / `{url: ...}` / `{src: ...}` structs — try those before giving up.
export function cellValueToPath(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value.length > 0 ? value : null
  if (typeof value === 'number' || typeof value === 'boolean') return null
  if (typeof value === 'bigint') return null
  if (value instanceof Date) return null
  if (value instanceof Uint8Array) return null
  if (Array.isArray(value)) return null
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>
    for (const key of ['path', 'uri', 'url', 'src']) {
      const candidate = v[key]
      if (typeof candidate === 'string' && candidate.length > 0) return candidate
    }
  }
  return null
}

type KeyResolution =
  | { ok: true; key: string }
  | { ok: false; reason: string }

/// Resolve a relative storage path against the source file's directory.
///
/// Rules:
///   * `.` segments are dropped, `..` pops a directory off the stack
///   * Popping past the storage root is rejected — we never want a rendered
///     config to coerce the proxy into reading paths outside the storage's
///     wildcard scope. The backend would refuse anyway, but failing early
///     gives the renderer a meaningful inline error instead of an opaque
///     404 from the proxy.
export function resolveStorageKey(
  sourceFileKey: string,
  relative: string,
): KeyResolution {
  if (relative.length === 0) {
    return { ok: false, reason: 'empty path' }
  }
  const resolved = resolveStorageDirectory(sourceFileKey, relative)
  if (!resolved.ok) return resolved
  if (!resolved.key) return { ok: false, reason: 'path resolves to storage root with no file' }
  return resolved
}

// Directory selection also permits the storage root (the empty key).
export function resolveStorageDirectory(sourceFileKey: string, relative: string): KeyResolution {
  // A trailing slash anchors directly at a directory instead of its parent.
  const directory = sourceFileKey.slice(0, sourceFileKey.lastIndexOf('/') + 1)
  const stack = directory.split('/').filter(Boolean)
  for (const seg of relative.split('/')) {
    if (seg === '' || seg === '.') continue
    if (seg === '..') {
      if (stack.length === 0) {
        return { ok: false, reason: 'path escapes storage root' }
      }
      stack.pop()
      continue
    }
    stack.push(seg)
  }
  return { ok: true, key: stack.join('/') }
}
