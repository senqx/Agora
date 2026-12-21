/* global window, document, getComputedStyle, game, KeyboardEvent */
'use strict'
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const checks = require('../../src/browser/checks.cjs')
// Keep the original ten coupled checks and both historic message selectors.
function collect() {
  const team = typeof window.loadFixture === 'function'
  const score = () => +document.querySelector('#score').textContent
  const grid = () => Array.from(document.querySelectorAll('.tile'), t => Number(t.textContent) || 0)
  function visible(el) {
    for (; el; el = el.parentElement) {
      const s = getComputedStyle(el)
      if (s.display === 'none' || s.visibility === 'hidden' || s.opacity === '0') return false
    }
    return true
  }
  const out = [],
    record = (name, ok, actual) => out.push({ name, ok, actual })
  const start = grid()
  record('Start', start.length === 16 && start.filter(Boolean).length === 2 && score() === 0, start)
  function set(pairs) {
    const grid = Array.from({ length: 4 }, () => [0, 0, 0, 0])
    for (const [i, n] of pairs) grid[i >> 2][i % 4] = n
    const data = { grid, score: 0, gameOver: false, win: false }
    if (team) window.loadFixture(data)
    else game.loadFixture(data)
  }
  function key(dir) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Arrow' + dir, bubbles: true }))
  }
  for (let [dir, next, target] of [
    ['Left', 6, 4],
    ['Right', 6, 7],
    ['Up', 9, 1],
    ['Down', 9, 13]
  ]) {
    set([
      [5, 8],
      [next, 8]
    ])
    key(dir)
    record(dir, grid()[target] === 16 && score() === 16, [grid().indexOf(16), score()])
  }
  set([
    [0, 8],
    [1, 8],
    [2, 16]
  ])
  key('Left')
  record('One merge only', grid()[0] === 16 && grid()[1] === 16 && score() === 16, [grid().slice(0, 4), score()])
  set([
    [0, 1024],
    [1, 1024]
  ])
  key('Left')
  let msg = document.querySelector(team ? '#message, #msg' : '#status-msg')
  record('Win', grid().includes(2048) && score() === 2048 && visible(msg) && /win/i.test(msg.textContent), [
    score(),
    msg.textContent,
    grid().indexOf(2048),
    visible(msg)
  ])
  const btn = pattern => Array.from(document.querySelectorAll('button')).find(b => pattern.test(b.innerText))
  btn(/New Game/).click()
  record('Reset', score() === 0 && grid().filter(Boolean).length === 2, [score(), grid().filter(Boolean).length])
  const attr = () => document.body.getAttribute('data-theme')
  let theme = attr()
  btn(/Toggle Theme/).click()
  let changed = attr()
  btn(/Toggle Theme/).click()
  record('Theme', changed !== theme && attr() !== changed, [theme, changed, attr()])
  set([8, 16, 8, 16, 16, 8, 16, 8, 8, 16, 8, 16, 16, 8, 16, 8].map((x, i) => [i, x]))
  key('Left')
  record('Game over', visible(msg) && /game over/i.test(msg.textContent), msg.textContent)
  return out
}

async function score(file) {
  const html = fs.readFileSync(file, 'utf8')
  const suite = Array.from({ length: 10 }, (_, i) => ({
    name: ['start', 'left', 'right', 'up', 'down', 'single merge', 'win', 'reset', 'theme', 'game over'][i],
    steps: [['text', '#result' + i, 'PASS']]
  }))
  const injected =
    '<script>{try{const rows=(' +
    collect +
    ')();for(const [i,row] of rows.entries()){const e=document.createElement("span");e.id="result"+i;e.textContent=row.ok?"PASS":JSON.stringify(row);document.body.appendChild(e)}}catch(e){document.body.textContent=e.message;throw e}}</script>'
  const result = await checks.run(JSON.stringify(suite), html + injected)

  return {
    file,
    sha256: createHash('sha256').update(html).digest('hex'),
    passed: result.filter(x => x.passed).length,
    total: suite.length,
    checks: result
  }
}
async function main(files) {
  if (!files.length) throw Error('Supply one or more paths to saved HTML artifacts.')
  const reports = []
  for (const file of files) reports.push(await score(file))
  console.log(JSON.stringify(reports, null, 2))
}
main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
