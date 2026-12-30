import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PreviewPane } from './rows-rules-dialog'

const sample = {
  sampleIndex: 20,
  sampleRow: { audio: 'review.mp3', station: 'Oslo' },
  renderCtx: { storage: 'workspace', fileKey: 'observations.jsonl', storageRoster: { status: 'loading' as const } },
}

it('unmounts media when the preview pane is hidden', () => {
  const validation = { ok: true as const, rules: [{ from: 'audio', show: 'audio' as const }] }
  const render = (visible: boolean) => renderToStaticMarkup(
    <PreviewPane {...sample} visible={visible} validation={validation} />,
  )
  expect(render(false)).toBe('')
  expect(render(true)).toContain('<audio')
})

it('previews empty rules with the default card and absolute row number', () => {
  const html = renderToStaticMarkup(<PreviewPane {...sample} visible validation={{ ok: true, rules: [] }} />)
  expect(html).toContain('#21')
  expect(html).toContain('Oslo')
  expect(html).not.toContain('<audio')
})
