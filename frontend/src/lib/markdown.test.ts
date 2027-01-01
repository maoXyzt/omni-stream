// @vitest-environment jsdom
import { expect, it } from 'vitest'

import { renderMarkdown } from './markdown'

it.each([true, false])('sanitizes storage Markdown after rendering (gfm=%s)', (gfm) => {
  const source = [
    '[Guide](https://example.org/guide)',
    '<img src="photo.jpg" onerror="bad()" style="display:none">',
    '<form><input type="submit"></form>',
    '<iframe src="about:blank"></iframe>',
    '<script>bad()</script>',
    '<a href="javascript:bad()">unsafe</a>',
  ].join('\n\n')
  const root = document.createElement('div')
  root.innerHTML = renderMarkdown(source, { gfm })
  expect(root.querySelector('a')?.getAttribute('href')).toBe('https://example.org/guide')
  expect(root.querySelector('img')?.getAttribute('src')).toBe('photo.jpg')
  expect(root.querySelector('form, iframe, script, [onerror], [style]')).toBeNull()
  expect(root.querySelector('a[href^="javascript:"]')).toBeNull()
})
