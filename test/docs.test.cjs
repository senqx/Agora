'use strict'
// Every relative link in the Markdown documentation reaches an existing file and heading.
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { repo } = require('./helpers.cjs')
const ignored = new Set(['.git', 'node_modules', 'data', 'runs', 'Orbit-benchmark-results'])
function markdownFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(folder, entry.name)
    if (entry.isDirectory())
      return ignored.has(entry.name) || entry.name.startsWith('agora-test-') ? [] : markdownFiles(file)
    return entry.name.endsWith('.md') ? [file] : []
  })
}
// Text outside fenced code blocks. Links inside code samples are examples.
const prose = file => fs.readFileSync(file, 'utf8').replace(/```[\s\S]*?```/g, '')
// GitHub heading anchors: lowercase, punctuation removed, spaces become hyphens, repeats get a suffix.
function anchors(file) {
  const seen = new Map()
  const result = new Set()
  for (const [, heading] of prose(file).matchAll(/^#{1,6} +(.+)$/gm)) {
    const slug = heading
      .trim()
      .toLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .replace(/ /g, '-')
    const repeats = seen.get(slug) || 0
    seen.set(slug, repeats + 1)
    result.add(repeats ? slug + '-' + repeats : slug)
  }
  return result
}
test('Documentation links resolve to existing files and headings', () => {
  const broken = []
  for (const file of markdownFiles(repo))
    for (const [, markdown, html] of prose(file).matchAll(/\]\(([^)\s]+)\)|href="([^"]+)"/g)) {
      const link = markdown || html
      if (/^(?:https?:|mailto:)/.test(link)) continue
      const [target, anchor] = link.split('#')
      const resolved = target ? path.resolve(path.dirname(file), decodeURI(target)) : file
      const name = path.relative(repo, file) + ' → ' + link
      if (!fs.existsSync(resolved)) broken.push(name)
      else if (anchor && resolved.endsWith('.md') && !anchors(resolved).has(anchor)) broken.push(name)
    }
  assert.deepEqual(broken, [])
})
