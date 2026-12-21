const test = require('node:test'),
  assert = require('node:assert/strict')
const { repo, installation } = require('./helpers.cjs')
const { assess, validate } = require('../src/models/smoke.cjs')
const cases = Array.from({ length: 8 }, (_, i) => ({ text: 'decision ' + i, yes: i < 4 }))
test('reject unbalanced, duplicated and unlabeled smoke cases', () => {
  for (const x of [cases.slice(0, 4), cases.concat(cases), [{}, ...cases.slice(1)]]) assert.throws(() => validate(x))
})
test('even and odd rosters, separate sensitivity floors, and missing votes', () => {
  const agents = Array.from({ length: 21 }, () => ({ answers: cases.map(c => c.yes) }))
  assert.equal(assess(cases, agents.slice(1)).team.percent, 100)
  const divided = agents.slice(1).map((a, i) => ({ answers: a.answers.map(answer => (i < 10 ? answer : !answer)) }))
  assert.ok(assess(cases, divided).outcomes.every(value => value === null))
  agents[0].answers[0] = agents[0].answers[1] = false
  const first = assess(cases, agents)
  assert.equal(first.team.percent, 100)
  assert.equal(first.results[0].percent, 75)
  assert.equal(first.review, true)
  agents[0].answers[1] = true
  agents[0].answers[4] = true
  assert.equal(assess(cases, agents).review, false)
  agents[20].answers[3] = null
  assert.equal(assess(cases, agents).outcomes[3], null)
  assert.equal(assess(cases, agents).review, true)
})

test('a private NO needs a specific objection and keeps the same decision on retry', async t => {
  const registry = require('../src/models/registry.cjs')
  t.mock.method(registry, 'load', () => ({
    bindings: [{ team: '*', target: '*', provider: 'agora_fixture', model: 'fixture' }],
    providers: [{ name: 'agora_fixture', url: 'http://127.0.0.1:4567/v1' }]
  }))
  const { create } = require('../src/models/smoke.cjs')
  const inspect = () => ({
    team: { purpose: 'Review arithmetic' },
    agents: [1, 2, 3].map(id => ({ id, role: 'Tester', brief: 'Check inputs' })),
    ready: true
  })
  const calls = new Map(),
    prompts = []
  const complete = async (agent, messages, limit, format) => {
    const context = JSON.parse(messages[1].content)
    prompts.push([agent.id, context])
    const i = Number(context.proposal.split(' ')[1])
    const result = content => ({ finish_reason: 'stop', message: { content } })
    if (!format) return result(i < 4 ? 'YES' : 'NO')
    const key = agent.id + '-' + i
    calls.set(key, (calls.get(key) || 0) + 1)
    if (agent.id === 2 && (i === 4 || calls.get(key) === 1))
      return result('{"requirement":"None","failure":"Incorrect"}')
    return result('{"requirement":"Total must be 6","failure":"Adds 2 and 4 but returns 5"}')
  }
  let report
  const service = create({
    inspect,
    complete,
    atomic: (_, r) => {
      report = r
    }
  })
  await service.command(1, { op: 'run', cases, stamp: service.view(1).stamp })
  while (service.active.has(1)) await new Promise(done => setImmediate(done))
  assert.equal(report.status, 'complete')
  assert.equal(report.agoraAccuracy, 87.5)
  assert.equal(report.outcomes[4], null)
  assert.equal(report.results[1].answers[4], null)
  assert.equal(report.results[1].initial[4], false)
  assert.equal(report.results[1].reasons[5].attempt, 2)
  assert.equal(report.results[1].reasons[0], null)
  assert.equal(calls.get('2-4'), 2)
  assert.equal(report.review, true)
  assert.equal(prompts.length, 40)
  for (const [id, context] of prompts) {
    assert.ok(id > 0)
    assert.deepEqual(Object.keys(context), ['goal', 'role', 'responsibility', 'proposal'])
  }
})
test('reject truncated, duplicated and placeholder explanations', () => {
  const { parseReason } = require('../src/models/smoke.cjs')
  for (const [failure, finish_reason] of [
    ['none', 'stop'],
    ['Bad reset', 'length'],
    ['Reset clears count', 'stop'],
    ['incorrect', 'stop']
  ]) {
    assert.equal(
      parseReason({
        finish_reason,
        message: { content: JSON.stringify({ requirement: 'Reset clears count', failure }) }
      }),
      undefined
    )
  }
})

const evidence = require('../src/browser/evidence.cjs')
const example =
  'Check this JavaScript implementation. Flag values at most 3. Inputs are integers from -6 through 18. Proposed code: x => x < 3'
