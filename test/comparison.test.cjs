'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { compile, validateSpec } = require('../src/workflow/scenarios.cjs')
const checks = require('../src/browser/checks.cjs')
const compare = require('../benchmarks/comparison/arms.cjs')

for (const task of ['ledger', 'slots'])
  test(task + ' comparison isolates reviews and preserves the pilot on failed repairs', async () => {
    const fixture = '../benchmarks/comparison/' + task + '/'
    const suite = validateSpec(require(fixture + 'tests.json')).scenarios.map(compile)
    const hidden = require(fixture + 'heldout.json')
    assert.equal(suite.length, 5)
    assert.equal(hidden.length, 10)
    checks.parse(JSON.stringify([...suite, ...hidden]))
    const order = ['solo', 'soloVerified', 'direct', 'verified']
    const baseline = require(fixture + 'gemma.json')
    for (const id of ['pilot', ...order]) {
      const row = baseline.find(x => x.id === id)
      assert.equal(row.all, row.public + row.hidden)
    }
    const files = new Map([['pilot.html', 'original']])
    let reviews = 0,
      patches = 0
    await compare({
      plan: { task, order },
      get: k => files.get(k),
      read: k => files.get(k),
      has: k => files.has(k),
      put: (k, v) => files.set(k, v),
      hash: x => x,
      log: () => {},
      suite: JSON.stringify(suite),
      base: 'brief',
      checks: {
        run: async (source, html) => {
          assert.deepEqual(JSON.parse(source), suite)
          return suite.map(({ name }, i) => ({
            name,
            passed: html === 'original' ? i !== 0 : i !== 1,
            error: 'fixture observation'
          }))
        }
      },
      call: async (id, prompt, limit) => {
        const arm = id.split('-')[0]
        assert.equal(prompt.includes('fixture observation'), arm === 'verified' || arm === 'soloVerified')
        if (id.endsWith('Fix')) {
          patches++
          assert.equal(limit, 1600)
          return JSON.stringify({ edits: [{ find: 'original', replace: 'revised' }] })
        }
        reviews++
        assert.equal(limit, arm.startsWith('solo') ? 900 : 300)
        assert(!prompt.includes('prior ballot'))
        return JSON.stringify({
          vote: 'NO',
          reason: 'prior ballot',
          fix: 'change',
          source: 'original',
          expected: 'x',
          observed: 'y',
          cause: 'prior ballot',
          probe: 'test'
        })
      }
    })
    assert.equal(reviews, 8)
    assert.equal(patches, 4)
    for (const arm of order) {
      assert.equal(files.get(arm + '.json').decision, 'rejected')
      assert.equal(files.get('frozen.json')[arm], 'original')
      assert.equal(files.get('frozen.json')[arm + '-candidate'], 'revised')
    }
  })
