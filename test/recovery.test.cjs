'use strict'
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { installation } = require('./helpers.cjs')
const voting = require('../src/voting/voting.cjs')
const disputes = require('../src/voting/disputes.cjs')
const activity = require('../src/storage/activity.cjs')
const yes = { vote: 'YES', kind: 'approve', reason: 'The widget is visible.', evidence: 'E2', correction: '' }
const no = {
  vote: 'NO',
  kind: 'conflict',
  reason: 'A01 voted no. The widget is hidden.',
  evidence: 'E2',
  required: 'Visible.',
  observed: 'Hidden.',
  correction: 'Restore visibility.'
}
const assessment = { reason: 'Check the visible state.', evidence: 'E2' }
const proposal = { action: 'proceed', reason: 'Keep the single visible widget as submitted.' }
test('Workflow projects durable states and counts a partial vote through restart', () => {
  const r = { running: true, questions: [], events: [], states: {} }
  const update = (type, extra = {}) => {
    r.events.push({ id: r.events.length + 1, type, ...extra })
    return activity.workflow(r).state
  }
  assert.equal(update('Connecting'), 'Connecting')
  assert.equal(update('Objective'), 'Working')
  assert.equal(update('Voting', { expected: 15, protocol: 'deliberation-v2' }), 'Voting')
  update('Final voting', { decision: 3 })
  for (let seat = 1; seat <= 14; seat++) update('Ballot', { decision: 3, actor: seat })
  r.paused = true
  assert.deepEqual(activity.workflow(r).actions, ['resume', 'suspend', 'stop'])
  r.paused = false
  r.running = false
  r.recovery = {}
  assert.equal(update('Interrupted'), 'Interrupted')
  r.running = true
  assert.equal(update('Resumed'), 'Voting')
  assert.match(activity.chainHead(r.events, true).working, /14\/15/)
  assert.equal(update('Disputed', { sourceDecision: 3 }), 'Disputed')
  assert.equal(update('Team blocker', { sourceDecision: 3 }), 'Resolving')
  r.questions = [{ id: 30, kind: 'direction' }]
  assert.equal(update('Waiting for input'), 'Waiting')
  assert(activity.workflow(r).actions.includes('input'))
  r.questions = []
  assert.equal(update('Decision', { yes: true }), 'Working')
  r.running = false
  assert.equal(update('Ready for inspection'), 'Ready for inspection')
})
test('Recovery replays parallel browser responses in completion order and refuses changed inputs', async () => {
  const replay = require('../src/storage/recovery.cjs')
  const r = { actors: [], tickets: [], events: [] }
  replay.checkpoint(r, { id: 1 }, {}, {})
  const signal = new AbortController().signal
  const live = replay.recorder(r, false, signal)
  const echo = async (recording, name, run) => {
    const value = await recording.effect('browser', [name], run)
    const old = recording.consume('Testing', value, { actor: 0 })
    if (!old) r.events.push({ type: 'Testing', actor: 0, text: value, id: r.events.length + 1 })
  }
  const first = Promise.withResolvers()
  const late = echo(live, 'a', () => first.promise)
  await echo(live, 'b', async () => 'second')
  first.resolve('first')
  await late
  const original = structuredClone(r)
  const repeat = replay.recorder(r, true, signal)
  const avoid = () => assert.fail('repeated an external operation')
  const jobs = [echo(repeat, 'a', avoid), echo(repeat, 'b', avoid)]
  repeat.start({ ready() {} })
  await Promise.all([...jobs, repeat.done])
  assert.deepEqual(
    r.events.map(e => e.text),
    ['second', 'first']
  )
  const bad = replay.recorder(original, true, signal)
  const wrong = bad.effect('browser', ['changed'], avoid)
  bad.start({ ready: avoid })
  await Promise.all([assert.rejects(wrong, /Cannot recover/), assert.rejects(bad.done, /Cannot recover/)])
})

test('A previously refused workspace request keeps its place even if the file now exists', async () => {
  const replay = require('../src/storage/recovery.cjs')
  const r = { tickets: [], events: [] }
  replay.checkpoint(r, { id: 1 }, {}, {})
  const signal = new AbortController().signal
  const live = replay.recorder(r, false, signal)
  const files = {
    read() {
      throw Object.assign(Error('Not found'), { code: 'ENOENT' })
    }
  }
  assert.throws(() => live.wrap(files, ['read']).read('draft.md'), { code: 'ENOENT' })
  files.read = () => 'draft'
  assert.equal(live.wrap(files, ['read']).read('draft.md'), 'draft')
  const repeat = replay.recorder(r, true, signal)
  const copy = repeat.wrap({ read: () => 'edited' }, ['read'])
  repeat.start({ ready() {} })
  assert.throws(() => copy.read('draft.md'), { code: 'ENOENT' })
  assert.equal(copy.read('draft.md'), 'draft')
  await repeat.done
  assert.equal(copy.read('draft.md'), 'edited')
})

