// Node 24, no package installation required.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseTemplate } from '../frontend/src/lib/view-template.ts'
import { parseIndex, summarize, templatePath } from '../frontend/src/lib/template-index.ts'

const root = new URL('./', import.meta.url)
const read = url => readFileSync(url, 'utf8').replace(/\r\n/g, '\n')
const entries = readdirSync(root, { recursive: true }).map(path => path.replaceAll('\\', '/'))
  .filter(path => path.endsWith('.json') && path !== 'index.json').sort().map(path => {
    if (!templatePath.test(path)) throw new Error('Invalid template path: ' + path)
    const text = read(new URL(path, root))
    const version = createHash('sha256').update(text).digest('hex').slice(0, 16)
    return { path, version, summary: summarize(parseTemplate(text)) }
  })
const output = JSON.stringify(entries, null, 2) + '\n'
parseIndex(output)
const index = new URL('index.json', root)
if (process.argv.includes('--check')) {
  if (read(index) !== output) throw new Error('Run node templates/index.mjs and commit templates/index.json')
} else writeFileSync(index, output)
