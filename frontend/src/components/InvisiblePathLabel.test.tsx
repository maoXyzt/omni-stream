import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { InvisiblePathLabel } from '@/components/InvisiblePathLabel'

describe('InvisiblePathLabel', () => {
  it('keeps the path text accessible and labels only the warning icon', () => {
    const markup = renderToStaticMarkup(
      <InvisiblePathLabel value={'info\u200b'} showInvisible={false} />,
    )

    expect(markup).toContain('info\u200b')
    expect(markup).toContain('role="img"')
    expect(markup).toContain(
      'aria-label="Contains invisible characters: U+200B ZERO WIDTH SPACE"',
    )
    expect(markup.match(/aria-label=/g)).toHaveLength(1)
  })

  it('renders a visible code point marker when enabled', () => {
    const markup = renderToStaticMarkup(
      <InvisiblePathLabel value={'info\u200b'} showInvisible />,
    )

    expect(markup).toContain('info⟦U+200B⟧')
  })
})

it('preserves the last extension and full name without splitting folders or invisible markers', () => {
  const render = (value: string, keepExtension = true) => renderToStaticMarkup(
    <InvisiblePathLabel value={value} keepExtension={keepExtension} showInvisible />,
  )
  const name = 'training.run.000213.parquet'
  expect(render(name)).toContain('title="' + name + '"')
  expect(render(name)).toContain('>.parquet</span>')
  expect(render(name, false)).toContain('>' + name + '</span>')
  expect(render('a.parquet')).toContain('>.parquet</span>')
  expect(render('.env')).toContain('>.env</span>')
  expect(render('file\u200b.png')).toContain('file⟦U+200B⟧.png')
})