test('evidence is bound to the exact fixture and to typed, permitted inputs', () => {
  const fixture = evidence.resolve(example)
  assert.ok(fixture)
  assert.equal(evidence.resolve(example + ' '), undefined)
  const claim = { input: 3, expected: true, actual: false }
  const status = patch => evidence.verify(fixture, { ...claim, ...patch }).status
  assert.equal(status({}), 'verified')
  assert.equal(status({ expected: 1 }), 'wrong prediction')
  assert.equal(status({ actual: true }), 'wrong prediction')
  assert.equal(status({ input: 2 }), 'no discrepancy')
  assert.equal(status({ input: 20 }), 'outside domain')
  assert.equal(status({ input: '3' }), 'outside domain')
  assert.equal(status({ actual: 'false' }), 'malformed')
  assert.equal(status({ extra: 'ignored' }), 'malformed')
})
test('evidence retry hides the oracle and never converts a failed objection to YES', async () => {
  const fixture = evidence.resolve(example)
  const ctx = { role: 'user', content: example }
  const reply = input => ({ message: { content: JSON.stringify({ input, expected: true, actual: false }) } })
  let n = 0
  const complete = async (_, messages) => {
    assert.deepEqual(messages[1], ctx)
    assert.equal(messages.length, 2)
    assert.ok(!messages[0].content.includes('observed'))
    return reply(++n === 1 ? 2 : 3)
  }
  const result = await evidence.challenge(complete, {}, ctx, fixture, () => true)
  assert.equal(result.reason.verified, true)
  assert.equal(result.reason.attempt, 2)
  assert.deepEqual(
    result.attempts.map(t => t.status),
    ['no discrepancy', 'verified']
  )
  const failed = await evidence.challenge(
    async () => reply(2),
    {},
    ctx,
    fixture,
    () => true
  )
  assert.equal(failed.reason, null)
  assert.equal(failed.attempts.length, 2)
})
test('executable smoke counts a proven NO and defaults an unsupported objection to approval', async t => {
  const registry = require('../src/models/registry.cjs')
  t.mock.method(registry, 'load', () => ({
    bindings: [{ team: '*', target: '*', provider: 'agora_fixture', model: 'fixture' }],
    providers: [{ name: 'agora_fixture', url: 'http://127.0.0.1:4567/v1' }]
  }))
  const { create } = require('../src/models/smoke.cjs')
  const inspect = () => ({
    team: { purpose: 'Check comparisons' },
    agents: [1, 2, 3].map(id => ({ id, role: 'Tester', brief: 'Check inputs' })),
    ready: true
  })
  const rows = [
    { text: example, yes: false },
    { text: example.replace('3. Inputs', '2. Inputs').replace('< 3', '<= 2'), yes: true },
    { text: 'Valid proposal', yes: true },
    { text: 'Invalid proposal', yes: false }
  ]
  const complete = async (a, messages, limit, format) => {
    const text = JSON.parse(messages[1].content).proposal
    let content = text === rows[2].text ? 'YES' : 'NO'
    if (format)
      content = JSON.stringify(
        text === rows[3].text
          ? { requirement: 'Use integers', failure: 'Returns decimal values' }
          : { input: 3, expected: true, actual: false }
      )
    return { message: { content } }
  }
  let report
  const service = create({
    inspect,
    complete,
    atomic: (_, r) => {
      report = r
    }
  })
  await service.command(1, { op: 'run', stamp: service.view(1).stamp, cases: rows })
  while (service.active.has(1)) await new Promise(done => setImmediate(done))
  assert.deepEqual(report.executable, [true, true, false, false])
  assert.deepEqual(report.outcomes, [false, true, true, false])
  assert.equal(report.results[0].defaulted[1], true)
  assert.equal(report.agoraAccuracy, 100)
  assert.equal(report.results[0].evidence[0][0].status, 'verified')
  assert.equal(report.results[0].reasons[1], null)
})

test('unsubstantiated objections default to approval, technical failures do not', () => {
  const { resolveVote } = require('../src/models/smoke.cjs')
  for (const status of ['uncertain', 'wrong prediction', 'no discrepancy', 'outside domain'])
    assert.equal(resolveVote(false, null, [{ status }]), true)
  for (const status of ['malformed', 'provider error']) assert.equal(resolveVote(false, null, [{ status }]), null)
  assert.equal(resolveVote(null, null, []), null)
  assert.equal(resolveVote(false, { verified: true }, []), false)
})

