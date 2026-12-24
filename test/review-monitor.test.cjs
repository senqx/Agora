'use strict'
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
test('Review monitor reports requests, expires stale activity and hides results until both arms close', async t => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'agora-review-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  process.env.AGORA_REVIEW_LABEL = 'gemma26'
  process.env.AGORA_REVIEW_DIR = dir
  delete process.env.AGORA_REVIEW_LOG
  const out = path.join(dir, 'gemma26')
  fs.mkdirSync(out)
  const put = (name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data))
  put('blind.json', {
    order: [1],
    actors: [{ id: 16 }, { id: 1 }],
    cases: [{ id: 1, goal: 'Example', source: 'check' }]
  })
  put('key.json', { 1: { answer: 'YES', expected: [1], actual: [1] } })
  const { snapshot } = require('../src/server/review.cjs')
  const track = require('../benchmarks/review/track.cjs')
  const marker = path.join(out, 'live.json')
  await track(marker, { id: 1, actor: 1, start: Date.now() }, async () => {
    assert.equal(snapshot().history[0].active, 1)
  })
  assert.equal(snapshot().history[0].active, undefined)
  put('gemma26/live.json', { id: 1, actor: 1, active: true, at: Date.now() - 20000 })
  assert.equal(snapshot().history[0].active, undefined)
  const ballot = { answer: 'YES', votes: [{ actor: 1, originalVote: 'YES', reason: 'private until complete' }] }
  put('gemma26/1-team.json', ballot)
  fs.writeFileSync(path.join(out, 'requests.jsonl'), '{"id":1,"actor":1,"raw":"secret"}\n{"id":')
  const pending = snapshot().history[0]
  assert.deepEqual(pending.returned, [1])
  assert(!pending.truth && !pending.votes && !pending.expected)
  assert(!JSON.stringify(snapshot()).includes('secret'))
  put('gemma26/1-solo.json', { answer: 'NO', votes: [{ actor: 16, originalVote: 'NO' }] })
  put('gemma26/1-team.json', { ...ballot, votes: [] })
  assert.equal(snapshot().count, 0)
  assert.equal(snapshot().history[0].truth, undefined)
  put('gemma26/1-team.json', ballot)
  const done = snapshot()
  assert.equal(done.count, 1)
  assert.equal(done.team, 1)
  assert.equal(done.solo, 0)
  assert.equal(done.history[0].votes[0].reason, 'private until complete')
})
test('Portable installations include the review monitor', () => {
  const { runtime } = require('../src/models/registry.cjs')
  for (const file of ['src/server/review.cjs', 'web/review.html']) assert.ok(runtime.includes(file), file)
})
test('Monitor failure does not cancel inference and a failed call clears its heartbeat', async t => {
  const track = require('../benchmarks/review/track.cjs')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'agora-heartbeat-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'live.json')
  assert.equal(await track(path.join(dir, 'missing', 'live.json'), {}, () => 42), 42)
  await assert.rejects(
    track(file, {}, () => {
      throw Error('unavailable')
    }),
    /unavailable/
  )
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).active, false)
})
