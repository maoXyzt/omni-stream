import { apiClient } from '@/api/client'

// Only read ASCII camera make, model and timestamp in JPEG APP1 IFD0.
// Never follow nested offsets into GPS data or outside this segment.
export function cameraInfo(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return ''
  let p = 2
  while (p + 4 <= bytes.length && bytes[p] === 0xff) {
    const marker = bytes[p + 1]
    if (marker === 0xda || marker === 0xd9) break
    const length = view.getUint16(p + 2)
    const start = p + 10
    p += 2 + length
    if (length < 2 || p > bytes.length) break
    if (
      marker !== 0xe1 ||
      start + 8 > p ||
      view.getUint32(start - 6) !== 0x45786966 ||
      view.getUint16(start - 2) !== 0
    )
      continue
    const byteOrder = view.getUint16(start)
    if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) continue
    const le = byteOrder === 0x4949
    if (view.getUint16(start + 2, le) !== 42) continue
    const dir = start + view.getUint32(start + 4, le)
    if (dir < start + 8 || dir + 2 > p) continue
    const n = Math.min(128, view.getUint16(dir, le))
    const fields = new Map<number, string>()
    for (let i = 0; i < n; i++) {
      const offset = dir + 2 + i * 12
      if (offset + 12 > p) break
      const tag = view.getUint16(offset, le)
      if (![271, 272, 306].includes(tag) || view.getUint16(offset + 2, le) !== 2) continue
      const size = view.getUint32(offset + 4, le)
      const pos = size <= 4 ? offset + 8 : start + view.getUint32(offset + 8, le)
      if (!size || size > 128 || pos + size > p) continue
      const text = Array.from(bytes.subarray(pos, pos + size)).filter((x) => x >= 32 && x < 127)
      fields.set(tag, String.fromCharCode(...text).trim())
    }
    return [271, 272, 306]
      .map((tag) => fields.get(tag))
      .filter(Boolean)
      .join(' · ')
  }
  return ''
}

export async function loadCameraInfo(src: string, signal: AbortSignal) {
  const cap = 128 * 1024
  const { data } = await apiClient.get<ReadableStream<Uint8Array>>(src, {
    signal,
    adapter: 'fetch',
    responseType: 'stream',
    headers: { Range: 'bytes=0-' + (cap - 1) },
  })
  const reader = data.getReader()
  const buffer = new Uint8Array(cap)
  let used = 0
  try {
    while (used < cap) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value.subarray(0, cap - used)
      buffer.set(chunk, used)
      used += chunk.length
    }
    return cameraInfo(buffer.subarray(0, used))
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
}