test('Close votes use inclusive integer bounds on raw support', () => {
  for (const [n, low, high] of [
    [5, 2, 3],
    [15, 6, 9],
    [21, 9, 12],
    [101, 41, 60]
  ]) {
    assert(
      !disputes.close(low - 1, n) && disputes.close(low, n) && disputes.close(high, n) && !disputes.close(high + 1, n)
    )
    assert(!disputes.agreement(high, n) && disputes.agreement(high + 1, n))
  }
})
async function split({
  verified = false,
  executable = false,
  disputePolicy,
  check,
  policy,
  action = 'proceed',
  second = 5,
  operator,
  invalid = false,
  confirmed = false,
  dissent = no,
  first = 3
} = {}) {
  const log = []
  const actors = [1, 2, 3, 4, 5].map(id => ({ id, role: id === 5 ? 'Tester' : 'Engineer' }))
  const result = await voting.deliberate({
    executable,
    disputePolicy: disputePolicy ?? (verified ? 'verified-v2' : policy === 'consensus' ? 'consensus-v2' : 'margin-v1'),
    actors,
    question: 'Does the widget meet the specification?',
    maker: actors[0],
    goal: 'Display the widget',
    evidence: 'The widget is rendered.',
    policy,
    meaning: 'Review the item.',
    check,
    signal: new AbortController().signal,
    call: async (a, system, prompt, schema, signal, stage) => {
      assert.doesNotMatch(prompt, /A01|voted no|3–2/)
      if (voting.policyOf(disputePolicy).reasoned && ['initial', 'final'].includes(stage)) {
        assert.match(system, /one short reason/)
        assert.ok(schema.json_schema.schema.anyOf[0].required.includes('reason'))
        const variants = schema.json_schema.schema.anyOf.filter(b => b.properties.vote.enum[0] === 'NO')
        for (const variant of variants)
          assert.ok(
            variants.some(
              other =>
                other.properties.kind?.enum[0] === variant.properties.kind?.enum[0] &&
                !other.required.includes('correction')
            )
          )
      }

      const isSecond = prompt.includes('Adopt the orchestrator')
      if (isSecond && second === null && a.id === 1) return { raw: 'invalid' }
      const value =
        stage === 'discussion'
          ? assessment
          : stage === 'investigation'
            ? { action: confirmed ? 'confirmed' : 'unresolved', reason: 'The visibility test ran against the widget.' }
            : stage === 'resolution'
              ? invalid
                ? {}
                : { ...proposal, action }
              : a.id <= (isSecond ? second : first)
                ? yes
                : dissent
      return { raw: JSON.stringify(value), model: a.id === 5 ? 'different' : 'base' }
    },
    event: (type, text, data) => {
      const e = { type, text, ...data, id: log.length + 1 }
      log.push(e)
      return e
    },
    askOperator: operator
  })
  return { result, log }
}
test('Single-round audit counts each voter once and refuses a bypass of full review', async t => {
  const { load } = install(t)
  const { log } = await split({ policy: 'adaptive', first: 4 })
  const time = new Date().toISOString()
  const file = load('storage').journal(1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const write = votingPolicy =>
    fs.writeFileSync(
      file,
      JSON.stringify({
        project: 1,
        actors: [1, 2, 3, 4, 5].map(id => ({ id })),
        sessions: [{ id: 1, start: time, votingProtocol: voting.protocol, votingPolicy }],
        events: log.map(e => ({ ...e, time, session: 1 }))
      })
    )
  write('adaptive')
  const { audit } = load('audit')
  const [session] = audit(1).sessions
  assert.equal(session.ballots, 5)
  assert.equal(session.decisions[0].explicitApprovals, 4)
  assert.equal(session.decisions[0].allDispatchedBeforeFirstBallot, true)
  write('full')
  assert.throws(() => audit(1), /Required review skipped/)
})
test('Adaptive voting uses only explicit approvals and preserves mandatory reviews', async () => {
  const policy = 'adaptive'
  const { log } = await split({ policy, first: 4 })
  assert.equal(voting.summary(log).singleRound, 1)
  assert.equal(log.filter(e => e.type === 'Initial ballot').length, 5)
  assert.equal(log.filter(e => ['Discussion', 'Ballot', 'Assessment'].includes(e.type)).length, 0)
  assert.equal(log.at(-1).ballots.length, 5)
  assert.equal(log.at(-1).yes, true)
  const ballots = Array.from({ length: 15 }, (_, i) => ({ yes: true, originalVote: i < 12 ? 'YES' : 'NO' }))
  const reason = (extra = {}, last = {}) =>
    voting.reviewReason(policy, [...ballots.slice(0, -1), { ...ballots.at(-1), ...last }], extra)
  assert.equal(reason(), null)
  assert.ok(reason({}, { yes: false, proof: 'Contradiction' }))
  assert.ok(reason({}, { originalVote: 'YES', kind: 'clarify' }))
  for (const extra of [
    { resolutionOf: 7 },
    { check: { kind: 'suite' } },
    { check: { kind: 'browser', passed: true } },
    { check: { kind: 'component', passed: false } },
    { tests: [{ passed: false }] }
  ])
    assert.ok(reason(extra))
  ballots[11].originalVote = 'NO'
  assert.ok(reason())
  const full = await split({ first: 5 })
  assert.ok(full.log.some(e => e.type === 'Discussion'))
  const close = await split({ policy })
  assert.equal(close.result.resolution.source, 'team')
  assert.equal(close.log.filter(e => e.type === 'Discussion').length, 2)
  assert.equal(close.log.find(e => e.type === 'Decision' && e.resolutionOf).review, 'Dispute resolution')
})
test('Verified margin requires a real blocker and rejects an invented investigator citation', async () => {
  const log = []
  const actors = [1, 2, 3, 4, 5].map(id => ({ id, role: 'Engineer' }))
  const result = await voting.deliberate({
    actors,
    maker: actors[0],
    question: 'Is this configuration valid?',
    goal: 'Port must be 80.',
    evidence: 'Port is 81.',
    meaning: 'Check the port.',
    signal: new AbortController().signal,
    event: (type, text, data) => {
      const e = { id: log.length + 1, type, text, ...data }
      log.push(e)
      return e
    },
    call: async (a, system, prompt, schema, signal, stage) => {
      assert.doesNotMatch(prompt, /Invented condition/)
      let value = yes
      if (stage === 'investigation') value = { action: 'confirmed', citation: 'Invented condition' }
      else if (stage === 'resolution') value = { action: 'revise', citation: 'Port must be 80 ↔ Port is 81' }
      else if (stage === 'discussion') value = assessment
      else if (a.id <= 2 && !prompt.includes('Adopt the orchestrator'))
        value = { ...no, required: 'Port must be 80', observed: 'Port is 81', reason: 'Invented condition' }
      return { raw: JSON.stringify(value), model: 'fixture' }
    }
  })
  assert.equal(result.resolution.source, 'team')
  assert.equal(result.accepted, false)
  assert.equal(log.find(e => e.type === 'Dispute investigation').action, 'unresolved')
  assert.equal(log.filter(e => e.type === 'Disputed').length, 1)
})
test('Advisory rejections stay private and cannot open a dispute on a raw 3–2 split', async () => {
  const { result, log } = await split({ verified: true })
  assert.equal(result.accepted, true)
  assert.equal(result.comparison.raw.finalYes, 3)
  assert.equal(result.comparison.finalYes, 5)
  assert.equal(result.resolution, undefined)
  assert.doesNotMatch(JSON.stringify(log.find(e => e.type === 'Discussion').claims), /hidden|Unverified/)
  assert.equal(
    (await split({ verified: true, first: 0, check: { passed: false, text: 'Required check failed' } })).result
      .accepted,
    false
  )
})
test('A close split produces one independent check, blocker and private resolution vote', async () => {
  const { result, log } = await split()
  assert.equal(result.comparison.finalYes, 5)
  assert.equal(result.comparison.raw.finalYes, 3)
  assert.equal(result.resolution.source, 'team')
  assert.equal(voting.summary(log).disputes.team, 1)
  assert.equal(
    voting.summary(
      log.slice(
        0,
        log.findIndex(e => e.type === 'Team blocker')
      )
    ).disputes.pending,
    1
  )
  assert.equal(result.accepted, true)
  const blocker = log.find(e => e.type === 'Team blocker')
  assert.equal(blocker.actor, 5)
  assert.equal(blocker.to, 0)
  assert.match(blocker.text, /Arguments for[\s\S]+Arguments against/)
  assert.equal(log.filter(e => e.type === 'Voting').length, 2)
  assert.equal(log.filter(e => e.type === 'Disputed').length, 1)
  assert.equal(log.filter(e => e.type === 'Resolution proposed').length, 1)
  assert.equal(log.at(-1).decision, 1)
  assert.equal((await split({ action: 'revise' })).result.accepted, false)
  assert.equal((await split({ first: 4 })).result.resolution, undefined)
})
test('No vote can bypass checks and no disputed resolution can recursively vote', async () => {
  let calls = 0
  const operator = async () => {
    calls++
    return 'Use a single visible control.'
  }
  const blocked = await split({ check: { passed: false, text: 'Missing status' } })
  assert(!blocked.result.accepted && !blocked.log.some(e => e.type === 'Resolution proposed'))
  const passing = await split({ check: { passed: true, text: 'Visible' }, confirmed: true })
  assert(passing.result.accepted && passing.result.resolution.source === 'evidence')
  for (const options of [{ second: 3 }, { second: 1 }, { invalid: true }, { second: null }]) {
    const { log, result } = await split({ ...options, operator })
    assert.equal(result.accepted, false)
    assert.equal(result.resolution.source, 'operator')
    assert.equal(log.filter(e => e.type === 'Voting').length, options.invalid ? 1 : 2)
    assert(!log.some(e => e.question?.includes('single visible control')))
  }
  assert.equal(calls, 4)
})
const wait = async (hub, condition, id = 1) => {
  for (let i = 0; i < 2400; i++) {
    const r = hub.journal(id)
    if (condition(r)) return r
    if (!hub.liveRuns.has(id)) throw Error('Session ended at ' + JSON.stringify(r.events.at(-1)))
    await new Promise(done => setTimeout(done, 15))
  }
  throw Error('Timed out at ' + JSON.stringify(hub.journal(id).events.at(-1)))
}
function install(t) {
  const { root, load } = installation(t)
  const hub = load('hub').createHub({ host: '127.0.0.1', pages: {} })
  t.after(() => {
    for (const controller of hub.liveRuns.values()) controller.abort()
    for (const engine of hub.engines.values()) engine.close()
  })
  return { hub, root, load }
}
function setup(hub) {
  let team = hub.teamCommand({ action: 'create', name: 'Alpha' })
  function apply(action, data) {
    team = hub.teamCommand({ action, id: team.id, version: team.version, ...data })
  }
  apply('brief', {
    channel: 'chat',
    model: 'Starter',
    purpose: 'Build accessible web applications',
    managerBrief: 'Keep work moving.'
  })
  apply('manual')
  for (const name of ['Engineer', 'Planner', 'Tester']) apply('role', { index: -1, name, color: '#123456' })
  apply('add', { count: 15, role: 0 })
  for (let index = 0; index < 15; index++)
    apply('agent', {
      index,
      role: index === 1 ? 1 : index === 2 ? 2 : 0,
      brief: 'Review carefully seat ' + (index + 1),
      effort: 0
    })
  apply('launch')
  const engine = hub.engines.get(0)
  engine.channels({
    op: 'roster',
    name: 'Core',
    group: 0,
    ids: [1, 2, 3],
    version: 0,
    revision: engine.policyRevision()
  })
  hub.projectCommand({
    action: 'create',
    team: 0,
    name: 'Example',
    brief: 'Build an accessible widget',
    criteria: 'Show the word Fixture'
  })
}
test('Private project control previews, rejects and starts an exact project only once', async t => {
  const { hub, load } = install(t)
  setup(hub)
  const goal = { action: 'create', name: 'Timer', brief: 'Build a simple countdown timer.', criteria: 'Stop at zero.' }
  let firstMessage = true
  const service = http.createServer(async (req, res) => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }))
    let body = ''
    for await (const chunk of req) body += chunk
    const content = JSON.stringify(
      firstMessage
        ? {
            action: 'clarify',
            message: 'What should I build?',
            options: ['A countdown timer', 'A stopwatch', 'Other', 'A stopwatch']
          }
        : JSON.parse(body).max_tokens === 160
          ? { feature: 'countdown timer' }
          : goal
    )
    firstMessage = false
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
  await new Promise(done => service.listen(0, '127.0.0.1', done))
  t.after(() => {
    service.closeAllConnections()
    service.close()
  })
  load('registry').save({
    providers: [{ name: 'local', url: 'http://127.0.0.1:' + service.address().port + '/v1' }],
    bindings: [{ team: '*', target: '*', provider: 'local', model: 'fixture' }]
  })
  const sent = [],
    inbox = [],
    channels = hub.channelsService
  Object.assign(
    load('plugins').builtins.find(p => p.id === 'telegram'),
    {
      fields: [],
      verify: async () => {},
      send: async (c, text, signal, buttons) => sent.push(text + (buttons ? ' approve ' + buttons.code : '')),
      read: async () => inbox.slice()
    }
  )
  const send = async text => {
    inbox.push({ time: Date.now() + 100, id: String(inbox.length + 1), text })
    await channels.tick()
    await channels.tick()
    return sent.at(-1)
  }
  const mode = { id: 'telegram', enabled: true, inbound: true, directions: true }
  assert.throws(() => channels.set(0, { ...mode, directions: false, control: true }))
  channels.set(0, mode)
  const question = await send('I want a clock')
  assert.match(question, /1\. A countdown timer\n2\. A stopwatch\n/)
  assert.doesNotMatch(question, /3\./)
  assert.match(await send('pick ' + question.match(/approve ([a-f0-9]{8})/)[1] + ' 1'), /built-in chat/)
  channels.set(0, { ...mode, control: true })
  const preview = await send('Show the pending proposal')
  assert.match(preview, /Acceptance criteria: Stop at zero/)
  const first = preview.match(/approve ([a-f0-9]{12})/)[1]
  assert.match(await send('reject ' + first), /Rejected/)
  const next = (await send(goal.brief)).match(/approve ([a-f0-9]{12})/)[1]
  assert.match(await send('approve ' + first), /No matching/)
  assert.equal(hub.liveRuns.size, 0)
  await send('approve ' + next)
  assert.ok(hub.liveRuns.has(2), sent.join('\n'))
  assert.match(sent.join('\n'), /Development session started/)
  await send('approve ' + next)
  assert.equal(hub.liveRuns.size, 1)
  channels.set(0, { id: 'telegram', enabled: false })
  hub.projectRuntime({ op: 'suspend', project: 2, session: 1, registry: true })
  await wait(hub, r => !hub.liveRuns.size && !r.running, 2)
})
test('Chat sends an approved library request to the selected agent and keeps publication separate', async t => {
  const { hub, load } = install(t)
  setup(hub)
  const calls = []
  const service = http.createServer(async (req, res) => {
    let data = ''
    for await (const part of req) data += part
    const { model, messages } = JSON.parse(data)
    calls.push({ model, messages })
    const content =
      model === 'manager'
        ? JSON.stringify({
            action: 'library',
            agent: 'A03',
            kind: 'skill',
            name: 'smoke.md',
            brief: 'Write a smoke checklist.'
          })
        : '# Smoke test\nInspect the launch screen.'
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
  await new Promise(done => service.listen(0, '127.0.0.1', done))
  t.after(() => {
    service.closeAllConnections()
    service.close()
  })
  load('registry').save({
    providers: [{ name: 'local', url: 'http://127.0.0.1:' + service.address().port + '/v1' }],
    bindings: [
      { team: '0', target: 'A00', provider: 'local', model: 'manager' },
      { team: '0', target: 'A03', provider: 'local', model: 'tester' }
    ]
  })
  const chat = body => hub.teamOrchestratorChat(0, 0, body)
  const request = { op: 'send', text: 'Please ask our tester for a smoke test skill.' }
  const propose = async () => (await chat(request)).rows.at(-1).proposal
  await chat({ op: 'reject', id: (await propose()).id })
  assert.equal(calls.length, 1)
  const { id } = await propose()
  assert.equal(hub.shelf(hub.teams[0]).docs.length, 0)
  await chat({ op: 'apply', id })
  await assert.rejects(chat({ op: 'apply', id }), /no longer pending/)
  assert.deepEqual(
    calls.map(x => x.model),
    ['manager', 'manager', 'tester']
  )
  assert.equal(calls.at(-1).messages.at(-1).content, 'Write a smoke checklist.')
  const library = hub.shelf(hub.teams[0])
  assert.equal(library.docs[0].versions.length, 0)
  assert.equal(library.docs[0].pending.agent, 3)
  assert.match(library.docs[0].pending.text, /Inspect the launch screen/)
  const updated = hub.teamCommand({
    action: 'library',
    op: 'approve',
    id: 0,
    revision: library.revision,
    name: 'smoke.md'
  })
  assert.equal(updated.docs[0].versions[0].agent, 3)
  assert.equal(hub.liveRuns.size, 0)
})
test(
  'A restarted team continues a partial vote and restores the exact pending user question',
  { timeout: 140000 },
  async t => {
    const previousPolicy = process.env.AGORA_VOTING_POLICY
    process.env.AGORA_VOTING_POLICY = 'full'
    t.after(() => {
      if (previousPolicy === undefined) delete process.env.AGORA_VOTING_POLICY
      else process.env.AGORA_VOTING_POLICY = previousPolicy
    })
    const { hub, load } = install(t)
    setup(hub)
    // Reproduce an interrupted margin-v1 session, including its raw split.
    load('disputes').policy = 'margin-v1'
    let final = 0,
      plans = 0,
      attempts = 0,
      first = 0,
      investigations = 0,
      handoff = 0
    const fixture = http.createServer(async (req, res) => {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }))
      let request = ''
      for await (const b of req) request += b
      const [system, user] = JSON.parse(request).messages.map(m => m.content)
      let content = 'The widget is ready.'
      if (system.includes('Independently check the contested')) {
        investigations++
        content = { action: 'unresolved', reason: 'The specification has no visual reference.' }
      } else if (system.includes('Weigh both sides')) {
        attempts++
        content = proposal
      } else if (system.includes('Confirm the assignment'))
        content = {
          plan: 'Complete the assigned task.',
          answer: user.includes('Proposal') ? 'task plan' : 'integrated build'
        }
      else if (system.includes('Assess the assigned')) content = assessment
      else if (system.includes('All supplied documents')) {
        if (user.includes('Anonymous arguments and independent checks')) {
          final++
          if (final === 15) return
          if (user.includes('meet the acceptance criteria for handoff?') && ++handoff === 15) return
          const n = final > 15 ? final - 1 : final
          content = n <= 30 && (n - 1) % 15 < 7 ? no : yes
        } else {
          first++
          content = yes
        }
      } else if (user.startsWith('Suggest project skills'))
        content = { skills: [{ name: 'Validation', guide: 'Inspect results', agents: [1] }] }
      else if (user.startsWith('Review one proposed scope'))
        content = { concern: false, quote: '', reason: 'The widget has an assigned owner.' }
      else if (user.includes('As Planner')) {
        plans++
        content = { plan: 'Deliver widget', tasks: [{ title: 'Widget', owner: 1, work: 'Make a widget', after: [] }] }
      } else if (user.includes('Write executable browser tests'))
        content = [{ name: 'Load', steps: [['text', 'body', 'Fixture']] }]
      else if (user.includes('Return only a complete standalone'))
        content = '<!doctype html><html><body>Fixture</body></html>'
      res.end(
        JSON.stringify({
          choices: [
            {
              message: { content: typeof content === 'string' ? content : JSON.stringify(content) },
              finish_reason: 'stop'
            }
          ]
        })
      )
    })
    await new Promise(done => fixture.listen(0, '127.0.0.1', done))
    t.after(() => {
      fixture.closeAllConnections()
      fixture.close()
    })
    const config = {
      providers: [{ name: 'local', url: 'http://127.0.0.1:' + fixture.address().port + '/v1' }],
      bindings: [{ team: '*', target: '*', provider: 'local', model: 'fixture' }]
    }
    load('registry').save(config)
    const command = (op, extra = {}) => hub.projectRuntime({ op, registry: true, project: 1, session: 1, ...extra })
    const suspend = async () => {
      command('suspend')
      const stopped = await wait(hub, r => !hub.liveRuns.size && !r.running)
      assert.equal(stopped.status, 'Interrupted')
      assert.equal(activity.workflow(stopped).state, 'Interrupted')
      return stopped
    }
    command('start')
    const before = await wait(hub, r => r.events.filter(e => e.type === 'Ballot').length === 14)
    assert.equal(activity.workflow(before).state, 'Voting')
    const saved = await suspend()
    const altered = structuredClone(saved)
    altered.events.find(e => e.type === 'Ballot').yes = false
    assert.throws(() => load('recovery').validate(hub.projects()[0], altered), /checkpoint differs/)
    await command('recover')
    const waiting = await wait(hub, r => r.questions?.length)
    assert.equal(plans, 1)
    assert.equal(first, 30)
    assert.equal(final, 31)
    assert.equal(investigations, 1)
    assert.equal(attempts, 1)
    assert.deepEqual(waiting.events.slice(0, saved.events.length), saved.events)
    assert.equal(waiting.workflow.state, 'Waiting')
    const q = waiting.questions[0]
    assert.equal(q.kind, 'direction')
    assert.match(q.text, /Arguments against/)
    // Every visible milestone, including the pending question, has a separate
    // sealed prefix. Later replies must not leak into an earlier export.
    const handoffStore = load('handoff')
    const ids = handoffStore.savedSteps(1)
    assert.equal(ids[0], q.id)
    for (const block of waiting.chain.blocks) {
      const id = block.details.event
      if (!id || waiting.events[id - 1].type === 'Interrupted') continue
      const savedStep = hub.exportActivity(1, id)
      assert.equal(savedStep.data.journal.chain.blocks.at(-2).hash, block.hash)
      assert.deepEqual(savedStep.data.journal.events.slice(0, -1), waiting.events.slice(0, id))
    }
    const copy = install(t)
    copy.load('registry').save(config)
    const bundle = JSON.parse(JSON.stringify(hub.exportActivity(1)))
    const suggestion = copy.hub.openActivity({ bundle })
    assert.equal(suggestion.voters, 15)
    assert.equal(suggestion.roles[1].name, 'Planner')
    assert.equal(copy.hub.teams.length, 0)
    const broken = structuredClone(bundle)
    broken.data.journal.events[1].text = 'Changed'
    assert.throws(() => copy.hub.openActivity({ bundle: broken, name: 'Broken' }), /damaged/)
    assert.equal(copy.hub.teams.length, 0)
    const transfer = copy.hub.openActivity({ bundle, name: 'Beta' })
    assert.equal(copy.hub.list()[0].state, 'Interrupted')
    assert.equal(copy.hub.teams[0].name, 'Beta')
    assert.deepEqual(copy.hub.engines.get(transfer.team).channels(), waiting.mesh)
    const next = (op, details = {}) =>
      copy.hub.projectRuntime({ op, project: transfer.project, session: 1, registry: true, ...details })
    await next('recover')
    assert.deepEqual(copy.hub.journal(1).questions, [q])
    assert.equal(attempts, 1)
    assert.equal(investigations, 1)
    assert.equal(final, 31)
    // A private remote reply to the restored question uses the normal input gate.
    const provider = copy.load('plugins').builtins.find(p => p.id === 'telegram')
    const sent = [],
      inbox = []
    Object.assign(provider, {
      fields: [],
      verify: async () => {},
      send: async (c, text, signal, buttons) => sent.push({ text, buttons }),
      read: async () => inbox.slice()
    })
    const channels = copy.hub.channelsService
    channels.set(transfer.team, { id: 'telegram', enabled: true, inbound: true, directions: true })
    await channels.tick()
    const { buttons } = sent.find(m => m.text.includes('Question #' + q.id))
    assert.ok(buttons.code)
    inbox.push({ time: Date.now() + 100, id: 'other', text: 'pick ' + buttons.code + ' other' })
    await channels.tick()
    assert.equal(copy.hub.journal(1).questions.length, 1)
    inbox.push({ time: Date.now() + 200, id: 'phone-reply', text: disputes.proceed })
    await channels.tick()
    channels.set(transfer.team, { id: 'telegram', enabled: false })
    assert.ok(
      copy.hub
        .journal(1)
        .events.some(e => e.type === 'Input received' && e.request === q.id && e.text === disputes.proceed)
    )
    await wait(copy.hub, r => r.events.some(e => e.type === 'Assigned'))
    next('suspend')
    await wait(copy.hub, r => !copy.hub.liveRuns.size && !r.running)
    assert.equal(hub.journal(1).questions[0].id, q.id)
    await suspend()
    // Simulate losing the live JSON after a step committed. Reopen from
    // disk with no in-memory queue, then continue through the original question.
    const storage = load('storage')
    const file = storage.journal(1)
    fs.writeFileSync(file, '{"events":[')
    const restarted = load('hub').createHub({ host: '127.0.0.1', pages: {} })
    t.after(() => {
      for (const engine of restarted.engines.values()) engine.close()
    })
    const restoredStep = restarted.journal(1)
    assert.equal(restoredStep.status, 'Interrupted')
    assert.match(restoredStep.events.at(-1).text, /Restored through event/)
    assert.deepEqual(restoredStep.events.slice(0, -1), waiting.events.slice(0, q.id))
    assert.deepEqual(restoredStep.questions, [q])
    assert(fs.readdirSync(path.dirname(file)).some(n => n.endsWith('.damaged')))
    await command('recover')
    const restored = await wait(hub, r => r.running && r.questions?.length)
    assert.deepEqual(restored.questions, [q])
    assert.equal(attempts, 1)
    command('input', { request: q.id, text: disputes.proceed })
    const resumed = await wait(hub, r => r.events.some(e => e.type === 'Assigned'))
    assert.equal(resumed.events.filter(e => e.type === 'Direction applied').length, 1)
    assert.equal(resumed.events.filter(e => e.type === 'Resolution proposed').length, 1)
    assert.equal(resumed.sessions.length, 1)
    assert.equal(resumed.events.filter(e => e.type === 'Team blocker').length, 1)
    // Recover a post-build checkpoint in a different team/project slot. The
    // model that never replied is the only completed-phase call still due.
    await wait(
      hub,
      r =>
        handoff === 15 &&
        r.events.filter(e => e.type === 'Ballot' && e.decision === r.events.findLast(q => q.type === 'Voting').id)
          .length === 14
    )
    const late = await suspend()
    const submission = late.events.find(e => e.type === 'Submitted')
    assert(submission?.digest)
    const repairFile = id => load('storage').safe('projects', String(id), 'artifacts', '1', 'repair-v1.json')
    fs.writeFileSync(repairFile(1), '[]', { flag: 'wx' })
    const current = hub.exportActivity(1)
    assert(current.data.files.some(f => f.name === 'repair-v1.json' && f.body === '[]'))
    assert(current.data.files.some(f => f.name === 'v1.html'))
    const buildStep = hub.exportActivity(1, submission.id)
    assert.equal(buildStep.data.journal.events.at(-2).type, 'Submitted')
    assert(buildStep.data.files.some(f => f.name === 'v1.html'))
    assert(!buildStep.data.files.some(f => f.name.endsWith('.checks.json')))
    assert.equal(copy.hub.openActivity({ bundle: buildStep }).events, submission.id + 1)
    const fork = copy.hub.openActivity({ bundle: JSON.parse(JSON.stringify(current)), name: 'Gamma' })
    assert.equal(fork.team, 1)
    assert.equal(fork.project, 2)
    assert.equal(
      fs.readFileSync(copy.load('storage').safe('projects', '2', 'artifacts', '1', 'repair-v1.json'), 'utf8'),
      '[]'
    )
    const calls = final
    await copy.hub.projectRuntime({ op: 'recover', project: 2, session: 1, registry: true })
    await wait(copy.hub, r => !copy.hub.liveRuns.size && !r.running, 2)
    assert.equal(final, calls + 1)
    assert.equal(copy.hub.journal(2).status, 'Ready for inspection')
    assert.equal(copy.load('audit').audit(2).incomplete.length, 0)
    assert.equal(
      copy.load('workspace').open(2).read('index.html'),
      fs.readFileSync(load('storage').artifact(1, 1, 1), 'utf8')
    )
    await command('recover')
    await wait(hub, r => !hub.liveRuns.size && !r.running)
    assert.equal(final, calls + 2)
    const end = hub.journal(1)
    assert.equal(end.status, 'Ready for inspection', end.events.at(-1).text)
    const audit = load('audit').audit(1)
    assert.equal(audit.incomplete.length, 0)
    assert.equal(audit.sessions[0].discussion.disputes.operator, 1)
    const decisions = audit.sessions[0].decisions
    const disputed = decisions.find(d => d.resolution?.source === 'operator')
    assert.equal(disputed.accepted, true)
    assert.equal(decisions.find(d => d.id === disputed.resolution.vote).resolutionOf, disputed.id)
    // The reply settled one decision. It must not bind any later vote.
    assert(!end.events.some(e => e.type === 'Voting' && JSON.stringify(e.cards).includes('Disputed decision')))
    // An interruption that will not be recovered can be discarded. Only then can a new session start.
    const spare = copy.hub.openActivity({ bundle: JSON.parse(JSON.stringify(bundle)), name: 'Delta' })
    const drop = op => copy.hub.projectRuntime({ op, project: spare.project, session: 1, registry: true })
    assert(activity.workflow(copy.hub.journal(spare.project)).actions.includes('stop'))
    assert.throws(() => drop('start'), /stop it to discard it/)
    assert.deepEqual(drop('stop'), { ok: true })
    const dropped = copy.hub.journal(spare.project)
    assert.equal(dropped.status, 'Stopped')
    assert.equal(dropped.recovery, undefined)
    assert.deepEqual(dropped.questions, [])
    assert.deepEqual(dropped.workflow.actions, ['start'])
    assert.throws(() => drop('stop'), /No running job/)
    assert.equal(copy.load('audit').audit(spare.project).sessions.length, 1)
    // A partial gzip or tampered digest must not make an earlier checkpoint unusable.
    const [latest, prior] = handoffStore.savedSteps(1)
    const stepPath = storage.safe('projects', '1', 'checkpoints', latest + '.json.gz')
    fs.truncateSync(stepPath, 12)
    assert.throws(() => hub.exportActivity(1, latest))
    const fallback = hub.exportActivity(1, 'latest')
    assert.equal(fallback.data.journal.events.at(-2).id, prior)
    assert.equal(copy.hub.openActivity({ bundle: fallback }).voters, 15)
    assert.equal(hub.journal(1).status, 'Ready for inspection')
  }
)

