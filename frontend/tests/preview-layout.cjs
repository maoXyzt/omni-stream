// Optional browser regression. Run after pnpm build with Playwright on NODE_PATH:
// node tests/preview-layout.cjs [dist]. CHROME_BIN can select a system Chrome.
const assert = require('node:assert/strict')
const path = require('node:path')
const { chromium } = require('playwright')

const dist = process.argv[2] || path.join(__dirname, '../dist')
const files = ['a.parquet', 'first.svg', 'first_result.svg', 'second.svg', 'second_result.svg']
const origin = 'http://localhost'

async function verify(browser) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  page.setDefaultTimeout(5000)
  const button = name => page.getByRole('button', { name, exact: true })
  const base = origin + '/s/data/'
  // No storage or backend required. Use the production CSS and actual router.
  await page.route('**/*', route => {
    const { pathname, origin: host } = new URL(route.request().url())
    if (host !== origin) return route.abort()
    if (pathname === '/api/storages') return route.fulfill({ json: {
      storages: [{ name: 'data', type: 'local', valid: true, writeable: false }],
    } })
    if (pathname === '/api/list') return route.fulfill({ json: {
      entries: files.map(key => ({ key, is_dir: false, size: 100, last_modified: null })), next_token: null,
    } })
    if (pathname.startsWith('/api/proxy/')) return route.fulfill({
      contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"/>',
    })
    if (pathname.startsWith('/api/')) return route.fulfill({ json: {} })
    const asset = pathname.startsWith('/assets/') ? 'assets/' + path.basename(pathname) : 'index.html'
    return route.fulfill({ path: path.join(dist, asset) })
  })
  await page.goto(base)
  const suffix = page.getByText('.parquet', { exact: true })
  await suffix.waitFor()
  await page.evaluate(() => document.fonts.ready)
  assert(await suffix.evaluate(el => el.clientWidth >= el.scrollWidth), 'short name clipped')

  await page.setViewportSize({ width: 390, height: 844 })
  await button('Filter').click()
  await page.getByLabel('Filter this page by name').fill('first')
  await page.getByText('.parquet', { exact: true }).waitFor({ state: 'hidden' })
  await button('Clear filters on this page').click()
  await suffix.waitFor()
  await page.getByRole('button', { name: /^Sort by/ }).click()
  await page.getByRole('menuitemradio', { name: 'Size' }).click()
  await page.getByRole('button', { name: /^Sort by size/i }).waitFor()

  await button('More actions').click()
  await page.getByRole('menuitem', { name: 'Open as dataset' }).click()
  await page.waitForURL(url => url.pathname === '/dataset/data/' && url.searchParams.has('images'))
  await page.reload()
  await page.locator('article img').first().waitFor()
  const shared = new URL(page.url())
  await button('Back to file browser').click()
  await page.waitForURL(base)
  shared.searchParams.set('matrix', '[]')
  await page.goto(shared.href)
  const tiles = page.locator('[data-grid-tile] button:has(> img)')
  await tiles.nth(3).waitFor()
  await page.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})))
  })
  const target = tiles.nth(3)
  const before = await target.boundingBox()
  await tiles.nth(2).click()
  await button('Clear reference #2 · image').waitFor()
  assert.deepEqual(await target.boundingBox(), before, 'choosing A moved the target for B')
  await page.touchscreen.tap(before.x + 30, before.y + 20)
  assert.equal(await page.getByLabel('Image B', { exact: true }).getAttribute('title'), '#2 · result')
}

chromium.launch({ executablePath: process.env.CHROME_BIN }).then(async browser => {
  try { await verify(browser) } finally { await browser.close() }
}).catch(error => { console.error(error); process.exitCode = 1 })
