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
  const buttons = html.match(/<button[^>]*>/g) ?? []
  expect(buttons).toHaveLength(4)
  for (const button of buttons) expect(button).toContain('type="button"')
})

it('promotes late captions and summarizes large arrays without printing their elements', () => {
  const html = render({ embedding: Array(100).fill(98765), id: 1, caption: 'a caption' })
  expect(html.indexOf('a caption')).toBeLessThan(html.indexOf('>id<'))
  expect(html).toContain('[100 items]')
  expect(html).not.toContain('98765')
  expect(html).toContain('Raw JSON')
  expect(html).toContain('Copy row 21 JSON')
})

it('uses the shared order, skips hidden data and handles missing literal fields safely', () => {
  const html = renderToStaticMarkup(<DefaultRowCard index={0} ctx={ctx}
    row={{ caption: 'second', 'a.b': 'first', private: 'secret' }}
    view={{ layout: 'grid', fields: ['a.b', 'caption', 'constructor'], size: 'l' }} />)
  expect(html).toContain('>first<')
  expect(html.indexOf('>first<')).toBeLessThan(html.indexOf('>second<'))
  expect(html).toContain('—')
  expect(html).not.toContain('secret')
  expect(html).not.toContain('Show 1 more')
})

it('leaves custom rules in control until fields are explicitly selected', () => {
  const card = (fields: string[] | null) => renderToStaticMarkup(
    <DefaultRowCard index={0} ctx={ctx} row={{ id: 'sample' }} view={{ layout: 'compact', size: 's', fields }}>
      <div>Custom widget</div>
    </DefaultRowCard>)
  expect(card(null)).not.toContain('sample')
  expect(card(null)).toContain('Custom widget')
  expect(card(['id'])).toContain('sample')
  expect(card(['id'])).toContain('Custom widget')
})