test('Executable-only evidence keeps logical objections private and costs no additional reviews', async () => {
  const { result, log } = await split({
    executable: true,
    disputePolicy: 'consensus-v3',
    policy: 'consensus',
    first: 3
  })
  assert.equal(result.accepted, false)
  assert.equal(result.comparison.raw.finalUnsupported, 2)
  assert.equal(result.comments.length, 0)
  assert.ok(!log.some(e => ['Disputed', 'Discussion', 'Assessment', 'Challenge review'].includes(e.type)))
  const conflict = voting.classify(
    JSON.stringify({ ...no, required: 'Port is 80', observed: 'Port is 81' }),
    { E1: 'Port is 80', E2: 'Port is 81' },
    [],
    false,
    'Port is 81',
    true,
    'consensus-v3',
    true
  )
  assert.ok(conflict.nonblocking && !conflict.proof)
  const existing = voting.classify(
    JSON.stringify({ ...no, kind: 'failure', required: 'T1', observed: 'FAIL' }),
    { E2: 'Example' },
    [{ id: 'T1', name: 'Output', steps: [['text', 'body', 'hello']], passed: false }],
    false,
    'Example',
    true,
    'consensus-v3',
    true
  )
  assert.ok(existing.proof)
})
test('Reasoned consensus requires a reason for approval, not proof of an unbuilt feature', () => {
  const read = (x, version = voting.consensusPolicy) =>
    voting.classify(JSON.stringify(x), { E2: 'Add a filter' }, [], false, 'Add a filter', true, version, true)
  const vote = { vote: 'YES', evidence: 'E2' }
  for (const reason of [undefined, '', 'YES', 'OK', 'agree']) assert.throws(() => read({ ...vote, reason }))
  const reason = 'Filtering helps users find urgent work.'
  assert.equal(read({ ...vote, reason }).reason, reason)
  assert.throws(() => read({ ...vote, reason, evidence: 'E9' }))
  const objection = {
    ...vote,
    vote: 'NO',
    reason: 'The filter hides unassigned work.',
    correction: 'Include unassigned work.'
  }
  // The current rule keeps an unproven NO as an ordinary NO. consensus-v4 made it advisory.
  const current = read(objection)
  assert.ok(!current.nonblocking && !current.proof && !current.yes && current.originalVote === 'NO')
  assert.ok(read(objection, 'consensus-v4').nonblocking)
  const proven = voting.classify(
    JSON.stringify({
      vote: 'NO',
      kind: 'failure',
      evidence: 'E2',
      reason: 'Score did not reset.',
      required: 'T1',
      observed: 'FAIL'
    }),
    { E2: 'Reset score' },
    [{ id: 'T1', name: 'Reset', steps: [['click', '#reset']], passed: false }],
    false,
    'Reset score',
    true,
    voting.consensusPolicy,
    true
  )
  assert.ok(proven.proof)
  assert.equal(proven.correction, '')
  const concern = { ...vote, vote: 'NO', reason: 'The filter may hide unassigned work.' }
  assert.equal(read(concern).reason, concern.reason)
  assert.ok(read(concern, 'consensus-v4').nonblocking)
  assert.throws(() => read({ ...concern, reason: '' }))
  assert.throws(() => read({ vote: 'UNCERTAIN', evidence: 'E2' }))
})
test('consensus-v4 effective consent preserves original NOs for audit, statistics and replay', async t => {
  const { load } = install(t)
  const file = load('storage').journal(1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const policy = 'consensus',
    disputePolicy = 'consensus-v4'
  const options = { policy, disputePolicy, executable: true }
  for (const first of [0, 1, 2, 3, 4, 5]) {
    const { result, log } = await split({ ...options, first })
    assert.ok(result.accepted)
    assert.equal(result.comparison.effectiveApprovals, 5)
    assert.equal(result.comparison.raw.finalYes, first)
    assert.equal(result.comparison.raw.finalUnsupported, 5 - first)
    assert.ok(!log.some(e => e.type === 'Disputed'))
    assert.equal(log.filter(e => e.type === 'Discussion').length, first < 4 ? 1 : 0)
    assert.equal(log.filter(e => e.type === 'Assessment').length, first < 4 ? 5 : 0)
    assert.equal(log.filter(e => e.type === 'Ballot').length, first < 4 ? 5 : 0)
    if (first === 4) assert.ok(result.notes.some(n => n.kind === 'unverified' && n.text.includes('widget is hidden')))
    if (first === 3) {
      const exchange = log.find(e => e.type === 'Discussion').claims.join(' ')
      assert.match(exchange, /widget is visible/)
      assert.match(exchange, /widget is hidden/)
      assert.doesNotMatch(exchange, /A01|voted no|\bYES\b|\bNO\b/i)
    }
    const d = log.find(e => e.type === 'Decision')
    assert.equal(d.ballots.filter(b => b.originalVote === 'NO').length, 5 - first)
    assert.equal(require('../src/storage/activity.cjs').voteScore(log, 5).matches, first === 5 ? 1 : 0)
    const time = new Date().toISOString()
    fs.writeFileSync(
      file,
      JSON.stringify({
        project: 1,
        actors: [1, 2, 3, 4, 5].map(id => ({ id })),
        sessions: [
          {
            id: 1,
            start: time,
            votingProtocol: voting.protocol,
            votingPolicy: policy,
            disputePolicy,
            evidencePolicy: 'executable-v1'
          }
        ],
        events: log.map(e => ({ ...e, time, session: 1 }))
      })
    )
    const [report] = load('audit').audit(1).sessions[0].decisions
    assert.equal(report.originalRejections, 5 - first)
    assert.equal(report.effectiveApprovals, 5)
    assert.equal(report.explicitApprovals, first)
    assert.equal(report.no, 0)
  }
  const ballots = [
    ...Array(8).fill({ originalVote: 'YES' }),
    ...Array(7).fill({ originalVote: 'NO', nonblocking: true })
  ]
  const rule = () => voting.ballotRule(policy, ballots, disputePolicy)
  const review = () => voting.reviewReason(policy, ballots, { disputePolicy, executable: true })
  assert.equal(review(), 'Below 80% explicit support')
  for (const dissent of [0, 1, 3, 4, 7, 11, 12, 14, 15]) {
    ballots.fill({ originalVote: 'YES' })
    ballots.fill({ originalVote: 'NO', nonblocking: true }, 0, dissent)
    assert.equal(review(), dissent >= 4 ? 'Below 80% explicit support' : null)
    assert.equal(rule().effectiveApprovals, 15)
  }
  ballots.fill({ originalVote: 'YES' }, 0, 8)
  ballots.fill({ originalVote: 'NO', nonblocking: true }, 8)
  assert.equal(voting.ballotRule(policy, ballots, 'consensus-v3').ratified, false)
  assert.equal(rule().effectiveApprovals, 15)
  ballots.fill({ originalVote: 'UNCERTAIN' }, 0, 3)
  assert.ok(rule().ratified)
  ballots[3] = { originalVote: 'UNCERTAIN' }
  assert.ok(!rule().ratified && rule().disputed)
  ballots.fill({ originalVote: 'YES' })
  ballots[0] = { originalVote: 'NO', proof: 'T1 failed' }
  assert.equal(review(), 'Objection or clarification')
  assert.ok(!rule().ratified && rule().disputed)
  assert.equal(
    (await split({ ...options, first: 0, check: { passed: false, text: 'Failed gate' } })).result.accepted,
    false
  )
})
test('Verified consensus separates unsupported NO, abstention and proven objections', async t => {
  const policy = 'consensus',
    disputePolicy = 'consensus-v3'
  const { load } = install(t)
  const file = load('storage').journal(1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  for (const dissent of [
    no,
    { vote: 'NO', evidence: 'E2', reason: 'The widget is invisible.', correction: 'Make it visible.' }
  ]) {
    for (const first of [5, 4, 3, 0]) {
      const { result, log } = await split({ policy, disputePolicy, first, dissent })
      assert.equal(result.accepted, first >= 4)
      assert.equal(result.comments.length, 0)
      assert.equal(result.comparison.accepted, result.accepted)
      assert.equal(result.comparison.raw.finalUnsupported, 5 - first)
      assert.equal(
        log.some(e => e.type === 'Disputed'),
        false
      )
      assert.equal(
        log.some(e => e.type === 'Discussion'),
        first < 4
      )
      const time = new Date().toISOString()
      fs.writeFileSync(
        file,
        JSON.stringify({
          project: 1,
          actors: [1, 2, 3, 4, 5].map(id => ({ id })),
          sessions: [{ id: 1, start: time, votingProtocol: voting.protocol, votingPolicy: policy, disputePolicy }],
          events: log.map(e => ({ ...e, time, session: 1 }))
        })
      )
      const [decision] = load('audit').audit(1).sessions[0].decisions
      assert.equal(decision.no, 0)
      assert.equal(decision.explicitApprovals, first)
    }
  }
  const proven = voting.classify(
    JSON.stringify({ ...no, required: 'Port is 80', observed: 'Port is 81' }),
    { E1: 'Port is 80', E2: 'Port is 81' },
    [],
    false,
    'Port is 81',
    true,
    disputePolicy
  )
  assert.ok(proven.proof)
  const approvals = Array(4).fill({ originalVote: 'YES' })
  assert.ok(voting.ballotRule(policy, [...approvals, proven], disputePolicy).disputed)
  assert.ok(
    voting.ballotRule(
      policy,
      [...approvals.slice(1), { originalVote: 'UNCERTAIN' }, { originalVote: 'UNCERTAIN' }],
      disputePolicy
    ).disputed
  )
  assert.equal(
    (await split({ policy, disputePolicy, first: 5, check: { passed: false, text: 'Failed gate' } })).result.accepted,
    false
  )
})
test('Consensus polls everyone once and escalates a persistent lone objection after mediation', async () => {
  const policy = 'consensus'
  const clean = await split({ policy, first: 5 })
  assert.equal(clean.log.filter(e => e.type === 'Initial ballot').length, 5)
  assert.equal(clean.log.filter(e => e.type === 'Assessment').length, 0)
  let requests = 0
  const disputed = await split({
    policy,
    first: 4,
    second: 4,
    confirmed: true,
    check: { passed: true, text: 'Visible' },
    operator: async detail => {
      requests++
      assert.match(detail, /proposal/)
      return disputes.revise
    }
  })
  assert.equal(requests, 1)
  assert.equal(disputed.result.accepted, false)
  assert.equal(disputed.log.filter(e => e.type === 'Initial ballot').length, 10)
  assert.equal(disputed.log.filter(e => e.type === 'Ballot').length, 5)
  assert.equal(disputed.log.filter(e => e.type === 'Resolution proposed').length, 1)
})

test('Token report counts retries and distinguishes unavailable usage from zero', () => {
  const { tokens, report } = require('../src/models/usage.cjs')
  const request = { model: 'local', activity: 'Voting' }
  const summary = report([
    { ...request, ...tokens({ prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 }) },
    { ...request, ...tokens({ input_tokens: 8, output_tokens: 2, cached_input_tokens: 5 }) },
    { ...request, failed: true }
  ])
  assert.equal(summary.calls, 3)
  assert.equal(summary.missing, 1)
  assert.equal(summary.total, 24)
  assert.equal(summary.models.local.input, 18)
  assert.equal(summary.activities.Voting.output, 6)
})

test('Compact ballots require a real citation and preserve objections, uncertainty and longer quotes', () => {
  const cards = { E1: 'Goal', E2: 'Proposal' }
  const read = value => voting.classify(JSON.stringify(value), cards, [], false, cards.E2, true)
  const approval = { vote: 'YES', evidence: 'E2' }
  const approved = ballots => voting.ballotRule('consensus', ballots, 'consensus-v2').ratified
  assert(approved([read(approval)]))
  assert.throws(() => read({ ...approval, evidence: 'E9' }))
  assert.throws(() => read({ ...approval, reason: 'Missing board.' }))
  assert.throws(() => read({ vote: 'NO', evidence: 'E2' }))
  assert(!approved([read({ vote: 'UNCERTAIN', evidence: 'E1', reason: 'Which board size?' })]))
  assert(!read({ vote: 'NO', evidence: 'E2', reason: 'Missing board.', correction: 'Add the board.' }).yes)
  const objection = read({ ...no, required: 'x'.repeat(139) })
  assert.equal(objection.required.length, 139)
  assert(!approved([objection]))
  // A long reason keeps its first 220 characters instead of costing a second review.
  const verbose = voting.classify(
    JSON.stringify({ vote: 'YES', evidence: 'E2', reason: 'The proposal fits. '.repeat(20) }),
    cards,
    [],
    false,
    cards.E2,
    true,
    'consensus-v8'
  )
  assert.equal(verbose.reason.length, 220)
  assert.equal(verbose.yes, true)
})

test('A failed ballot can resume in the same session without repeating completed votes', async t => {
  // This replay starts from the legacy planning vote.
  const previousWorkflow = process.env.AGORA_WORKFLOW
  process.env.AGORA_WORKFLOW = 'legacy'
  t.after(() => {
    if (previousWorkflow === undefined) delete process.env.AGORA_WORKFLOW
    else process.env.AGORA_WORKFLOW = previousWorkflow
  })
  const { hub, load } = install(t)
  setup(hub)
  let votes = 0
  const fixture = http.createServer(async (req, res) => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }))
    let body = ''
    for await (const part of req) body += part
    const [system, user] = JSON.parse(body).messages.map(m => m.content)
    let content
    if (system.includes('All supplied documents')) {
      votes++
      if (votes === 15) {
        await wait(hub, r => r.events.filter(e => e.type === 'Initial ballot').length === 14)
        res.writeHead(503)
        return res.end('{}')
      }
      content =
        votes === 16 || votes === 17 ? {} : { vote: 'YES', evidence: 'E2', reason: 'The widget has a clear owner.' }
    } else if (system.includes('Confirm the assignment'))
      content = { plan: 'Complete the assigned task.', answer: 'task plan' }
    else if (user.startsWith('Suggest project skills'))
      content = { skills: [{ name: 'Validation', guide: 'Inspect results', agents: [1] }] }
    else if (user.startsWith('Review one proposed scope'))
      content = { concern: false, quote: '', reason: 'The widget has an assigned owner.' }
    else if (user.includes('As Planner'))
      content = { plan: 'Deliver widget', tasks: [{ title: 'Widget', owner: 1, work: 'Make a widget', after: [] }] }
    else return
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }] }))
  })
  await new Promise(done => fixture.listen(0, '127.0.0.1', done))
  t.after(() => {
    fixture.closeAllConnections()
    fixture.close()
  })
  load('registry').save({
    providers: [{ name: 'local', url: 'http://127.0.0.1:' + fixture.address().port + '/v1' }],
    bindings: [{ team: '*', target: '*', provider: 'local', model: 'fixture' }]
  })
  const command = op => hub.projectRuntime({ op, project: 1, registry: true, session: 1 })
  command('start')
  const interrupted = await wait(hub, r => r.status === 'Interrupted')
  assert.equal(interrupted.events.filter(e => e.type === 'Initial ballot').length, 14)
  await command('recover')
  const malformed = await wait(hub, r => r.status === 'Interrupted' && r.events.length > interrupted.events.length)
  assert.equal(malformed.events.filter(e => e.type === 'Invalid review').length, 2)
  await command('recover')
  const resumed = await wait(hub, r => r.events.some(e => e.type === 'Decision'))
  assert.equal(resumed.sessions.length, 1)
  assert.equal(votes, 18)
  assert.equal(resumed.events.filter(e => e.type === 'Initial ballot').length, 15)
  await command('suspend')
})

