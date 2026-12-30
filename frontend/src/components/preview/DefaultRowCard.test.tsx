import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DefaultRowCard } from './DefaultRowCard'
import type { RenderContext } from './rows-widgets'

const ctx: RenderContext = {
  fileKey: 'observations.jsonl',
  storage: 'demo',
  storageRoster: { status: 'loading' },
}

function render(row: Record<string, unknown>) {
  return renderToStaticMarkup(<DefaultRowCard row={row} index={20} ctx={ctx} />)
}

describe('default cards', () => {
  it('shows literal keys and distinguishes zero, false, null and empty strings', () => {
    const html = render({ 'station.id': 0, active: false, humidity: null, notes: '' })
    for (const value of ['#21', 'station.id', '>0<', '>false<', '—', '&quot;&quot;']) {
      expect(html).toContain(value)
    }
  })

  it('does not embed media or render untrusted Markdown on initial display', () => {
    const html = render({
      image: 'https://example.invalid/photo.png',
      video: 'movie.mp4',
      audio: 'audio.mp3',
      markdown: '![example](https://example.invalid/image.png)',
    })
    expect(html).not.toMatch(/<(img|video|audio|iframe)\b/)
    expect(html).toContain('Preview image')
    expect(html).toContain('Preview markdown')
  })

  it('defers fields beyond the initial limit and handles empty records', () => {
    const row = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`field${i}`, i]))
    const html = render(row)
    expect(html).toContain('field7')
    expect(html).not.toContain('field8')
    expect(html).toContain('Show 2 more fields')
    expect(render({})).toContain('Empty record')
  })
})

it('keeps both field preview and extra-field controls from submitting a parent form', () => {
  const html = render({ image: 'photo.jpg', a: 1, b: 2, c: 3, d: 4, e: 5, f: 6, g: 7, h: 8 })
  expect(html).toContain('Preview image')
  expect(html).toContain('Show 1 more fields')
  expect(html.match(/<button type="button"/g)).toHaveLength(2)
})
