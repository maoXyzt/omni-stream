import { translate } from '@/i18n'
import type { FileEntry, StorageDescriptor } from '@/types/storage'
import { getSidebarEntryRoute } from './route-path'
import { absolutePathOf } from './path'
import { hasUriScheme, resolveStorageUri } from './resolve-uri'

export function pathTargets(
  input: string,
  active?: StorageDescriptor,
  roster: StorageDescriptor[] = [],
) {
  if (!hasUriScheme(input)) return active ? [active] : []
  const matches = roster.filter((s) => s.valid && s.s3 && resolveStorageUri(input, s).ok)
  return matches.sort((a, b) => Number(!a.s3?.bucket) - Number(!b.s3?.bucket))
}

export function previewLink(origin: string, storage: string, entry: FileEntry) {
  const route = getSidebarEntryRoute({
    storage,
    key: entry.key,
    type: entry.is_dir ? 'folder' : 'file',
  })
  return origin + route.pathname + route.search
}

export function fileCopies(storage: string, entry: FileEntry, origin: string, raw: string) {
  const options = [
    [translate("Relative path"), entry.key],
    [translate("Storage path"), storage + ':/' + entry.key],
    [translate("Preview URL"), previewLink(origin, storage, entry)],
  ]
  if (!entry.is_dir)
    options.push(
      [
        'Python (requests)',
        'import requests\nresponse = requests.get(' +
          JSON.stringify(raw) +
          ', stream=True, timeout=30)\nresponse.raise_for_status()',
      ],
      ['curl', 'curl --fail --globoff -- ' + "'" + raw.replaceAll("'", "'\\''") + "'"],
    )
  return options
}

export function pathLists(entries: FileEntry[], storage?: StorageDescriptor) {
  const keys = entries.map((e) => e.key)
  const formats = [
    [translate("Relative paths"), keys.join('\n')],
    [translate("JSON / Python list"), JSON.stringify(keys, null, 2)],
  ]
  if (storage?.s3) formats.push(['S3 URIs', keys.map((k) => absolutePathOf(storage, k)).join('\n')])
  return formats
}

export function csvField(value: string) {
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function manifest(storage: string, entries: FileEntry[]) {
  return [
    'storage,key,type,bytes,last_modified',
    ...entries.map((e) =>
      [
        csvField(storage),
        csvField(e.key),
        e.is_dir ? 'folder' : 'file',
        e.size,
        csvField(e.last_modified ?? ''),
      ].join(','),
    ),
  ].join('\r\n')
}

export function downloadManifest(storage: string, entries: FileEntry[]) {
  downloadBlob(new Blob([manifest(storage, entries)], { type: 'text/csv;charset=utf-8' }), 'files.csv')
}

export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.append(a)
  try {
    a.click()
  } finally {
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 30000)
  }
}

// A page filter can hide a selected file without clearing its checkbox.
export function selectedForExport(page: FileEntry[], selected: ReadonlySet<string>) {
  return page.filter((entry) => selected.has(entry.key))
}