test('Consensus counts abstentions against the full roster and preserves prior rules', () => {
  function accepts(size, yes, last = 'UNCERTAIN', version = 'consensus-v2') {
    const ballots = Array.from({ length: size }, (_, index) => ({
      originalVote: index < yes ? 'YES' : last
    }))
    return voting.ballotRule('consensus', ballots, version).ratified
  }
  assert(accepts(15, 12))
  assert(!accepts(15, 11))
  assert(!accepts(15, 14, 'NO'))
  assert(!accepts(15, 14, 'UNCERTAIN', 'consensus-v1'))
  assert(!accepts(15, 0))
  assert(accepts(21, 17))
  assert(!accepts(21, 16))
})

test('One abstention in five allows consensus without discussion', async () => {
  const dissent = { vote: 'UNCERTAIN', evidence: 'E1', reason: 'Cannot assess the layout.' }
  const { result, log } = await split({ policy: 'consensus', first: 4, dissent })
  assert.equal(result.accepted, true)
  assert.equal(result.comments.length, 0)
  assert.equal(log.filter(e => e.type === 'Decision').length, 1)
  assert(!log.some(e => e.type === 'Discussion'))
})

test('A proven NO is discussed once, while a lone unproven NO passes without discussion', async t => {
  const { load } = install(t)
  const file = load('storage').journal(1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const approve = { vote: 'YES', evidence: 'E2', reason: 'The service listens on the configured port.' }
  // Quoting two directly conflicting clauses proves the objection.
  const proven = {
    vote: 'NO',
    kind: 'conflict',
    evidence: 'E2',
    reason: 'The submission uses another port.',
    required: 'Port is 80',
    observed: 'Port is 81'
  }
  const unproven = { vote: 'NO', evidence: 'E2', reason: 'The port may be blocked on some hosts.' }
  async function decide(disputePolicy, first, final = first) {
    const log = []
    const actors = [1, 2, 3, 4, 5].map(id => ({ id, role: 'Reviewer' }))
    const result = await voting.deliberate({
      actors,
      policy: 'consensus',
      disputePolicy,
      maker: actors[0],
      goal: 'Port is 80',
      evidence: 'Port is 81',
      question: 'Does the configuration meet the requirement?',
      meaning: 'Review the configuration.',
      signal: new AbortController().signal,
      call: async (a, system, prompt, schema, signal, stage) => ({
        raw: JSON.stringify(a.id < 5 ? approve : stage === 'final' ? final : first),
        model: 'base'
      }),
      event: (type, text, data) => {
        const e = { type, text, ...data, id: log.length + 1 }
        log.push(e)
        return e
      }
    })
    return { result, log, types: log.map(e => e.type) }
  }
  const current = voting.consensusPolicy
  const kept = await decide(current, proven)
  assert.equal(kept.log.find(e => e.type === 'Discussion').review, 'Proven objection')
  assert(kept.log.find(e => e.type === 'Discussion').claims.some(claim => /Port is 80 ↔ Port is 81/.test(claim)))
  assert(kept.types.includes('Final voting'))
  assert(!kept.types.includes('Disputed'), 'A proof that still stands declines without escalation')
  assert.equal(kept.result.accepted, false)
  assert.equal(kept.log.find(e => e.type === 'Decision').text, 'Declined · 4 yes · 1 no · 0 abstained')
  const time = new Date().toISOString()
  fs.writeFileSync(
    file,
    JSON.stringify({
      project: 1,
      actors: [1, 2, 3, 4, 5].map(id => ({ id })),
      sessions: [
        { id: 1, start: time, votingProtocol: voting.protocol, votingPolicy: 'consensus', disputePolicy: current }
      ],
      events: kept.log.map(e => ({ ...e, time, session: 1 }))
    })
  )
  assert.equal(load('audit').audit(1).sessions[0].decisions[0].accepted, false)

  const withdrawn = await decide(current, proven, approve)
  assert(withdrawn.types.includes('Discussion'))
  assert.equal(withdrawn.result.accepted, true)

  const lone = await decide(current, unproven)
  assert(!lone.types.includes('Discussion'))
  assert.equal(lone.result.accepted, true)

  const recorded = await decide('consensus-v7', proven)
  assert(!recorded.types.includes('Discussion'), 'Saved v7 sessions decline a proven NO at once')
  assert.equal(recorded.result.accepted, false)
})
test('Symmetric routing keeps both clear majorities and combines only split reviews', async () => {
  const setup = { policy: 'consensus', disputePolicy: voting.consensusPolicy }
  for (const first of [0, 1, 2, 3, 4, 5]) {
    const { log, result } = await split({ ...setup, first })
    const divided = first === 2 || first === 3
    assert.equal(log.filter(e => e.type === 'Assessment').length, 0)
    assert.equal(log.filter(e => e.type === 'Ballot').length, divided ? 5 : 0)
    assert.equal(
      log.some(e => e.type === 'Disputed'),
      divided
    )
    if (!divided) assert.equal(result.accepted, first >= 4)
  }
  const failed = await split({ ...setup, first: 3, check: { kind: 'browser', passed: false, text: 'Failed.' } })
  assert.equal(failed.result.accepted, false)
  assert.ok(!failed.log.some(e => e.type === 'Discussion' || e.type === 'Disputed'))
})

test('Historical v6 consensus discusses every NO, needs 80% explicit YES and escalates the rest', async t => {
  const { load } = install(t)
  const file = load('storage').journal(1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const policy = 'consensus',
    disputePolicy = 'consensus-v6'
  const uncertain = { vote: 'UNCERTAIN', evidence: 'E1', reason: 'The widget size is unspecified.' }
  const types = log => log.map(e => e.type)
  const audit = log => {
    const time = new Date().toISOString()
    fs.writeFileSync(
      file,
      JSON.stringify({
        project: 1,
        actors: [1, 2, 3, 4, 5].map(id => ({ id })),
        sessions: [{ id: 1, start: time, votingProtocol: voting.protocol, votingPolicy: policy, disputePolicy }],
        events: log.map(e => ({ ...e, time, session: 1 }))
      })
    )
    return load('audit').audit(1).sessions[0].decisions
  }

  // Four YES and one abstention reach 80% without discussion.
  const abstention = await split({ policy, disputePolicy, first: 4, dissent: uncertain })
  assert.ok(abstention.result.accepted)
  assert.ok(!types(abstention.log).includes('Discussion'))
  assert.equal(audit(abstention.log)[0].abstained, 1)

  // One unproven NO opens discussion. Its reason reaches the author. Four YES on the revote approve.
  const lone = await split({ policy, disputePolicy, first: 4 })
  assert.ok(lone.result.accepted)
  assert.equal(types(lone.log).filter(type => type === 'Discussion').length, 1)
  assert.ok(!types(lone.log).includes('Disputed'))
  assert.equal(lone.result.comments.length, 1)
  assert.equal(lone.log.find(e => e.type === 'Decision').text, 'Approved · 4 yes · 1 no · 0 abstained')
  assert.equal(audit(lone.log)[0].no, 1)
  assert.deepEqual(
    [activity.voteScore(lone.log, 5).total, activity.voteScore(lone.log, 5).matches],
    [1, 0],
    'An unproven NO counts toward agent accuracy'
  )

  // Three YES and two abstentions fall short. The team adopts the Orchestrator proposal.
  const short = await split({ policy, disputePolicy, first: 3, dissent: uncertain })
  assert.ok(short.result.accepted)
  assert.equal(short.result.resolution.source, 'team')
  assert.equal(audit(short.log).length, 2)

  // A unanimous NO never passes. The Orchestrator sees every reason and the user decides.
  let asked = 0
  const rejected = await split({
    policy,
    disputePolicy,
    first: 0,
    second: 0,
    operator: async () => {
      asked++
      return disputes.revise
    }
  })
  assert.equal(rejected.result.accepted, false)
  assert.equal(asked, 1)
  for (const type of ['Discussion', 'Disputed', 'Resolution proposed', 'Dispute resolved'])
    assert.ok(types(rejected.log).includes(type), type)
  assert.ok(rejected.log.find(e => e.type === 'Disputed').opposing.some(text => /widget is hidden/.test(text)))
  assert.equal(rejected.log.find(e => e.type === 'Dispute resolved').source, 'operator')
  assert.deepEqual(
    rejected.log.filter(e => e.type === 'Decision').map(e => e.yes),
    [false, false]
  )

  const seats = (yesCount, rest) => [
    ...Array(yesCount).fill({ originalVote: 'YES' }),
    ...Array(15 - yesCount).fill(rest)
  ]
  const rule = ballots => voting.ballotRule(policy, ballots, disputePolicy)
  const review = ballots => voting.reviewReason(policy, ballots, { disputePolicy, executable: true })
  assert.ok(rule(seats(12, { originalVote: 'NO' })).ratified)
  assert.ok(rule(seats(0, { originalVote: 'NO' })).disputed)
  assert.ok(rule(seats(11, { originalVote: 'UNCERTAIN' })).disputed)
  assert.ok(rule(seats(14, { originalVote: 'NO', proof: 'T1 · Reset' })).disputed)
  assert.equal(review(seats(14, { originalVote: 'NO' })), 'Objection')
  assert.equal(review(seats(14, { originalVote: 'UNCERTAIN' })), null)
  assert.equal(review(seats(11, { originalVote: 'UNCERTAIN' })), 'Below 80% explicit support')
})

test('The orchestrator proposes a draft roster from the team purpose and the user applies it', async t => {
  const { hub, load } = install(t)
  const engineers = { name: 'Engineer', count: 9, work: 'Build the board, moves and merges.' }
  const testers = { name: 'Tester', count: 6, work: 'Write and run browser tests for every move.' }
  const why = 'Most seats build the game. Testers check moves and merges independently.'
  // The first reply has 2 members, too few for independent review. The orchestrator corrects it once.
  const replies = [
    { roles: [{ ...engineers, count: 2 }], why },
    { roles: [engineers, testers], why }
  ]
  const requests = []
  const fixture = http.createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    const content = JSON.stringify(replies[requests.length - 1])
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content } }] }))
  })
  await new Promise(done => fixture.listen(0, '127.0.0.1', done))
  t.after(() => fixture.close())
  let team = hub.teamCommand({ action: 'create', name: 'Puzzle' })
  team = hub.teamCommand({
    action: 'brief',
    id: team.id,
    version: team.version,
    channel: 'chat',
    model: 'Starter',
    purpose: 'Build a 2048 puzzle game in one HTML file.'
  })
  await assert.rejects(
    hub.setupCommand({ action: 'plan', id: team.id, version: team.version }),
    /Assign a model to the orchestrator/
  )
  load('registry').save({
    providers: [{ name: 'local', url: 'http://127.0.0.1:' + fixture.address().port + '/v1' }],
    bindings: [{ team: '*', target: '*', provider: 'local', model: 'fixture' }]
  })
  await assert.rejects(hub.setupCommand({ action: 'plan', id: team.id, version: team.version - 1 }), /Setup changed/)
  assert.throws(() => hub.teamCommand({ action: 'plan', id: team.id, version: team.version }), /Ask the orchestrator/)
  team = await hub.setupCommand({ action: 'plan', id: team.id, version: team.version })
  assert.equal(requests.length, 2)
  assert.match(requests[0].messages[1].content, /2048 puzzle game/)
  assert.match(requests[1].messages.at(-1).content, /total from 3 to 21/)
  assert.deepEqual(
    team.proposal.map(role => [role.name, role.count]),
    [
      ['Engineer', 9],
      ['Tester', 6]
    ]
  )
  assert.equal(team.suggested.why, why)
  assert.equal(team.roles.length, 0, 'A proposal changes nothing until the user applies it')
  team = hub.teamCommand({ action: 'suggest', id: team.id, version: team.version })
  assert.deepEqual(
    team.roles.map(role => role.name),
    ['Engineer', 'Tester']
  )
  assert.equal(team.members.length, 15)
  team = hub.teamCommand({
    action: 'brief',
    id: team.id,
    version: team.version,
    channel: 'chat',
    model: 'Starter',
    purpose: 'Build a sudoku game.'
  })
  assert.equal(team.suggested, undefined, 'A new purpose discards the old proposal')
})