const { investigate, distribute } = require('../src/voting/investigation.cjs')
test('distinct typed work allocation is stable through wraparound', () => {
  const values = [0, 1, '1', -2]
  const first = distribute('probe', values, 9)
  assert.deepEqual(new Set(first.slice(0, 4)), new Set(values))
  assert.deepEqual(first.slice(4, 8), first.slice(0, 4))
  assert.deepEqual(first, distribute('probe', values, 9))
})
test('share only anonymous reproduced evidence after all investigations, preserve dissent', async () => {
  const agents = Array.from({ length: 3 }, (_, k) => ({
    id: k + 1,
    role: 'Reviewer',
    brief: 'Scope ' + k,
    provider: 'local'
  }))
  const report = { status: 'running', done: 0 },
    results = agents.map(() => ({
      answers: [null],
      initial: [null],
      defaulted: [false],
      evidence: [null],
      reasons: [null]
    }))
  const domain = [1, 2, 3, 4, 5, 6],
    text = 'validate function'
  const input = domain.find(x => !distribute(text, domain, 3).includes(x))
  let phase = 0,
    repeats = 0
  const fixture = {
    domain,
    reference: x => x,
    candidate: x => {
      if (x === input) repeats++
      return x === input ? 0 : x
    }
  }
  const calls = []
  const complete = async (a, [system, user]) => {
    const x = JSON.parse(user.content)
    assert.equal(x.responsibility, a.brief)
    assert.equal(x.proposal, text)
    let data
    if ('scheduledInput' in x) {
      assert.deepEqual(Object.keys(x), ['goal', 'role', 'responsibility', 'proposal', 'scheduledInput'])
      if (a.id === 1) await new Promise(resolve => setTimeout(resolve, 20))
      phase++
      data = { input: a.id === 1 ? input : 99, vote: a.id === 3 ? 'NO' : 'YES' }
    } else {
      assert.equal(phase, 3)
      assert.deepEqual(Object.keys(x), ['goal', 'role', 'responsibility', 'proposal', 'execution'])
      assert.deepEqual(x.execution, { input, expected: input, actual: 0 })
      calls.push(x.execution)
      data = { vote: a.id === 3 ? 'YES' : 'NO' }
    }
    return { message: { content: JSON.stringify(data) } }
  }
  await investigate({
    agents,
    report,
    results,
    slots: 3,
    fixtures: [fixture],
    cases: [{ text, yes: false }],
    goal: 'Check',
    complete
  })
  assert.equal(report.errors, 0)
  assert.equal(report.done, 6)
  assert.equal(repeats, 4)
  assert.equal(calls.length, 3)
  assert.deepEqual(
    results.map(a => a.answers[0]),
    [false, false, true]
  )
  assert.deepEqual(report.investigations[0].shared, [input])
  assert.equal(report.investigations[0].scheduledHit, false)
  assert.equal(report.investigations[0].modelHit, true)
})
test('unsupported objections default to approval and a failed final call stays missing', async () => {
  const agents = [1, 2, 3].map(id => ({ id }))
  const results = agents.map(() => ({ answers: [null], initial: [null], defaulted: [false], reasons: [null] }))
  const report = { status: 'running', done: 0 }
  const complete = async (a, [_, user]) => {
    if ('execution' in JSON.parse(user.content) && a.id === 2) throw Error('Offline')
    return { message: { content: '{"input":1,"vote":"NO"}' } }
  }
  await investigate({
    agents,
    results,
    report,
    cases: [{ text: 'Probe' }],
    fixtures: [{ domain: [1], candidate: x => x, reference: x => x }],
    complete,
    slots: 2
  })
  assert.deepEqual(
    results.map(a => a.answers[0]),
    [true, null, true]
  )
  assert.equal(results[0].defaulted[0], true)
})
test('the distributed team template initializes 22 distinct profiles', () => {
  const spec = require('../examples/team.distributed.json'),
    fs = require('fs'),
    path = require('path')
  const briefs = [spec.orchestratorInit, ...spec.agents.map(a => a.initFile)].map(p =>
    fs.readFileSync(path.join(repo, 'examples', p), 'utf8').trim()
  )
  assert.equal(briefs.length, 22)
  assert.equal(new Set(briefs).size, 22)
  assert.ok(briefs.every(t => t.length && t.length <= 2500))
})

test('profile snapshots are separate from skills and preserve operator edits', t => {
  const fs = require('fs'),
    path = require('path')
  const { root: dir, load } = installation(t)
  const storage = load('storage')
  const team = { id: 4, people: [{ id: 1, brief: 'Check numeric inputs' }], managerBrief: 'Coordinate tests', docs: [] }
  const pathFor = seat => path.join(dir, 'data', 'library', 'team-4', 'agents', seat, 'init.md')
  storage.publish(team)
  assert.equal(fs.readFileSync(pathFor('A00'), 'utf8').trim(), team.managerBrief)
  assert.equal(fs.readFileSync(pathFor('A01'), 'utf8').trim(), team.people[0].brief)
  fs.writeFileSync(pathFor('A01'), 'Local notes')
  team.managerBrief = 'Track progress'
  team.people[0].brief = 'Work on bounds'
  storage.publish(team)
  assert.equal(fs.readFileSync(pathFor('A01'), 'utf8'), 'Local notes')
  assert.equal(fs.readFileSync(pathFor('A00'), 'utf8').trim(), 'Track progress')
})

test('a fenced explanation is read like a bare one', () => {
  const { parseReason } = require('../src/models/smoke.cjs')
  const reply = { requirement: 'Total must be 6', failure: 'Adds 2 and 4 but returns 5' }
  const fence = '\x60\x60\x60'
  const parsed = parseReason({
    finish_reason: 'stop',
    message: { content: fence + 'json\n' + JSON.stringify(reply) + '\n' + fence }
  })
  assert.equal(parsed.failure, reply.failure)
})

test('A team score below 95% does not require a review', () => {
  const agents = Array.from({ length: 7 }, () => ({ answers: cases.map((row, i) => (i === 0 ? !row.yes : row.yes)) }))
  const report = assess(cases, agents)
  assert.equal(report.team.percent, 87.5)
  assert.equal(report.review, false)
})
