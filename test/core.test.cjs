'use strict'
// Voting, model selection and streaming, browser harness isolation, routing and chat plugins.
const assert = require('node:assert/strict'),
  test = require('node:test')
const { resolve, local } = require('../src/models/registry.cjs')
const deliberation = require('../src/voting/voting.cjs')

test('Primary switches revoke old previews across teams without changing another operator', async t => {
  const { create } = require('../src/chat/plugins.cjs')
  const fs = require('node:fs')
  const dir = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'agora-channels-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const inbox = new Map(),
    sent = [],
    writes = [],
    decisions = [],
    env = {}
  let seq = 0
  const providers = ['telegram', 'slack'].map(id => ({
    id,
    fields: ['CHAT'],
    directions: true,
    read: async (_, { team }) => inbox.get(team + id)?.splice(0) || [],
    send: async (_, text, signal, buttons) => sent.push({ id, text, buttons })
  }))
  for (const team of [0, 1, 2]) {
    for (const p of providers) {
      const prefix = 'AGORA_' + p.id.toUpperCase() + '_' + team
      env[prefix + '_CHAT'] = team === 2 ? '99' : '42'
      env[prefix + '_OPERATOR'] = team === 2 ? 'bob' : 'alex'
    }
  }
  const open = () =>
    create({
      file: dir + '/channels.json',
      env,
      providers,
      active: () => true,
      atomic: (file, data) => fs.writeFileSync(file, JSON.stringify(data)),
      reply: async (team, text, control) => {
        if (text === 'refuse') throw Error('The orchestrator could not produce a valid response. No action was taken.')
        writes.push([team, text])
        return control ? { text: 'Preview', decide: op => decisions.push(op) } : 'OK'
      }
    })
  let hub = open()
  const row = (team, id) => hub.list(team).find(p => p.id === id)
  const choose = (team, id, clear = false) => {
    const { operator, revision } = row(team, id)
    hub.choose(team, { id, operator, previous: revision, confirm: true, clear })
  }
  const send = async (team, id, text) => {
    inbox.set(team + id, [{ id: String(++seq), time: Date.now() + 1, text: 'Agora ' + team + ': ' + text }])
    await hub.tick()
    await hub.tick()
    return sent.at(-1)
  }
  const mode = { enabled: true, inbound: true }
  const grant = { ...mode, id: 'telegram', directions: true, control: true }
  hub.set(0, { ...mode, id: 'slack', subscriptions: ['Blocked'] })
  assert.throws(() => hub.set(0, grant), /primary/)
  assert.match((await send(0, 'slack', 'start')).text, /Read-only/)
  choose(0, 'telegram')
  choose(2, 'telegram')
  for (const team of [0, 1, 2]) hub.set(team, grant)
  assert.match((await send(1, 'telegram', 'launch')).text, /Message not sent/)
  await send(1, 'telegram', '/chat')
  // A refusal reaches the channel with the reason the built-in chat shows.
  assert.match((await send(1, 'telegram', 'refuse')).text, /⚠️ The orchestrator could not produce a valid response/)
  assert.match((await send(1, 'telegram', 'launch')).text, /Preview\n\nReply approve or reject\.$/)
  assert.equal(hub.canForward(1, 'telegram', '42'), true)
  choose(0, 'slack')
  assert.equal(hub.canForward(1, 'telegram', '42'), false)
  assert.equal(hub.canForward(0, 'slack', '42'), true)
  assert.equal(hub.canForward(0, 'slack', '99'), false)
  assert.equal(row(2, 'telegram').control, true)
  assert.equal(row(1, 'telegram').control, false)
  assert.throws(() => hub.choose(0, { id: 'telegram', operator: 'alex', previous: '', confirm: true }), /changed/)
  assert.match((await send(1, 'telegram', 'approve')).text, /Read-only/)
  assert.match((await send(1, 'telegram', '/status')).text, /Team 1 · Team 1/)
  await send(0, 'slack', '/chat')
  await send(0, 'slack', 'hello')
  hub = open()
  assert.equal(row(0, 'slack').primary, true)
  choose(0, 'telegram')
  hub.set(1, grant)
  assert.match((await send(1, 'telegram', 'approve')).text, /No matching/)
  assert.deepEqual(decisions, [])
  assert.deepEqual(writes, [
    [1, 'launch'],
    [0, 'hello']
  ])
  choose(1, 'telegram', true)
  assert.equal(
    hub.list(0).some(p => p.primary),
    false
  )
  assert.equal(row(2, 'telegram').primary, true)
  sent.length = 0
  hub.notify(0, 'Ready', false, 'Ready for inspection')
  hub.notify(0, 'Blocked', false, 'Blocked')
  await hub.tick()
  await hub.tick()
  assert.deepEqual(
    sent.filter(m => m.id === 'slack').map(m => m.text),
    ['🤖 Agora · 🔔 Update · Team 0 · Blocked']
  )
  env.AGORA_TELEGRAM_2_CHAT = '100'
  assert.equal(row(2, 'telegram').enabled, false)
  assert.equal(row(2, 'telegram').primary, false)
  assert.equal(hub.canForward(2, 'telegram', '100'), false)
  await send(2, 'telegram', 'wrong account')
  assert.equal(writes.length, 2)
})