test('A request cancelled by a failed sibling is not saved as a failure of its own', async () => {
  const replay = require('../src/storage/recovery.cjs')
  const r = { actors: [], tickets: [], events: [] }
  replay.checkpoint(r, { id: 1 }, {}, {})
  const live = replay.recorder(r, false, new AbortController().signal)
  const round = new AbortController()
  const failed = live.effect('model', [1], async () => {
    throw Object.assign(Error('Local endpoint returned HTTP 500'), { status: 500 })
  })
  const cancelled = live.effect(
    'model',
    [2],
    () => new Promise((_, reject) => round.signal.addEventListener('abort', () => reject(round.signal.reason)))
  )
  const err = await failed.catch(e => e)
  round.abort()
  await assert.rejects(cancelled, { name: 'AbortError' })
  assert.equal(r.recovery.effects.length, 1)
  assert.equal(r.recovery.effects[0].failure.status, 500)
  assert.equal(err.failedModelEffect, r.recovery.effects[0].key)
})

test('A refused schema stops structured output only once the plain request succeeds', async t => {
  const { createModelClient } = require('../src/models/client.cjs')
  let plain = 400
  const service = http.createServer(async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    res.writeHead(JSON.parse(text).response_format ? 400 : plain)
    res.end(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }))
  })
  await new Promise(done => service.listen(0, '127.0.0.1', done))
  t.after(() => service.close())
  const endpoint = 'http://127.0.0.1:' + service.address().port + '/v1'
  const client = createModelClient({
    session: {},
    actors: [],
    signal: new AbortController().signal,
    requests: new Set(),
    auth: () => null,
    event() {}
  })
  client.pools.set(endpoint, { slots: 1, structured: true, streaming: false, active: 0, waiters: [] })
  const current = { endpoint, provider: 'fixture', actor: 1, model: 'fixture', mode: 'review' }
  const body = () => ({
    max_tokens: 8,
    messages: [{ role: 'user', content: 'Reply' }],
    response_format: { type: 'json_schema' }
  })
  // The endpoint refuses the request with and without a schema, so the schema was not the cause.
  const refused = body()
  await assert.rejects(client.completeChat(current, refused), { status: 400 })
  assert.equal(client.pools.get(endpoint).structured, true)
  assert.deepEqual(refused.response_format, { type: 'json_schema' })
  plain = 200
  const result = await client.completeChat(current, body())
  assert.equal(result.choices[0].message.content, 'ok')
  assert.equal(client.pools.get(endpoint).structured, false)
})

