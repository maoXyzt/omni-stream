import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { defaultView } from '@/lib/card-view'
import { CardControls } from './CardControls'
import { RowActions } from './RowActions'

// Radix uses each mounted DialogTrigger as the return target on close.
function triggers(html: string) {
  return (html.match(/<button\b[^>]*>.*?<\/button>/gs) ?? [])
    .filter((button) => button.includes('aria-haspopup="dialog"'))
}

it('registers Fields as the dialog trigger even before a draft exists', () => {
  const html = renderToStaticMarkup(
    <CardControls view={defaultView} onChange={vi.fn()} names={['caption']} custom={false} />,
  )
  const buttons = triggers(html)
  expect(buttons).toHaveLength(1)
  expect(buttons[0]).toContain('Fields')
  expect(buttons[0]).toContain('aria-expanded="false"')
})

it('registers a distinct Raw JSON return target for each row, separate from copy', () => {
  const html = renderToStaticMarkup(<>
    <RowActions index={0} row={{}} />
    <RowActions index={1} row={{}} />
  </>)
  const buttons = triggers(html)
  expect(buttons).toHaveLength(2)
  for (const button of buttons) {
    expect(button).toContain('Raw JSON')
    expect(button).toContain('aria-expanded="false"')
  }
  const ids = buttons.map((button) => button.match(/aria-controls="([^"]+)"/)?.[1])
  expect(ids.every(Boolean)).toBe(true)
  expect(ids[0]).not.toBe(ids[1])
})