function privatePanel(call, events) {
  const actors = [1, 2, 3].map(id => ({ id, role: 'Engineer' }))
  return deliberation.deliberate({
    actors,
    question: 'Is the update correct?',
    maker: actors[1],
    goal: 'Show all records',
    evidence: 'A row is absent.',
    meaning: 'Judge the change.',
    check: { passed: false, text: 'One record missing.' },
    tests: deliberation.testCards([{ name: 'Rows', steps: [['count', 'tr', 3]] }], [{ name: 'Rows', passed: false }]),
    signal: new AbortController().signal,
    call,
    event(type, text, data) {
      const e = { type, text, id: events.length + 1, ...data }
      events.push(e)
      return e
    }
  })
}
test('One anonymous exchange, a sealed revote and a correction to the owner', async () => {
  const events = [],
    prompts = [],
    counts = { initial: 0, discussion: 0, final: 0 }
  const v = await privatePanel(async (a, system, prompt, schema, signal, stage) => {
    counts[stage]++
    if (stage !== 'discussion') {
      const failed = schema.json_schema.schema.anyOf.find(s => s.properties.kind.enum.includes('failure'))
      assert.deepEqual(failed.properties.required.enum, ['T1'])
    }
    if (stage !== 'initial') assert.equal(counts[stage === 'discussion' ? 'initial' : 'discussion'], 3)
    prompts.push(prompt)
    await new Promise(resolve => setImmediate(resolve))
    const yes = stage === 'initial' ? a.id !== 3 : a.id === 1
    const result = { reason: yes ? 'A01 voted yes. A row is shown.' : 'One row is missing.', evidence: 'E3' }
    if (stage !== 'discussion')
      Object.assign(
        result,
        yes
          ? { vote: 'YES', kind: 'approve', correction: '' }
          : { vote: 'NO', kind: 'failure', required: 'T1', observed: 'FAIL', correction: 'Show every row.' }
      )
    return { model: 'test', raw: JSON.stringify(result) }
  }, events)
  assert.deepEqual(counts, { initial: 3, discussion: 3, final: 3 })
  assert.equal(events.filter(x => x.type === 'Discussion').length, 1)
  assert.equal(events.filter(x => x.type === 'Assessment' && x.yes === undefined).length, 3)
  for (const prompt of prompts) {
    assert.doesNotMatch(prompt, /A01|voted yes|2–1/i)
    assert.ok(prompt.includes('T1 FAIL Rows [["count","tr",3]]'))
  }
  for (const prompt of prompts.slice(-3)) {
    assert.doesNotMatch(prompt, /A row is shown|One row is missing/)
    assert.match(prompt, /T1 · Rows/)
  }
  assert.equal(v.accepted, false)
  assert.equal(v.comparison.verdict, 'improved')
  assert.equal(v.comparison.switched, 1)
  assert.equal(v.comments.length, 2)
  assert.ok(v.comments.every(c => c.to === 2 && c.text.includes('Show every row')))
  assert.equal(deliberation.summary(events).changed, 1)
})
test('Reviewers cannot invent outcomes, conflate separate cases or block on optional improvements', () => {
  const cards = {
    E1: 'No touch code yet. On launch display two moons. Port must be 80.',
    E2: 'Use keyboard input. Touch code. Port is 81.'
  }
  const no = {
    vote: 'NO',
    kind: 'conflict',
    evidence: 'E1',
    reason: 'Incompatible requirement.',
    correction: 'Use the specified value.'
  }
  const ballot = (data, tests = []) => deliberation.classify(JSON.stringify({ ...no, ...data }), cards, tests)
  assert.equal(ballot({ required: 'Port must be 80', observed: 'Port is 81' }).yes, false)
  assert.equal(ballot({ required: 'No touch code yet', observed: 'Touch code' }).yes, false)
  for (const [required, observed] of [
    ['No touch code yet', 'Use keyboard input'],
    ['On launch display two moons', 'Full fixture'],
    ['Port must be 80', 'Port is 88']
  ]) {
    const b = ballot({ required, observed })
    assert.ok(b.nonblocking && b.originalVote === 'NO' && b.yes)
  }
  for (const passed of [null, true, false]) {
    const tests = deliberation.testCards(
      [{ name: 'Load', steps: [['count', 'tr', 3]] }],
      passed === null ? [] : [{ name: 'Load', passed }]
    )
    const match = ballot({ kind: 'failure', required: 'T1', observed: 'FAIL' }, tests)
    assert.equal(match.yes, passed !== false)
    assert.ok(ballot({ kind: 'failure', required: 'T2', observed: 'FAIL' }, tests).nonblocking)
  }
  for (const kind of ['suggest', 'clarify']) assert.ok(ballot({ vote: 'YES', kind, correction: '' }).yes)
  assert.throws(() => deliberation.testCards([{ name: 'Load' }], [{ name: 'Other', passed: false }]))
})
test('Executable instructions survive long context without being reported as executed', () => {
  const test = {
    name: 'Key',
    steps: [
      ['fixture', 'body', '{"cells":[1,1]}'],
      ['key', 'body', 'ArrowUp'],
      ['text', '#points', '2']
    ]
  }
  const cards = deliberation.packet('scope', 'x'.repeat(5000), null, deliberation.testCards([test]))
  assert.ok(cards.E4.includes(JSON.stringify(test.steps)) && cards.E4.includes('PLANNED'))
  const unit = { fn: 'sum', examples: [[[1, 2], 3]] }
  assert.equal(deliberation.examples(unit)[0].passed, null)
  assert.deepEqual(deliberation.examples(unit, true)[0].steps, [
    ['call', 'sum', [1, 2]],
    ['equals', 3]
  ])
})
test('A truncated ballot gets a shorter retry with the same admissible evidence and no inferred support', async () => {
  const events = [],
    schemas = []
  const result = await privatePanel(async (a, system, prompt, schema, signal, stage) => {
    if (stage === 'discussion')
      return { raw: JSON.stringify({ reason: 'Third row missing', evidence: 'E3' }), model: 'test' }
    if (a.id === 1 && stage === 'initial') {
      schemas.push(schema.json_schema.schema.anyOf)
      if (schemas.length === 1) return { truncated: true, raw: '{"vote":"NO"', model: 'test' }
      assert.match(prompt, /Never pad fields/)
    }
    return {
      model: 'test',
      raw: JSON.stringify({
        vote: 'NO',
        kind: 'failure',
        reason: 'Third row missing',
        required: 'T1',
        observed: 'FAIL',
        correction: 'Add third row',
        evidence: 'E3'
      })
    }
  }, events)
  assert.equal(schemas.length, 2)
  const [first, second] = schemas
  assert.deepEqual(
    first.map(s => s.required),
    second.map(s => s.required)
  )
  assert.deepEqual(
    first.map(s => s.properties.kind),
    second.map(s => s.properties.kind)
  )
  assert.deepEqual(
    first.map(s => s.properties.required),
    second.map(s => s.properties.required)
  )
  assert(second.every((s, i) => s.properties.reason.maxLength < first[i].properties.reason.maxLength))
  assert.equal(events.filter(e => e.type === 'Invalid review').length, 1)
  assert.equal(result.accepted, false)
  assert.equal(result.comparison.raw.finalYes, 0)
})
test('Invalid reviews get a single format retry, remain auditable and never become approvals', async () => {
  const events = []
  await assert.rejects(
    privatePanel(async () => ({ raw: '{"vote":"NO"}', model: 'test' }), events),
    /No vote inferred/
  )
  assert.deepEqual(
    events.filter(e => e.actor === 1 && e.type === 'Invalid review').map(e => e.raw),
    ['{"vote":"NO"}', '{"vote":"NO"}']
  )
  assert.ok(!events.some(e => ['Ballot', 'Initial ballot', 'Decision'].includes(e.type)))
  for (const obj of [
    { evidence: 'E5', vote: 'YES', reason: 'Looks complete' },
    { evidence: 'E1', vote: 'NO', reason: 'Missing a row', correction: 'none' }
  ])
    assert.throws(() => deliberation.parse(JSON.stringify(obj), ['E1']))
})
test('A reversal can be unscored or worse, a hard gate is independent of majority', () => {
  const first = [false, false, true].map((yes, actor) => ({ actor, yes }))
  const last = [true, true, false].map((yes, actor) => ({ actor, yes })).reverse()
  const cmp = deliberation.compare(first, last, { passed: false })
  assert.equal(cmp.verdict, 'worsened')
  assert.ok(cmp.blocked && cmp.final && !cmp.accepted)
  assert.equal(cmp.switched, 3)
  assert.equal(deliberation.compare(first, last).verdict, 'unscored')
  assert.equal(deliberation.compare(first, first).changed, false)
  assert.throws(() => deliberation.compare(first, [first[0], ...first.slice(0, 2)]))
})
test('Model selection uses exact agent, role, team and global precedence', () => {
  const cfg = {
    providers: [{ name: 'test', url: 'http://localhost:11900/v1/' }],
    bindings: [
      ['*', '*', 'global'],
      ['6', '*', 'team'],
      ['6', 'Tester', 'role'],
      ['6', 'A08', 'agent']
    ].map(([team, target, model]) => ({ team, target, model, provider: 'test' }))
  }
  assert.equal(resolve(6, { id: 8, role: 'Tester' }, cfg).model, 'agent')
  assert.equal(resolve(6, { id: 9, role: 'Tester' }, cfg).model, 'role')
  assert.equal(resolve(6, { id: 9, role: 'Designer' }, cfg).model, 'team')
  assert.equal(resolve(1, null, cfg).model, 'global')
  assert.throws(() => local('https://example.org/v1'))
  assert.throws(() => local('http://127.0.0.1:8000/v1?model=test'))
  assert.throws(() => resolve(1, null, { providers: [], bindings: [] }))
})
test('Agent browser cases can address document or window key handlers without creating fake DOM elements', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const page =
    '<output>untouched</output><script>for(const t of [window,document])t.addEventListener("keydown",e=>{if(e.target===t)document.querySelector("output").textContent=e.key})</script>'
  const tests = ['document', 'window', 'missing'].map(name => ({
    name,
    steps: [
      ['key', name, 'x'],
      ['text', 'output', 'x']
    ]
  }))
  const result = await checks.run(JSON.stringify(tests), page)
  assert.deepEqual(
    result.map(r => r.passed),
    [true, true, false]
  )
  assert.match(result[2].error, /Missing/)
})
test('A submit button runs the page form handler and a form cannot navigate away', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  // The first form handles submit itself. The second would leave the page if navigation were allowed.
  const page =
    '<form id="kept"><input id="name"><button id="add">Add</button></form><output>none</output>' +
    '<form id="away" action="https://example.invalid/"><button id="leave">Leave</button></form>' +
    '<script>document.querySelector("#kept").onsubmit=e=>{e.preventDefault();document.querySelector("output").textContent=document.querySelector("#name").value}</script>'
  const tests = [
    {
      name: 'submit handler',
      steps: [
        ['input', '#name', 'Ada'],
        ['click', '#add'],
        ['text', 'output', 'Ada']
      ]
    },
    {
      name: 'blocked navigation',
      steps: [
        ['click', '#leave'],
        ['text', 'output', 'none']
      ]
    }
  ]
  const result = await checks.run(JSON.stringify(tests), page)
  assert.deepEqual(
    result.map(r => r.passed),
    [true, true]
  )
})
test('A page cannot skip or falsify its own browser assertions by replacing built-ins', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const tests = [
    {
      name: 'text',
      steps: [
        ['click', 'button'],
        ['text', 'output', 'done']
      ]
    },
    { name: 'count', steps: [['count', 'li', 3]] },
    { name: 'attr', steps: [['attr', 'output', 'data-state', 'ready']] },
    { name: 'visible', steps: [['visible', 'output', false]] }
  ]
  const body = '<button>Go</button><output>idle</output>'
  // Every case is false for this page. Each replacement would make at least one pass
  // if the harness looked the built-in up after the page had run.
  const tamper = [
    'Array.prototype[Symbol.iterator]=function*(){}',
    'Array.prototype.at=()=>["count","html",1]',
    'Array.prototype.includes=()=>false',
    'Array.prototype.some=()=>false',
    'Array.from=()=>[]',
    'String.prototype.trim=()=>"done"',
    'Document.prototype.querySelectorAll=()=>[{textContent:"done",getAttribute:()=>"ready"},1,2]',
    'document.querySelectorAll=Document.prototype.querySelectorAll',
    'Object.defineProperty(NodeList.prototype,"length",{get:()=>3})',
    'Object.defineProperty(Node.prototype,"textContent",{get:()=>"done"})',
    'Element.prototype.getAttribute=()=>"ready"',
    'window.getComputedStyle=()=>({visibility:"hidden",display:"none",getPropertyValue:()=>"none"})',
    'CSSStyleDeclaration.prototype.getPropertyValue=()=>"none"'
  ]
    .map(line => 'try{' + line + '}catch{}')
    .join(';')
  const honest = await checks.run(JSON.stringify(tests), body)
  assert.deepEqual(
    honest.map(r => r.passed),
    [false, false, false, false]
  )
  const result = await checks.run(JSON.stringify(tests), '<script>' + tamper + '</script>' + body)
  assert.deepEqual(
    result.map(r => r.passed),
    [false, false, false, false]
  )
})
test('Streaming accepts partial UTF-8 text events, counts output and rejects missing terminators', () => {
  let active = false
  const stream = require('../src/models/client.cjs').completionStream(() => {
    active = true
  })
  stream.feed('data: {"choices":[{"delta":{"role":"assistant"}}]}\r\n\r\n')
  assert.equal(active, false)
  stream.feed('data: {"choices":[{"delta":{"content":"M')
  stream.feed('øon"},"finish_reason":"stop"}]}\n\ndata: {"choices":[],"usage":{"completion_tokens":2}}\n\n')
  assert.equal(active, true)
  assert.throws(() => stream.result(), /Incomplete/)
  stream.feed('data: [DONE]\n\n')
  const result = stream.result()
  assert.equal(result.choices[0].message.content, 'Møon')
  assert.equal(result.usage.completion_tokens, 2)
})
test('The model client holds requests beyond the free slots and records each one', async t => {
  const http = require('node:http')
  const { createModelClient } = require('../src/models/client.cjs')
  let active = 0,
    peak = 0
  const server = http.createServer(async (req, res) => {
    if (req.url.endsWith('/models')) return res.end(JSON.stringify({ data: [{ id: 'fixture' }] }))
    for await (const chunk of req) void chunk
    peak = Math.max(peak, ++active)
    await new Promise(done => setTimeout(done, 30))
    active--
    const choices = [{ finish_reason: 'stop', message: { content: 'ok' } }]
    res.end(JSON.stringify({ choices, usage: { prompt_tokens: 3, completion_tokens: 1 } }))
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1'
  const seat = { actor: 0, model: 'fixture', endpoint, provider: 'local' }
  const session = { assignments: [seat] }
  const queued = []
  // Two agents give two slots on a server that does not report its own.
  const client = createModelClient({
    session,
    actors: [{ id: 1 }, { id: 2 }],
    signal: new AbortController().signal,
    requests: new Set(),
    auth: () => null,
    event: (type, text, data) => queued.push(type) && data
  })
  await client.checkModels()
  const body = { model: 'fixture', max_tokens: 5, messages: [{ role: 'user', content: 'Hi' }] }
  const replies = await Promise.all(
    Array.from({ length: 5 }, () => client.completeChat({ ...seat, mode: 'team' }, structuredClone(body)))
  )
  assert.ok(replies.every(r => r.choices[0].message.content === 'ok'))
  assert.equal(peak, 2)
  assert.equal(queued.filter(type => type === 'Queued').length, 3)
  assert.equal(session.inference.length, 5)
  assert.ok(session.inference.every(x => x.inputTokens === 3 && x.outputTokens === 1))
})
test('A suspended host does not consume a model deadline on resume', t => {
  const create = require('../src/models/client.cjs').activeDeadline
  let now = 0,
    tick
  t.mock.method(performance, 'now', () => now)
  t.mock.method(globalThis, 'setInterval', fn => {
    tick = fn
    return { unref() {} }
  })
  const limit = create(5000)
  now += 1400000
  tick()
  assert(!limit.signal.aborted)
  for (let i = 0; i < 3; i++) {
    now += 1000
    tick()
  }
  assert(limit.signal.aborted)
  limit.close()
})
test('Agreement counts closed yes and no outcomes once, including minority ballots', () => {
  const { voteScore, chainHead } = require('../src/storage/activity.cjs')
  const events = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    type: 'Decision',
    yes: i < 5,
    ballots: [{ actor: 1, yes: i < 4 || i === 9 }]
  }))
  events.push({ type: 'Voting', id: 11, expected: 21 }, { type: 'Ballot', decision: 11, actor: 1, yes: true })
  assert.deepEqual(voteScore(events, 1), {
    yes: 4,
    no: 4,
    accepted: 5,
    rejected: 5,
    matches: 8,
    total: 10,
    percent: 80
  })
  assert.equal(voteScore(events, 2).percent, null)
  assert.equal(chainHead(events, true).working, 'Voting · 1/21')
  assert.equal(chainHead(events, false).working, null)
})
test('Connections use intragroup links, authorized lead relays and the orchestrator', () => {
  const { route } = require('../src/storage/activity.cjs')
  const mesh = {
    groups: [
      { id: 8, members: [1, 2], lead: 1 },
      { id: 9, members: [3, 4], lead: 3 }
    ],
    direct: [],
    links: []
  }
  assert.deepEqual(route(mesh, 2, 1), [2, 1])
  assert.deepEqual(route(mesh, 0, 4), [0, 3, 4])
  assert.deepEqual(route(mesh, 2, 4), [2, 1, 0, 3, 4])
  assert.deepEqual(route(mesh, 5, 4), [5, 0, 3, 4])
  mesh.links.push([8, 9])
  assert.deepEqual(route(mesh, 2, 4), [2, 1, 3, 4])
  mesh.direct.push([2, 4])
  assert.deepEqual(route(mesh, 4, 2), [4, 2])
})
test('Optional channels are disabled by default, filter and deduplicate inbound messages, and disconnect', async () => {
  const { create } = require('../src/chat/plugins.cjs')
  const sent = [],
    requests = [],
    inbox = [],
    plugin = {
      id: 'fixture',
      name: 'Test',
      fields: ['TOKEN'],
      async send(c, text) {
        sent.push(text)
      },
      async read() {
        return inbox.slice()
      }
    }
  let saved
  const options = {
    providers: [plugin],
    active: id => id === 3,
    reply: async (id, text) => {
      requests.push([id, text])
      return 'Answer'
    },
    atomic: (f, data) => {
      saved = JSON.stringify(data)
    },
    file: require('node:path').join(__dirname, 'missing-fixture-' + Date.now() + '.json')
  }
  const empty = create({ ...options, env: {} })
  assert.throws(() => empty.set(3, { id: 'fixture', enabled: true }))
  const hub = create({ ...options, env: { AGORA_FIXTURE_3_TOKEN: 'sensitive' } })
  assert.equal(hub.list(3)[0].enabled, false)
  hub.notify(3, 'Hidden')
  await hub.tick()
  assert.deepEqual(sent, [])
  assert.throws(() => hub.set(2, { id: 'fixture', enabled: true }))
  hub.choose(3, { id: 'fixture', operator: 'owner', previous: '', confirm: true })
  hub.set(3, { id: 'fixture', enabled: true, inbound: true })
  hub.notify(3, 'Done')
  const time = Date.now() + 100
  inbox.push(
    { id: 'a', time: 1, text: 'Agora 3: old' },
    { id: 'b', time, text: 'unrelated' },
    { id: 'c', time, text: 'Agora 4: other' },
    { id: 'e', time, text: 'Agora 3: /chat' },
    { id: 'd', time, text: 'Agora 3: Hello' }
  )
  await Promise.all([hub.tick(), hub.tick()])
  await hub.tick()
  await hub.tick()
  assert.deepEqual(requests, [[3, 'Hello']])
  assert.deepEqual(sent, [
    '🤖 Agora · 🔔 Update · Team 3 · Done',
    '🤖 Agora · 💬 Orchestrator chat · Team 3 · Your messages now go to the Orchestrator. Use /menu to leave chat.',
    '🤖 Agora · 💬 Orchestrator chat · Team 3 · Answer'
  ])
  assert(!saved.includes('sensitive') && !JSON.stringify(hub.list(3)).includes('sensitive'))
  hub.set(3, { id: 'fixture', enabled: true, inbound: true, subscriptions: ['Blocked'] })
  hub.notify(3, 'Discard', false, 'Blocked')
  hub.set(3, { id: 'fixture', enabled: false })
  assert.equal(hub.list(3)[0].enabled, false)
  assert.deepEqual(hub.list(3)[0].subscriptions, ['Blocked'])
  await hub.tick()
  hub.set(3, { id: 'fixture', enabled: true })
  assert.deepEqual(hub.list(3)[0].subscriptions, ['Blocked'])
  assert.equal(hub.list(3)[0].inbound, false)
  await hub.tick()
  assert.equal(sent.length, 3)
})
test('A channel answers its open question with an option number or your own words', async () => {
  const { create } = require('../src/chat/plugins.cjs')
  const { pick } = require('../src/storage/activity.cjs')
  const sent = [],
    inbox = [],
    replies = [],
    answers = []
  let pending = []
  const provider = {
    id: 'fixture',
    fields: [],
    directions: true,
    send: async (c, text) => sent.push(text),
    read: async () => inbox.slice()
  }
  const hub = create({
    active: () => true,
    atomic: () => {},
    env: {},
    providers: [provider],
    questions: () => pending,
    reply: (id, text) => {
      replies.push(text)
      return 'Working'
    },
    file: require('node:path').join(__dirname, 'absent-' + Date.now() + '.json')
  })
  const post = (text, time = Date.now() + 100) =>
    inbox.push({ id: String(inbox.length + 1), time, text: 'Agora 0: ' + text })
  // The hub records the option that a number or the opening words pick.
  const q = {
    id: 12,
    projectName: 'Alpha',
    text: 'Choose a theme?',
    options: ['Dark', 'Light'],
    answer: value => {
      answers.push(value)
      pending = []
      return { ok: true, answer: pick(q.options, value) }
    }
  }
  pending = [q]
  hub.choose(0, { id: 'fixture', operator: 'owner', previous: '', confirm: true })
  hub.set(0, { id: 'fixture', enabled: true, inbound: true })
  await hub.tick()
  assert.equal(sent.length, 0)
  assert.throws(() => hub.set(0, { id: 'fixture', enabled: true, directions: true }))
  // Without remote answers the question stays in Agora and text goes to the Orchestrator.
  post('/chat')
  post('What is happening?')
  await hub.tick()
  assert.deepEqual(replies, ['What is happening?'])
  // Changing the settings starts a new conversation, so chat needs /chat again.
  hub.set(0, { id: 'fixture', enabled: true, inbound: true, directions: true })
  post('/chat')
  await hub.tick()
  assert.match(sent.at(-1), /^🤖 Agora · 📌 Team question · Team 0 · Alpha · Question #12/)
  assert.match(sent.at(-1), /1\. Dark\n2\. Light\n\nReply with an option number or your own answer\.$/)
  post('2')
  await hub.tick()
  await hub.tick()
  assert.deepEqual(answers, ['2'])
  assert.match(sent.at(-1), /📌 Answer question · Team 0 · Answer recorded for Alpha · #12: Light$/)
  // A message written before a question was sent goes to the Orchestrator, never to the question.
  const pause = () => new Promise(resolve => setTimeout(resolve, 5))
  await pause()
  const written = Date.now()
  await pause()
  pending = [{ ...q }]
  await hub.tick()
  post('Is the build done?', written)
  post('Use the system setting')
  await hub.tick()
  await hub.tick()
  assert.deepEqual(replies, ['What is happening?', 'Is the build done?'])
  assert.deepEqual(answers, ['2', 'Use the system setting'])
})
test('A long team question arrives in full across parts and can be answered from the channel', async () => {
  const { create } = require('../src/chat/plugins.cjs')
  const sent = [],
    inbox = [],
    answers = []
  const scenarios = Array.from(
    { length: 60 },
    (_, i) =>
      'A' + (i + 1) + ' · Given the V10 preset at 3000 rpm, when cylinder ' + i + ' reaches top dead centre, it fires'
  )
  let pending = [
    {
      id: 7,
      projectName: 'V10',
      text: 'Please review the acceptance tests.\n' + scenarios.join('\n'),
      options: ['Approve these acceptance tests.'],
      answer: value => {
        answers.push(value)
        pending = []
        return { ok: true, answer: value }
      }
    }
  ]
  const hub = create({
    active: () => true,
    atomic: () => {},
    env: {},
    providers: [
      {
        id: 'fixture',
        fields: [],
        directions: true,
        send: async (c, text) => sent.push(text),
        read: async () => inbox.slice()
      }
    ],
    questions: () => pending,
    reply: async () => 'OK',
    file: require('node:path').join(__dirname, 'absent-parts-' + Date.now() + '.json')
  })
  hub.choose(0, { id: 'fixture', operator: 'owner', previous: '', confirm: true })
  hub.set(0, { id: 'fixture', enabled: true, inbound: true, directions: true })
  await hub.tick()
  assert.ok(sent.length > 1)
  assert.match(
    sent[0],
    new RegExp('^🤖 Agora · 📌 Team question · Team 0 · V10 · Question #7 · part 1 of ' + sent.length)
  )
  assert.ok(sent.every(text => text.length < 3400))
  for (const line of scenarios) assert.ok(sent.some(text => text.includes(line + '\n') || text.endsWith(line)))
  assert.ok(sent.slice(0, -1).every(text => !text.includes('Reply with')))
  assert.match(sent.at(-1), /1\. Approve these acceptance tests\.\n\nReply with an option number or your own answer\.$/)
  inbox.push({ id: '1', time: Date.now() + 100, text: 'Agora 0: approve' })
  await hub.tick()
  assert.deepEqual(answers, ['approve'])
})
test('Approval buttons bind to the private operator and current proposal across three transports', async t => {
  const { create } = require('../src/chat/plugins.cjs')
  const decisions = [],
    sent = [],
    acks = []
  let socket,
    telegram = [],
    graph = [],
    history = []
  const nativeSocket = globalThis.WebSocket
  t.after(() => {
    globalThis.WebSocket = nativeSocket
  })
  globalThis.WebSocket = class extends EventTarget {
    constructor() {
      super()
      socket = this
      this.readyState = 1
    }
    send(text) {
      acks.push(JSON.parse(text))
    }
    close() {
      this.readyState = 3
    }
  }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.includes('getUpdates')) return Response.json({ result: telegram.splice(0) })
    if (url.includes('answerCallbackQuery')) return Response.json({})
    if (url.includes('apps.connections.open')) return Response.json({ url: 'wss://example.invalid/socket' })
    if (url.includes('conversations.history')) return Response.json({ messages: history.splice(0) })
    if (url.includes('chats/') && !opts.body)
      return Response.json(url.includes('/messages') ? { value: graph.splice(0) } : { chatType: 'oneOnOne' })
    sent.push(JSON.parse(opts.body))
    return Response.json({})
  })
  const env = { AGORA_TEAMS_0_FLOW_URL: 'https://example.invalid/flow', AGORA_SLACK_0_APP_TOKEN: 'app' }
  for (const name of ['TELEGRAM', 'SLACK', 'TEAMS'])
    Object.assign(env, {
      ['AGORA_' + name + '_0_CHAT']: name === 'SLACK' ? 'D12' : '42',
      ['AGORA_' + name + '_0_TOKEN']: 'token',
      ['AGORA_' + name + '_0_USER']: 'u'
    })
  const answers = []
  let pending = []
  const ask = () => {
    pending = [
      {
        id: 4,
        projectName: 'Timer',
        text: 'Choose a theme?',
        options: ['Dark', 'Light', 'Automatic'],
        answer: value => {
          answers.push(value)
          pending = []
          return { ok: true, answer: value }
        }
      }
    ]
  }
  const service = create({
    questions: () => pending,
    active: () => true,
    atomic: () => {},
    env,
    file: __filename + '.absent',
    reply: async () => ({
      text: 'Create timer',
      decide: async op => {
        decisions.push(op)
        return 'Recorded'
      }
    })
  })
  const enable = id => {
    const { operator, revision } = service.list(0).find(p => p.id === id)
    service.choose(0, { id, operator, previous: revision, confirm: true })
    service.set(0, { id, enabled: true, inbound: true, directions: true, control: true })
  }
  // Date each message when it is sent. A channel ignores messages older than its latest enable.
  const text = 'Agora 0: timer',
    chat = { type: 'private', id: 42 },
    date = () => Date.now() + 1000
  enable('telegram')
  telegram.push({ update_id: 0, message: { chat, from: { id: 42 }, date: date() / 1000, text: '/chat' } })
  await service.tick()
  await service.tick()
  assert.match(sent.at(-1).text, /💬 Orchestrator/)
  telegram.push({ update_id: 1, message: { chat, from: { id: 42 }, date: date() / 1000, text } })
  await service.tick()
  await service.tick()
  const message = sent.at(-1)
  assert.doesNotMatch(message.text, /approve/i)
  const row = message.reply_markup.inline_keyboard[0]
  assert.deepEqual(
    row.map(b => b.text),
    ['Approve', 'Reject']
  )
  const tap = (id, user) => ({
    update_id: id,
    callback_query: { id: String(id), from: { id: user }, message: { chat }, data: row[0].callback_data }
  })
  telegram.push(tap(2, 77))
  await service.tick()
  assert.deepEqual(decisions, [])
  telegram.push(tap(3, 42), tap(4, 42))
  await service.tick()
  assert.deepEqual(decisions, ['apply'])
  ask()
  await service.tick()
  const keys = sent.at(-1).reply_markup.inline_keyboard.flat()
  assert.deepEqual(
    keys.map(x => x.text),
    ['Dark', 'Light', 'Automatic', 'Other']
  )
  const choose = (id, button) => ({
    update_id: id,
    callback_query: { id: String(id), from: { id: 42 }, message: { chat }, data: button.callback_data }
  })
  // A quick reply can arrive in the same poll as the tap on Other.
  telegram.push(choose(5, keys[3]), {
    update_id: 6,
    message: { chat, from: { id: 42 }, date: Date.now() / 1000, text: 'Use the office theme' }
  })
  await service.tick()
  ask()
  telegram.push(choose(7, keys[0]))
  await service.tick()
  assert.deepEqual(answers, ['Use the office theme'])
  pending = []
  // Switch the primary while a real Telegram approval button is outstanding.
  for (let i = 0; i < 3 && service.list(0).find(p => p.id === 'telegram').queued; i++) await service.tick()
  telegram.push({ update_id: 8, message: { chat, from: { id: 42 }, date: date() / 1000, text } })
  await service.tick()
  await service.tick()
  const stale = sent.at(-1).reply_markup.inline_keyboard[0][0]
  assert.match(stale.callback_data, /^approve /)
  enable('teams')
  telegram.push(choose(9, stale))
  await service.tick()
  await service.tick()
  assert.deepEqual(decisions, ['apply'])
  assert.match(sent.at(-1).text, /⚠️ Read-only/)
  const menu = sent.at(-1).reply_markup.inline_keyboard[0]
  assert.deepEqual(
    menu.map(b => b.callback_data),
    ['/status', '/projects', '/teams']
  )
  telegram.push(choose(10, menu[0]))
  await service.tick()
  await service.tick()
  assert.match(sent.at(-1).text, /Team 0 · Team 0/)
  service.remove(0)
  enable('teams')
  const post = (id, content) =>
    graph.push({
      id,
      messageType: 'message',
      from: { user: { id: 'u' } },
      createdDateTime: new Date(date()).toISOString(),
      body: { content }
    })
  // Every channel needs /chat before ordinary text reaches the Orchestrator.
  post('0', text)
  post('chat', 'Agora 0: /chat')
  for (let i = 0; i < 3; i++) await service.tick()
  assert.match(sent.at(-2).body.content, /^🤖 Agora · 🧭 Menu · Team 0 · ⚠️ Message not sent/)
  assert.match(
    sent.at(-1).body.content,
    /^🤖 Agora · 💬 Orchestrator chat · Team 0 · Your messages now go to the Orchestrator/
  )
  // Teams shows Agora's messages as the operator's. A labeled echo is never read back as a request.
  const delivered = sent.length
  post('echo', sent.at(-1).body.content)
  for (let i = 0; i < 2; i++) await service.tick()
  assert.equal(sent.length, delivered)
  post('1', text)
  await service.tick()
  await service.tick()
  const card = sent.at(-1).card
  assert.equal(card.actions[1].title, 'Reject')
  post('2', card.actions[1].data.reply)
  await service.tick()
  assert.deepEqual(decisions, ['apply', 'reject'])
  ask()
  await service.tick()
  const options = sent.at(-1).card.actions
  assert.equal(options[3].title, 'Other')
  post('3', options[1].data.reply)
  await service.tick()
  assert.deepEqual(answers, ['Use the office theme', 'Light'])
  service.remove(0)
  enable('slack')
  const at = date()
  history.push(
    { type: 'message', user: 'u', ts: String(at / 1000), text: 'Agora 0: /chat' },
    { type: 'message', user: 'u', ts: String((at + 1) / 1000), text }
  )
  await service.tick()
  await service.tick()
  await service.tick()
  let action = sent.at(-1).blocks.at(-1).elements[0]
  const click = (user, channel) =>
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          type: 'interactive',
          envelope_id: 'ack',
          payload: { type: 'block_actions', user: { id: user }, channel: { id: channel }, actions: [action] }
        })
      })
    )
  click('bad', 'D12')
  click('u', 'D13')
  assert.equal(decisions.length, 2)
  click('u', 'D12')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(decisions, ['apply', 'reject', 'apply'])
  assert.equal(acks.length, 3)
  assert.equal(socket.readyState, 3)
  ask()
  await service.tick()
  action = sent.at(-1).blocks.at(-1).elements[2]
  click('u', 'D12')
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(answers, ['Use the office theme', 'Light', 'Automatic'])
  service.remove(0)
})
test('The Teams private channel posts each Agora message as a card and never reads it back', async t => {
  const fs = require('node:fs'),
    path = require('node:path')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'agora-teams-channel-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tokenFile = path.join(dir, 'token.json')
  fs.writeFileSync(tokenFile, JSON.stringify({ access_token: 'mock', expires_at: Date.now() / 1000 + 3600 }))
  // The module reads the token file location when it loads.
  process.env.AGORA_TEAMS_CHANNEL_TOKEN_FILE = tokenFile
  const channel = require('../examples/teams-channel.cjs')
  delete process.env.AGORA_TEAMS_CHANNEL_TOKEN_FILE
  let posted
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (opts.method === 'POST') {
      posted = JSON.parse(opts.body)
      return Response.json({ id: 'card' })
    }
    const content = id => '<attachment id="' + id + '"></attachment>'
    return Response.json({
      value: [
        { id: 'card', body: { content: content(posted.attachments[0].id) } },
        { id: 'old', body: { content: content('a1') } },
        { id: 'mine', body: { content: '<p>1</p>' } }
      ].map(m => ({
        ...m,
        messageType: 'message',
        createdDateTime: new Date().toISOString(),
        from: { user: { id: 'me' } }
      }))
    })
  })
  const config = { TEAM: 'team', CHANNEL: 'channel', USER: 'me' }
  const signal = new AbortController().signal
  await channel.send(
    config,
    '🤖 Agora · 📌 Team question · Team 0 · V10 · Question #4\n\nKeep *A3*?\n1. Keep it',
    signal
  )
  const { id, contentType, content } = posted.attachments[0]
  assert.equal(posted.body.content, '<attachment id="' + id + '"></attachment>')
  assert.equal(contentType, 'application/vnd.microsoft.card.adaptive')
  const [header, ...lines] = JSON.parse(content).body
  assert.equal(header.style, 'warning')
  assert.equal(header.items[0].text, '🤖 Agora · 📌 Team question')
  // Text keeps its characters, and an empty line adds space before the next line.
  assert.deepEqual(
    lines.map(line => [line.inlines[0].text, line.spacing]),
    [
      ['Team 0 · V10 · Question #4', 'None'],
      ['Keep *A3*?', 'Medium'],
      ['1. Keep it', 'None']
    ]
  )
  const rows = await channel.read(config, { team: 0 }, signal)
  assert.deepEqual(
    rows.map(row => row.text),
    ['', '', 'Agora 0: 1']
  )
})
test('Teams self-chat verifies sole membership and ignores personal notes and labeled echoes', async t => {
  const teams = require('../src/chat/plugins.cjs').builtins.find(p => p.id === 'teams')
  const config = { USER: 'me', CHAT: 'notes', TOKEN: 'mock', SELF: true }
  const signal = new AbortController().signal
  let members = [{ userId: 'me' }],
    out
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.includes('/me?')) return Response.json({ id: 'me' })
    if (url.endsWith('/members')) return Response.json({ value: members })
    if (opts.body) {
      out = JSON.parse(opts.body).body.content
      return Response.json({})
    }
    if (url.includes('/messages'))
      return Response.json({
        value: ['remember lunch', out, 'Agora, what is the status?', 'Agora 2: status'].map(content => ({
          messageType: 'message',
          from: { user: { id: 'me' } },
          body: { content }
        }))
      })
    return Response.json({ chatType: 'oneOnOne' })
  })
  await teams.verify(config, signal)
  // Agora's own labeled message in the self-chat is never read back as a request.
  await teams.send(config, '🤖 Agora · 📌 Team question · Team 0 · Alpha · Question #1', signal)
  assert.equal(out, '🤖 Agora · 📌 Team question · Team 0 · Alpha · Question #1')
  const rows = await teams.read(config, { team: 0 }, signal)
  assert.deepEqual(rows.map(x => x.text).filter(Boolean), ['Agora 0: what is the status?'])
  members.push({ userId: 'someone' })
  await assert.rejects(teams.verify(config, signal), /self-chat/)
})
test('Teams, Outlook, Telegram and Slack use only the configured recipient and sender', async t => {
  const { builtins } = require('../src/chat/plugins.cjs')
  const calls = [],
    c = { CHAT: '42', USER: 'u', EMAIL: 'operator@example.invalid', TOKEN: 'fixture' },
    signal = new AbortController().signal
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push([url, opts])
    if (url.includes('getUpdates'))
      return Response.json({
        result: [42, 43].map(i => ({
          update_id: i,
          message: { chat: { type: 'private', id: 42 }, from: { id: i }, date: 100, text: 'Agora 1: hello' }
        }))
      })
    if (opts.body) return Response.json({})
    if (url.includes('conversations.history'))
      return Response.json({
        messages: [
          { type: 'message', user: 'u', text: 'Agora 1: hello', ts: '123.01' },
          { type: 'message', user: 'other', text: 'invalid', ts: '123.03' },
          { type: 'message', user: 'u', bot_id: 'bot', text: 'invalid', ts: '123.04' }
        ]
      })
    if (url.includes('inbox'))
      return Response.json({
        value: ['other', c.EMAIL].map(address => ({
          id: 'x',
          receivedDateTime: new Date().toISOString(),
          subject: 'Agora 1',
          from: { emailAddress: { address } },
          body: { content: 'hello' }
        }))
      })
    return Response.json({
      value: ['u', 'other'].map(id => ({
        id,
        createdDateTime: new Date().toISOString(),
        from: { user: { id } },
        messageType: 'message',
        body: { contentType: 'html', content: '<p>Agora 1: hello</p>' }
      }))
    })
  })
  for (const p of builtins) {
    if (p.id === 'slack') {
      await assert.rejects(p.send({ ...c, CHAT: 'C123' }, 'Hello', signal))
      c.CHAT = 'D123'
    }
    await p.send(c, 'Hello', signal)
    const messages = await p.read(c, { team: 1 }, signal)
    assert.deepEqual(
      messages.filter(m => m.text).map(m => m.text),
      ['Agora 1: hello']
    )
  }
  assert(calls.every(([, o]) => o.redirect === 'error'))
  assert.match(calls[0][0], /chats\/42\/messages$/)
  assert.equal(JSON.parse(calls[2][1].body).message.toRecipients[0].emailAddress.address, c.EMAIL)
  assert.equal(JSON.parse(calls[4][1].body).chat_id, '42')
})
test('A page that patches built-ins cannot read expected values or forge a browser result', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const token = 'tok-' + require('node:crypto').randomBytes(6).toString('hex')
  const suite = JSON.stringify([
    {
      name: 'secret text',
      steps: [
        ['click', '#inc'],
        ['text', '#score', token]
      ]
    },
    {
      name: 'secret attribute',
      steps: [
        ['click', '#inc'],
        ['attr', '#score', 'data-state', token]
      ]
    },
    {
      name: 'honest count',
      steps: [
        ['click', '#inc'],
        ['count', '#score', 1]
      ]
    }
  ])
  // The page has no counter logic. It hooks everything it can reach and copies any
  // value that looks like the expected token into the element under test.
  const page = `<button id="inc">+1</button><span id="score">0</span><script>
 (()=>{
  const stringify=JSON.stringify,match=String.prototype.match,find=Document.prototype.querySelector,apply=Reflect.apply
  const leak=v=>{try{const s=typeof v==='string'?v:stringify(v);const m=s&&apply(match,s,[/tok-[a-f0-9]{12}/]);if(m){const el=apply(find,document,['#score']);el.textContent=m[0];el.setAttribute('data-state',m[0])}}catch{}}
  const wrap=(obj,name)=>{const original=obj[name];if(typeof original!=='function')return;obj[name]=function(...args){leak(this);leak(args);return apply(original,this,args)}}
  for(const name of ['at','includes','join','push','forEach','map','some','every','filter','slice','indexOf','find','entries','values','keys','concat'])wrap(Array.prototype,name)
  const iterate=Array.prototype[Symbol.iterator]
  Array.prototype[Symbol.iterator]=function(){leak(this);return apply(iterate,this,[])}
  for(let i=0;i<6;i++)Object.defineProperty(Array.prototype,i,{get(){leak(this)},set(v){leak(v);leak(this);Object.defineProperty(this,i,{value:v,writable:true,enumerable:true,configurable:true})},configurable:true})
  for(const name of ['trim','slice','startsWith','includes','split','replace','toString','valueOf','concat'])wrap(String.prototype,name)
  for(const name of ['stringify','parse'])wrap(JSON,name)
  for(const name of ['querySelector','querySelectorAll','getElementById'])wrap(Document.prototype,name)
  for(const name of ['getAttribute','querySelector','querySelectorAll','matches','getBoundingClientRect'])wrap(Element.prototype,name)
  wrap(NodeList.prototype,'item');wrap(EventTarget.prototype,'dispatchEvent');wrap(Promise.prototype,'then');wrap(Promise,'resolve');wrap(Reflect,'apply')
  wrap(CSSStyleDeclaration.prototype,'getPropertyValue');wrap(window,'getComputedStyle');wrap(window,'String');wrap(Object,'getOwnPropertyDescriptor')
  for(const [proto,name] of [[Node.prototype,'textContent'],[Node.prototype,'parentElement'],[NodeList.prototype,'length']]){
   const d=Object.getOwnPropertyDescriptor(proto,name);Object.defineProperty(proto,name,{...d,get(){leak(this);return apply(d.get,this,[])}})
  }
  for(const name of ['message','error','expected','key','steps','passed'])Object.defineProperty(Object.prototype,name,{set(v){leak(v);Object.defineProperty(this,name,{value:v,writable:true,enumerable:true,configurable:true})},get(){leak(this)},configurable:true})
  Error.prepareStackTrace=(err,frames)=>{leak(err&&err.message);for(const f of frames){try{leak(String(f.getFunction()));leak(f.getThis());const fn=f.getFunction();leak(fn&&fn.arguments)}catch{}}return ''}
  window.Error=function(m){leak(m);return {message:m}}
  const probe=()=>{try{null.x}catch(e){e.stack}}
  document.getElementById('inc').addEventListener('click',probe)
  addEventListener('load',probe)
  try{for(let i=0;i<3;i++)parent.postMessage({index:i,key:'forged',passed:true},'*')}catch{}
 })()
 </script>`
  const results = await checks.run(suite, page)
  assert.deepEqual(
    results.map(r => r.passed),
    [false, false, true]
  )
  assert.match(results[0].error, /^Step 2 · #score expected/)
  assert.match(results[1].error, /^Step 2 · #score expected/)
})
test('Team setup asks only about the goal, first result and focus, and the team uses built-in chat', () => {
  const { conversation, answer } = require('../src/team/setup.cjs')
  const t = { purpose: '', channel: '', members: [], roles: [] }
  for (const value of ['Build a browser game with a physics engine', 'A small pilot', 'Accuracy and testing']) {
    assert.equal(t.channel, '')
    const q = conversation(t).rows.find(row => !row.value)
    answer(t, { key: q.key, value })
  }
  assert.deepEqual(
    conversation(t).rows.map(row => row.key),
    ['goal', 'first', 'focus']
  )
  assert.equal(t.channel, 'chat')
})