test('A project that never ran can still be finished', t => {
  const storage = installation(t).load('storage')
  const p = { id: 1, name: 'Draft', brief: 'Unstarted', criteria: '', revision: 1 }
  storage.snapshot(p, undefined, 'finish')
  const saved = storage.history(1, 'finish-1')
  assert.equal(saved.project.name, 'Draft')
  assert.deepEqual(saved.performance, [])
})

test('A model response beyond the size limit is refused instead of buffered', async t => {
  const { createModelClient } = require('../src/models/client.cjs')
  const service = http.createServer((req, res) => {
    req.resume()
    res.writeHead(200)
    const block = 'x'.repeat(2 ** 20)
    const more = () => {
      while (!res.destroyed && res.write(block));
      if (!res.destroyed) res.once('drain', more)
    }
    res.on('error', () => {})
    more()
  })
  await new Promise(done => service.listen(0, '127.0.0.1', done))
  t.after(() => {
    service.closeAllConnections()
    service.close()
  })
  const endpoint = 'http://127.0.0.1:' + service.address().port + '/v1'
  const client = createModelClient({
    session: {},
    actors: [],
    signal: new AbortController().signal,
    requests: new Set(),
    auth: () => null,
    event() {}
  })
  client.pools.set(endpoint, { slots: 1, structured: false, streaming: false, active: 0, waiters: [] })
  const current = { endpoint, provider: 'fixture', actor: 1, model: 'fixture', mode: 'review' }
  await assert.rejects(
    client.completeChat(current, { max_tokens: 8, messages: [{ role: 'user', content: 'Reply' }] }),
    /exceeds 32 MB/
  )
  assert.equal(client.pools.get(endpoint).active, 0)
})

