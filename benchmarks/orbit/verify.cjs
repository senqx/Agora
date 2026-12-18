'use strict'
// Withheld, black-box checks for the optional Orbit interface. This file never
// runs inside the product and is not a team prompt or part of its test suite.
const { readFileSync } = require('node:fs')
const checks = require('../../src/browser/checks.cjs')
const storage = require('../../src/storage/storage.cjs')
function cases() {
  const fixture = (data, score = 0) => [
    'fixture',
    'body',
    JSON.stringify({ cells: Array.from({ length: 16 }, (_, i) => data[i] || 0), score })
  ]
  const key = d => ['key', 'body', 'Arrow' + d]
  const cell = (n, value) => ['attr', '#sky .slot:nth-child(' + (n + 1) + ')', 'data-value', String(value)]
  const occupied = n => ['count', '#sky .slot:not([data-value="0"])', n]
  const score = n => ['text', '#points', String(n)]
  const theme = s => ['attr', 'html', 'data-theme', s]
  const status = text => ['text', '#notice', text]
  const tests = []
  const add = (name, ...steps) => tests.push({ name, steps })
  for (let i = 1; i <= 4; i++) add('Fresh board ' + i, ['count', '#sky .slot', 16], occupied(2), score(0))
  add('No-op preserves board', fixture([2, 4], 9), key('Left'), occupied(2), cell(0, 2), cell(1, 4), score(9))
  add('Gap, merge and spawn', fixture([2, 0, 2, 4], 6), key('Left'), cell(0, 4), cell(1, 4), occupied(3), score(10))
  add('No chain merge', fixture([2, 2, 4, 0]), key('Left'), cell(0, 4), cell(1, 4), occupied(3), score(4))
  add('Two pairs', fixture([2, 2, 2, 2]), key('Right'), cell(3, 4), cell(2, 4), occupied(3), score(8))
  add('Downward merge', fixture({ 2: 8, 10: 8 }), key('Down'), cell(14, 16), occupied(2), score(16))
  add('Column merge', fixture({ 5: 16, 13: 16 }), key('Up'), cell(1, 32), occupied(2), score(32))
  add('Move without merge', fixture({ 5: 8 }), key('Right'), cell(7, 8), occupied(2), score(0))
  add(
    'No action for unmapped key',
    fixture([8, 8]),
    ['key', 'body', 'x'],
    cell(0, 8),
    cell(1, 8),
    occupied(2),
    score(0)
  )
  const win = [fixture([1024, 1024]), key('Left')]
  add('Win', ...win, cell(0, 2048), score(2048), status('You win'))
  add('Restart after win', ...win, ['click', '#again'], occupied(2), score(0), status(''))
  add(
    'No moves remain',
    fixture([8, 8, 32, 64, 32, 64, 16, 32, 16, 32, 64, 16, 32, 64, 16, 32]),
    key('Left'),
    status('Game over'),
    ['visible', '#notice', true]
  )
  add('Theme round trip', theme('light'), ['click', '#theme'], theme('dark'), ['click', '#theme'], theme('light'))
  for (const [direction, dest] of [
    ['left', 4],
    ['right', 7],
    ['up', 1],
    ['down', 13]
  ])
    add('Swipe ' + direction, fixture({ 5: 8 }), ['swipe', '#sky', direction], cell(dest, 8), occupied(2), score(0))
  add(
    'Numbered moon is visible',
    fixture({ 6: 128 }),
    key('Right'),
    ['visible', '#sky .slot:nth-child(8)', true],
    ['text', '#sky .slot:nth-child(8)', '128']
  )
  add('Winning number is printed', ...win, ['text', '#sky .slot:nth-child(1)', '2048'], ['visible', '#notice', true])
  return tests
}
// One legal move on a full board. A distinct pair replaces two cells of a
// checkerboard so there is no unrelated move that can hide a boundary bug.
function edges() {
  const tests = []
  for (let i = 0; i < 16; i++) {
    for (const [gap, dir] of [
      [1, 'Left'],
      [4, 'Up']
    ]) {
      if (gap === 1 ? i % 4 === 3 : i >= 12) continue
      const cells = Array.from({ length: 16 }, (_, j) => ((Math.floor(j / 4) + j) % 2 ? 4 : 2))
      cells[i] = cells[i + gap] = 16
      tests.push({
        name: 'Only legal pair at ' + i + ' and ' + (i + gap),
        steps: [
          ['fixture', 'body', JSON.stringify({ cells, score: 0 })],
          ['text', '#notice', ''],
          ['key', 'body', 'Arrow' + dir],
          ['text', '#points', '32']
        ]
      })
    }
  }
  return tests
}
async function verify(id, ver) {
  const r = JSON.parse(readFileSync(storage.journal(id), 'utf8'))
  const e = r.events.findLast(x => x.type === 'Submitted' && (!ver || x.version === ver))
  if (!e) throw Error('No submitted build yet.')
  const html = readFileSync(storage.artifact(id, e.session, e.version), 'utf8')
  if (checks.hash(html) !== e.digest) throw Error('Candidate digest mismatch')
  const results = [],
    suite = [...cases(), ...edges()]
  for (let i = 0; i < suite.length; i += 8)
    results.push(...(await checks.run(JSON.stringify(suite.slice(i, i + 8)), html)))
  const passed = results.filter(row => row.passed).length
  return {
    project: id,
    session: e.session,
    version: e.version,
    sha256: e.digest,
    accepted: r.events.some(x => x.type === 'Approved' && x.digest === e.digest),
    passed,
    total: results.length,
    results
  }
}
if (require.main === module)
  verify(Number(process.argv[2]), Number(process.argv[3]))
    .then(report => {
      console.log(JSON.stringify(report, null, 2))
      if (report.passed !== report.total) process.exitCode = 1
    })
    .catch(error => {
      console.error(error.message)
      process.exitCode = 2
    })
module.exports = { cases, edges, verify }
