'use strict'
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
module.exports = async function browser(html, read) {
  const checks = require('../../src/browser/checks.cjs')
  const legacy = process.env.AGORA_CHROME
  const legacyBrowser = legacy && path.isAbsolute(legacy) && fs.existsSync(legacy) ? legacy : undefined
  // Sandboxed srcdoc frames have no URL query. Supply the same seed as the historical trial.
  const page = html
    .replace('new URLSearchParams(location.search)', "new URLSearchParams('?seed=123')")
    .replace(
      '</body>',
      () =>
        '<script>' +
        read('browser-check.js').replace('__WIN__', read('win.json').replace(/^\uFEFF/, '')) +
        '</script></body>'
    )
  const views = []
  for (const viewport of [
    [1280, 850],
    [390, 844]
  ]) {
    const size = viewport.join(',')
    const suite = JSON.stringify([{ name: 'Browser ' + size, steps: [['attr', 'body', 'data-check', 'pass']] }])
    const [result] = await checks.run(suite, page, undefined, false, { viewport, legacyBrowser })
    assert(result.passed, size + ' browser test ' + result.error)
    views.push(size)
  }
  return views
}