test('Malformed and interrupted model responses fail the request and release its slot', async t => {
  const { createModelClient } = require('../src/models/client.cjs')
  const event = obj => 'data: ' + JSON.stringify(obj) + '\n\n'
  const replies = {
    'not json': res => res.end('<html>Bad gateway</html>'),
    'cut off': res => {
      res.write('{"choices":[{"message":{"content":"par')
      res.destroy()
    },
    'no terminator': res => {
      res.setHeader('Content-Type', 'text/event-stream')
      res.end(event({ choices: [{ delta: { content: 'YES' }, finish_reason: 'stop' }] }))
    },
    'broken event': res => {
      res.setHeader('Content-Type', 'text/event-stream')
      res.end('data: {"choices":[\n\ndata: [DONE]\n\n')
    },
    'provider error': res => {
      res.setHeader('Content-Type', 'text/event-stream')
      res.end(event({ error: { message: 'out of memory' } }) + 'data: [DONE]\n\n')
    }
  }
  const service = http.createServer(async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    replies[JSON.parse(text).messages[0].content](res)
  })
  await new Promise(done => service.listen(0, '127.0.0.1', done))
  t.after(() => {
    service.closeAllConnections()
    service.close()
  })
  const endpoint = 'http://127.0.0.1:' + service.address().port + '/v1'
  const requests = new Set(),
    session = {}
  const client = createModelClient({
    session,
    actors: [],
    signal: new AbortController().signal,
    requests,
    auth: () => null,
    event() {}
  })
  client.pools.set(endpoint, { slots: 1, structured: false, streaming: true, active: 0, waiters: [] })
  const current = { endpoint, provider: 'fixture', actor: 1, model: 'fixture', mode: 'review' }
  for (const [name, pattern] of [
    ['not json', /Invalid JSON/],
    ['cut off', /failed: ECONNRESET|aborted|Invalid JSON/],
    ['no terminator', /Incomplete streaming/],
    ['broken event', /Invalid stream/],
    ['provider error', /Invalid stream/]
  ]) {
    await assert.rejects(
      client.completeChat(current, { max_tokens: 8, messages: [{ role: 'user', content: name }] }),
      pattern,
      name
    )
    assert.equal(client.pools.get(endpoint).active, 0, name)
    assert.equal(requests.size, 0, name)
  }
  assert.equal(session.inference.length, 5)
  assert(session.inference.every(x => x.failed))
})

// A fixed seed keeps the generated cases identical on every run.
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

