'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')

test('A missing Chromium snapshot retries once and preserves real assertion failures', async t => {
  const child = require('node:child_process')
  const original = child.execFile
  t.after(() => {
    child.execFile = original
  })
  const snapshot = t.mock.fn((exe, args, options, cb) => cb(null, { stdout: '<pre id="results"></pre>' }))
  child.execFile = snapshot
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser() || /firefox/i.test(checks.browser())) return t.skip('Requires Chromium')
  const suite = JSON.stringify(
    ['ready', 'wrong'].map(name => ({ name, steps: [['attr', 'body', 'data-state', name]] }))
  )
  const results = await checks.run(suite, '<body data-state="ready"></body>')
  assert.equal(snapshot.mock.callCount(), 1)
  assert.deepEqual(
    results.map(r => r.passed),
    [true, false]
  )
})
