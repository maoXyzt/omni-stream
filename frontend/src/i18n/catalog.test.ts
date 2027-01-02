import { expect, it } from 'vitest'
import { browser } from './browser'
import { dataset } from './dataset'
import { preview } from './preview'

it('keeps display placeholders valid across the feature catalogs', () => {
  const known = new Set<string>()
  for (const catalog of [browser, dataset, preview]) {
    for (const [english, chinese] of Object.entries(catalog)) {
      expect(known.has(english), english).toBe(false)
      known.add(english)
      expect(chinese.trim(), english).not.toBe('')
      for (const token of chinese.match(/\{\d+\}/g) ?? []) {
        expect(english, chinese).toContain(token)
      }
      // English plural suffixes are omitted in Chinese. Keep all counts and user values.
      const required = english.replace(/\b(file|page|column|item|line|node|preset|fit|issue|field|rule|image)\{[12]\}/g, '$1')
      for (const token of required.match(/\{\d+\}/g) ?? []) {
        expect(chinese, english).toContain(token)
      }
    }
  }
})
