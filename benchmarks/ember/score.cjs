'use strict'
// Scores saved Ember Tiles versions with ten private browser checks: node benchmarks/ember/score.cjs FILE...
// The checks use only the interface in tests.json, which every condition receives before work starts.
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const checks = require('../../src/browser/checks.cjs')
const empty = [0, 0, 0, 0]
const load = (board, extra = {}) => ['load', 'agora', JSON.stringify({ board, score: 0, spawn: false, ...extra })]
const pair = [empty, [0, 8, 8, 0], empty, empty],
  column = [empty, [0, 8, 0, 0], [0, 8, 0, 0], empty]
const direction = (name, board, key, path) => ({
  name,
  steps: [load(board), ['key', 'document', key], ['state', path, 16], ['state', 'score', 16]]
})
const blocked = [
  [8, 16, 8, 16],
  [16, 8, 16, 8],
  [8, 16, 8, 16],
  [16, 8, 16, 8]
]
const suite = [
  {
    name: 'Start',
    steps: [
      ['state', 'tiles', 2],
      ['state', 'score', 0]
    ]
  },
  direction('Left', pair, 'ArrowLeft', 'board.1.0'),
  direction('Right', pair, 'ArrowRight', 'board.1.3'),
  direction('Up', column, 'ArrowUp', 'board.0.1'),
  direction('Down', column, 'ArrowDown', 'board.3.1'),
  {
    name: 'One merge only',
    steps: [
      load([[8, 8, 16, 0], empty, empty, empty]),
      ['key', 'document', 'ArrowLeft'],
      ['state', 'board.0', [16, 16, 0, 0]]
    ]
  },
  {
    name: 'Win',
    steps: [
      load([[1024, 1024, 0, 0], empty, empty, empty]),
      ['key', 'document', 'ArrowLeft'],
      ['state', 'score', 2048],
      ['state', 'won', true],
      ['visible', '#message', true]
    ]
  },
  {
    name: 'Reset',
    steps: [
      load([[2, 4, 8, 16], empty, empty, empty], { score: 120 }),
      ['click', '#new'],
      ['state', 'score', 0],
      ['state', 'tiles', 2]
    ]
  },
  {
    name: 'Theme',
    steps: [
      load([[2, 0, 0, 0], empty, empty, empty], { theme: 'dark' }),
      ['click', '#theme'],
      ['state', 'theme', 'light'],
      ['click', '#theme'],
      ['state', 'theme', 'dark']
    ]
  },
  {
    name: 'Game over',
    steps: [load(blocked), ['key', 'document', 'ArrowLeft'], ['state', 'over', true], ['visible', '#message', true]]
  }
]
async function score(file) {
  const html = fs.readFileSync(file, 'utf8')
  const results = await checks.run(JSON.stringify(suite), html)
  return {
    file,
    sha256: createHash('sha256').update(html).digest('hex'),
    passed: results.filter(x => x.passed).length,
    total: suite.length,
    checks: results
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
