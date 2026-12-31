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
  expect(buttons).toHaveLength(5)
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

it('renders conversation turns, preference pairs and nested metadata without loading external images', () => {
  const row = {
    messages: [{ role: 'user', content: [{ text: 'before' }, { image_url: { url: 'https://example.org/x.jpg' } }, { text: 'after' }] }],
    chosen: 'keep', rejected: 'discard', info: { score: 0.95 },
  }
  const images = { fields: ['↳ messages[].content[].image_url'], baseFor: () => ({ ok: true as const, prefix: '',
    target: { name: 'data', type: 'local' as const, valid: true, writeable: false } }), onRepair: () => {} }
  const html = renderToStaticMarkup(<DefaultRowCard index={0} row={row} ctx={ctx} images={images}
    view={{ layout: 'conversation', fields: ['↳ info.score'], size: 'm' }} />)
  expect(html).not.toContain('<img')
  expect(html).toContain('Load external image')
  expect(html.indexOf('before')).toBeLessThan(html.indexOf('Load external image'))
  expect(html.indexOf('after')).toBeGreaterThan(html.indexOf('Load external image'))
  for (const value of ['Chosen', 'Rejected', 'keep', 'discard', '0.95']) expect(html).toContain(value)
})

it('falls back to regular fields when a conversation page includes a non-chat row', () => {
  const html = renderToStaticMarkup(<DefaultRowCard index={0} row={{ note: 'other record' }} ctx={ctx}
    view={{ layout: 'conversation', fields: null, size: 'm' }} />)
  expect(html).toContain('other record')
})

it('only shows a non-submitting conversation overflow action when the viewer is available', () => {
  const row = { messages: [{ role: 'user', content: 'Describe these.' }], images: Array(5).fill('a.jpg') }
  const images = { fields: ['images'], baseFor: () => ({ ok: true as const, prefix: '',
    target: { name: 'data', type: 'local' as const, valid: true, writeable: false } }), onRepair: () => {} }
  function card(onOpen?: () => void) {
    return renderToStaticMarkup(<DefaultRowCard index={0} row={row} ctx={ctx} images={images} onOpen={onOpen}
      view={{ layout: 'conversation', fields: null, size: 'm' }} />)
  }
  expect(card()).not.toContain('+1 images')
  expect(card(() => {})).toMatch(/<button type="button"[^>]*>\+1 images/)
})

it('renders pinned metadata even when excluded from the body', () => {
  const html = renderToStaticMarkup(<DefaultRowCard index={0} ctx={ctx} row={{ score: 0, caption: 'text' }}
    view={{ layout: 'grid', fields: ['caption'], size: 's', pins: ['score'] }} />)
  expect(html).toContain('score: 0')
  expect(html.indexOf('score')).toBeLessThan(html.indexOf('Raw JSON'))
})