test('No generated storage path leaves the data folder', t => {
  const { root, load } = installation(t)
  const storage = load('storage')
  const base = path.join(root, 'data') + path.sep
  const random = seeded(7)
  const pick = list => list[Math.floor(random() * list.length)]
  const pieces = ['..', '.', '/', '\\', 'a', 'B', '7', '_', '-', '%2e', ':', ' ', '\0', 'C:', '~', '*', 'é', 'con']
  let accepted = 0
  for (let i = 0; i < 4000; i++) {
    const parts = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
      Array.from({ length: Math.floor(random() * 4) }, () => pick(pieces)).join('')
    )
    let file
    try {
      file = storage.safe(...parts)
    } catch (e) {
      assert.match(e.message, /Invalid storage path/, JSON.stringify(parts))
      continue
    }
    accepted++
    assert(path.resolve(file).startsWith(base), JSON.stringify(parts))
    assert.equal(path.relative(base, file).split(path.sep).length, parts.length, JSON.stringify(parts))
  }
  assert(accepted > 50)
})

test('Generated task plans are accepted exactly when each task depends only on earlier ones', () => {
  const { parse } = require('../src/workflow/plan.cjs')
  const actors = Array.from({ length: 6 }, (_, i) => ({ id: i + 1 }))
  const random = seeded(11)
  const values = [0, 1, 2, 3, 4, 5, 6, 7, -1, 1.5, '1', null]
  let accepted = 0
  for (let i = 0; i < 3000; i++) {
    const tasks = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, index) => ({
      owner: 1 + (index % 6),
      title: 'Task ' + (index + 1),
      work: 'Build part ' + (index + 1),
      // Mostly valid references, with an occasional forward, repeated or malformed one.
      after: Array.from({ length: Math.floor(random() * 3) }, () =>
        random() < 0.85 ? 1 + Math.floor(random() * (index + 1)) : values[Math.floor(random() * values.length)]
      )
    }))
    const expected = tasks.every(
      (task, index) =>
        new Set(task.after).size === task.after.length &&
        task.after.every(n => Number.isInteger(n) && n >= 1 && n <= index)
    )
    const source = JSON.stringify({ plan: 'Build', tasks })
    if (!expected) {
      assert.throws(() => parse(source, actors), /may only depend on earlier task numbers/, source)
      continue
    }
    accepted++
    assert.deepEqual(parse(source, actors).tasks, tasks)
  }
  assert(accepted > 200)
})

test('Generated journals never offer a control that contradicts the session state', () => {
  const random = seeded(23)
  const types = [
    'Connecting',
    'Objective',
    'Voting',
    'Discussion',
    'Final voting',
    'Ballot',
    'Decision',
    'Disputed',
    'Team blocker',
    'Resolution proposed',
    'Resolution unavailable',
    'Dispute resolved',
    'Waiting for input',
    'Input received',
    'Interrupted',
    'Resumed',
    'Ready for inspection',
    'Stopped',
    'Blocked'
  ]
  const chance = p => random() < p
  for (let i = 0; i < 4000; i++) {
    const events = Array.from({ length: Math.floor(random() * 9) }, (_, index) => ({
      id: index + 1,
      type: types[Math.floor(random() * types.length)]
    }))
    const r = {
      events,
      running: chance(0.5),
      paused: chance(0.3),
      states: chance(0.5) ? { 1: { status: chance(0.5) ? 'Working' : 'Idle' } } : {},
      questions: chance(0.4) ? [{ id: 1, kind: chance(0.5) ? 'direction' : 'clarify' }] : []
    }
    if (chance(0.5)) r.recovery = {}
    const label = JSON.stringify(r)
    const view = activity.workflow(r)
    const can = name => view.actions.includes(name)
    assert.equal(view.head, events.at(-1)?.id || 0, label)
    assert.equal(new Set(view.actions).size, view.actions.length, label)
    // A stopped session can be started or recovered, never both, and never steered.
    assert.equal(can('start') || can('recover'), !r.running, label)
    assert.equal(can('recover'), !r.running && !!r.recovery && events.at(-1)?.type === 'Interrupted', label)
    assert(!(can('start') && can('recover')), label)
    // A live session is either paused or can be paused, and only it accepts input.
    assert.equal(can('pause'), r.running && !r.paused, label)
    assert.equal(can('resume'), r.running && r.paused, label)
    assert.equal(can('suspend'), r.running, label)
    assert.equal(can('input'), r.running && r.questions.length > 0, label)
    assert.equal(can('stop'), r.running || can('recover'), label)
    assert.equal(view.state === 'Paused', r.running && r.paused, label)
    if (!r.running) assert(['Idle', 'Interrupted', 'Stopped', 'Blocked', 'Ready for inspection'].includes(view.state))
  }
})

test('Generated parallel work replays in its recorded order without repeating any request', async () => {
  const replay = require('../src/storage/recovery.cjs')
  const random = seeded(31)
  const signal = new AbortController().signal
  const avoid = () => assert.fail('repeated an external operation')
  for (let round = 0; round < 60; round++) {
    const r = { actors: [], tickets: [], events: [] }
    replay.checkpoint(r, { id: 1 }, {}, {})
    const count = 2 + Math.floor(random() * 5)
    // Some requests repeat the same arguments, and some fail.
    const names = Array.from({ length: count }, () => 'job' + Math.floor(random() * 4))
    const fails = names.map(() => random() < 0.25)
    const order = names.map((_, i) => i)
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[order[i], order[j]] = [order[j], order[i]]
    }
    const run = async (recording, i, work) => {
      let text
      try {
        text = await recording.effect('browser', [names[i]], work)
      } catch (e) {
        text = 'failed: ' + e.message
      }
      const old = recording.consume('Testing', text, { actor: i })
      if (!old) r.events.push({ type: 'Testing', actor: i, text, id: r.events.length + 1 })
    }
    const live = replay.recorder(r, false, signal)
    const gates = names.map(() => Promise.withResolvers())
    const jobs = names.map((_, i) => run(live, i, () => gates[i].promise))
    for (const i of order) {
      if (fails[i]) gates[i].reject(Error('fault ' + i))
      else gates[i].resolve('result ' + i)
      await jobs[i]
    }
    const recorded = r.events.map(e => [e.actor, e.text])
    assert.deepEqual(
      recorded.map(([actor]) => actor),
      order
    )
    assert.equal(r.recovery.effects.length, count)
    const again = replay.recorder(r, true, signal)
    const repeated = names.map((_, i) => run(again, i, avoid))
    again.start({ ready() {} })
    await Promise.all([...repeated, again.done])
    assert.deepEqual(
      r.events.map(e => [e.actor, e.text]),
      recorded,
      'round ' + round
    )
    assert.equal(again.replaying, false)
  }
})

test('The current consensus rule holds for every tally of up to 25 voters', () => {
  const current = voting.consensusPolicy
  for (let n = 1; n <= 25; n++)
    for (let yes = 0; yes <= n; yes++)
      for (let no = 0; yes + no <= n; no++)
        for (const proven of no ? [false, true] : [false]) {
          const ballots = Array.from({ length: n }, (_, i) => ({
            originalVote: i < yes ? 'YES' : i < yes + no ? 'NO' : 'UNCERTAIN',
            yes: i < yes,
            proof: proven && i === yes ? 'E1' : undefined
          }))
          const label = [n, yes, no, proven].join('/')
          const rule = voting.ballotRule('consensus', ballots, current)
          // Integer arithmetic only: 80% explicit YES, and a proven NO always blocks.
          assert.equal(rule.ratified, !proven && yes * 5 >= n * 4, label)
          assert.equal(rule.disputed, !proven && yes * 5 < n * 4 && no * 5 < n * 4, label)
          // The order of the ballots never matters.
          assert.equal(voting.ballotRule('consensus', ballots.toReversed(), current).ratified, rule.ratified, label)
          // One more YES in place of an abstention never turns an approval into a rejection.
          if (rule.ratified && yes + no < n) {
            const more = ballots.with(n - 1, { originalVote: 'YES', yes: true })
            assert(voting.ballotRule('consensus', more, current).ratified, label)
          }
        }
})

test('Measured evidence is explicit in new private ballots and historical prompts are unchanged', async () => {
  const actors = [1, 2, 3].map(id => ({ id, role: 'Tester' }))
  const component = { fn: 'tick', examples: [[[719], 0]] }
  const check = { kind: 'component', passed: true, text: 'One example passed.' }
  for (const version of ['consensus-v5', voting.consensusPolicy]) {
    const seen = []
    const result = await voting.deliberate({
      actors,
      maker: actors[0],
      policy: 'consensus',
      disputePolicy: version,
      executable: true,
      goal: 'Wrap at 720.',
      evidence: 'function tick(x){return (x+1)%720}',
      question: 'Is the tick correct?',
      meaning: 'Check tick only.',
      check,
      tests: voting.examples(component, true),
      signal: new AbortController().signal,
      call: async (a, system, prompt) => {
        seen.push({ system, prompt })
        return { raw: JSON.stringify({ vote: 'YES', evidence: 'E3', reason: 'The next angle is zero.' }) }
      },
      event: () => ({ id: 1 })
    })
    assert(result.accepted)
    assert.equal(seen.length, 3)
    for (const { system, prompt } of seen) {
      assert.equal(prompt.includes('tick(719) returned 0'), version !== 'consensus-v5')
      assert.equal(system.includes('Compare the measured result'), version !== 'consensus-v5')
      assert.equal(prompt.includes('One example passed.'), version === 'consensus-v5')
    }
  }
  assert.equal(voting.executionCard({ kind: 'scope', text: 'claimed success' }, voting.examples(component)), null)
  assert.equal(voting.executionCard(check, voting.examples(component)), null)
  assert.throws(() => voting.executionCard(check, [{ passed: false }]), /contradicts/)
})
test('A required execution failure cannot be overturned by unanimous v6 support', async () => {
  const { result } = await split({
    policy: 'consensus',
    disputePolicy: voting.consensusPolicy,
    executable: true,
    first: 5,
    check: { kind: 'browser', passed: false, text: 'A required check failed.' }
  })
  assert.equal(result.accepted, false)
  assert.equal(result.comparison.blocked, true)
})
