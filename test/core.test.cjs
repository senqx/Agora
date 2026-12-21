'use strict'
const assert = require('node:assert/strict'),
  test = require('node:test'),
  fs = require('node:fs'),
  http = require('node:http')
const { resolve, local } = require('../src/models/registry.cjs')
const workflow = require('../src/workflow/develop.cjs')
const { installation } = require('./helpers.cjs')
const deliberation = require('../src/voting/voting.cjs')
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
test('Three missed read-backs keep the same assignment runnable with a review warning', async () => {
  const plan = require('../src/workflow/plan.cjs'),
    events = [],
    actor = { id: 2 },
    item = {
      id: 5,
      title: 'Sum',
      description: 'Sum two numbers.',
      contract: {
        fn: 'sum',
        examples: [
          [[1, 2], 3],
          [[2, 2], 4]
        ]
      }
    }
  const args = {
    actor,
    item,
    type: 'Contribution',
    event: (type, text, data) => events.push({ type, text, ...data }),
    signal: new AbortController().signal,
    call: async () => ({ raw: JSON.stringify({ plan: 'Calculate the total.', answer: 'wrong' }) })
  }
  const state = await plan.handshake(args)
  assert.equal(state.status, 'unconfirmed')
  assert.equal(state.attempts, 3)
  assert.match(plan.reviewWarning(item), /Expected 3/)
  await plan.handshake({ ...args, actor: { id: 9 } })
  assert.equal(events.length, 6)
  assert.ok(events.every(e => e.actor === 2))
  const item2 = { title: 'Layout', description: 'Deliver static layout.' }
  let calls = 0
  const result = await plan.handshake({
    ...args,
    item: item2,
    type: 'Layout',
    call: async (a, s, prompt) => {
      if (calls++) assert.match(prompt, /Orchestrator correction/)
      return {
        raw: JSON.stringify({
          plan: 'I will build the layout.',
          answer: calls === 1 ? 'design advice' : 'static layout'
        })
      }
    }
  })
  assert.equal(result.status, 'confirmed')
  assert.equal(result.attempts, 2)
  assert.equal(plan.reviewWarning(item2), '')
  const qa = await plan.handshake({
    ...args,
    item: { title: 'Smoke', description: 'Test a move' },
    type: 'Acceptance scenarios',
    fixtureBefore: ['key'],
    call: async (a, s, prompt) => {
      assert.match(prompt, /fixture before key/)
      return { raw: JSON.stringify({ plan: 'Set up a board first.', answer: 'fixture' }) }
    }
  })
  assert.equal(qa.attempts, 1)
  assert.equal(qa.status, 'confirmed')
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
test('Blocking objections use visible proposal material and added lines only', () => {
  const proposal = workflow.changeSet('Configure the service', 'Port is 82.', [
    { path: 'config', base: 'config', before: 'Port is 83.', after: 'Port is 81.' }
  ])
  const material = 'Port is 84.\n' + 'a'.repeat(2000) + '\nPort is 85.\n' + 'b'.repeat(2000)
  const evidence = [proposal.summary, proposal.context, material, proposal.files[0].diff].join('\n')
  const submission = deliberation.submittedClauses(proposal, material, evidence)
  const cards = deliberation.packet('Port must be 80.', evidence, null, [])
  const objection = port =>
    deliberation.classify(
      JSON.stringify({
        vote: 'NO',
        kind: 'conflict',
        reason: 'Wrong port',
        correction: 'Use port 80',
        evidence: 'E2',
        required: 'Port must be 80',
        observed: 'Port is ' + port
      }),
      cards,
      [],
      false,
      submission
    )
  for (const port of [81, 84]) assert.equal(objection(port).yes, false)
  for (const port of [82, 83, 85]) assert.ok(objection(port).nonblocking)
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
async function contract(mode, project, operator) {
  const requests = new Set()
  let queuedSnapshot,
    streamingSeen = false
  let layoutAttempts = 0
  let overflow = 0
  let patchPeak = 0,
    patching = 0
  let drafts = 0,
    active = 0,
    peak = 0,
    version = 0,
    retries = 0,
    scopeCalls = 0,
    challenged = false
  const messages = []
  const separate = mode === 'stageCriteria' || mode === 'stageRevised'
  const revise = mode === 'stageRevised'
  const checked = revise || separate || mode === 'stageContract'
  let draftCount = 0
  const protectedRun = mode === 'stageProtected'
  const direct = mode === 'stageDirect' || protectedRun
  const staged = mode.startsWith('stage')
  const assisted = staged || mode === 'helpers' || mode === 'alternatives'
  const service = http.createServer(async (req, res) => {
    const send = obj => res.end(JSON.stringify(obj))
    if (mode === 'structured' || mode === 'timeout') {
      res.setHeader('Server', 'llama.cpp')
      if (req.url === '/props') return send({ total_slots: 4 })
    }
    if (req.url === '/v1/models') return send({ data: [{ id: 'fixture' }] })
    let text = ''
    for await (const part of req) text += part
    const { messages: input, response_format, stream } = JSON.parse(text)
    if (mode === 'structured') assert.equal(stream, true)
    const cmd = input.at(-1).content.replace(/^Project requirements from the operator:[\s\S]*?\n\n/, '')
    messages.push(cmd)
    let content = 'Isolated protocol fixture'
    if (input[0].content.startsWith('Derive acceptance criteria'))
      content = JSON.stringify({ first: 3, second: 1, reason: 'Add one' })
    if (mode !== 'duplicate' && cmd.startsWith('As Planner')) content += ' ' + messages.length
    if (cmd.startsWith('Evaluate') || cmd.startsWith('Begin')) {
      assert.match(cmd, /Start with YES or NO|Return one JSON object/)
      if (mode === 'timeout') {
        res.writeHead(200)
        res.write('{"choices":[')
        return
      }
      if (cmd.includes('warrant a repair ticket')) assert.match(cmd, /YES means open a repair ticket.*NO means decline/)
      if (cmd.includes('Are there actionable findings'))
        assert.match(cmd, /YES means request a revision.*NO means decline/)
      content =
        mode === 'invalid'
          ? 'abstaining'
          : mode === 'repair' && cmd.includes('Does version 1')
            ? 'NO. A09 recommends replacing selection sort with quicksort. | excerpt: protocol'
            : 'YES. Test vote.'
      if (mode === 'structured') {
        queuedSnapshot ??= structuredClone([...requests])
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' })
        res.write('data: {"choices":[{"delta":{"reasoning_content":"test"}}]}\n\n')
      }
      active++
      peak = Math.max(peak, active)
      await new Promise(done => setTimeout(done, 25))
      active--
      if (
        cmd.includes('Does this task specify') &&
        (mode === 'blocked' ||
          mode === 'duplicate' ||
          (mode === 'scope' && scopeCalls++ < 21) ||
          (mode === 'transfer' && scopeCalls++ < 63))
      )
        content = 'NO. A09 recommends replacing selection sort with quicksort. | excerpt: protocol'
      if (mode === 'unsupported')
        content = JSON.stringify({ vote: 'NO', reason: 'Missing a test.', excerpt: 'invented requirement' })
      if (mode === 'uncertain' && cmd.includes('Role: A1 ')) content = "NO. I'm not sure."
      if (mode === 'comments' && cmd.includes('Does this task specify')) {
        if (cmd.includes('Role: A1 '))
          content = cmd.startsWith('Begin') ? 'NO. Add a test for the empty list. | excerpt: protocol' : 'NO'
        if (cmd.includes('Role: A2 ')) content = 'NO. Specify the required order. | excerpt: protocol'
      }
      if (mode === 'structured') {
        assert.deepEqual(response_format.json_schema.schema.required, ['vote', 'reason', 'excerpt'])
        content = JSON.stringify({ vote: 'YES', reason: 'The requested checks match.' })
        if (cmd.includes('Role: A1 '))
          content = JSON.stringify({ vote: 'NO', reason: 'Add a boundary test.', excerpt: 'protocol' })
        if (cmd.includes('Role: A2 ') && !cmd.startsWith('Begin')) content = '{"vote":"YES","reason":""}'
      }
      if (cmd.startsWith('Begin')) retries++
      if (mode === 'structured') {
        streamingSeen ||= [...requests].some(row => row.state === 'Generating')
        return res.end(
          'data: ' +
            JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] }) +
            '\n\ndata: [DONE]\n\n'
        )
      }
    }
    if (cmd.startsWith('Suggest project skills'))
      content = JSON.stringify({ skills: [{ name: 'Validation', guide: 'Inspect the result', agents: [1] }] })
    if (cmd.startsWith('Read the user brief')) content = JSON.stringify({ accept: true, suggestion: '' })
    if (cmd.startsWith('Create the initial action plan'))
      content = JSON.stringify({
        plan: 'Build widget',
        tasks: [{ owner: 1, title: 'Build', work: 'Create widget', after: [] }]
      })
    if (cmd.startsWith('As Planner'))
      content = JSON.stringify({
        plan: content,
        tasks: [
          { title: 'Widget', owner: 1, work: 'Build widget', after: [] },
          ...(mode === 'graph' ? [{ title: 'Label', owner: 4, work: 'Label widget', after: [1] }] : [])
        ]
      })
    if (cmd.startsWith('Complete the assigned'))
      content =
        mode === 'waiting' && !input[0].content.includes('Operator response: Blue')
          ? 'WAIT_FOR_INPUT Which color?'
          : 'component-output-' + messages.length
    if (cmd.startsWith('Write executable'))
      content = '{"cases":[{"name":"Load","actions":[],"assertion":{"kind":"count","selector":"body","expected":"1"}}]}'
    if (cmd.startsWith('Return only')) content = '<html><body>Protocol ' + ++version + '</body></html>'
    if (mode === 'parallelFix') {
      if (cmd.startsWith('Return only')) content = '<html><body>\nold heading\nold footer\n</body></html>'
      if (cmd.startsWith('Divide only independent'))
        content = JSON.stringify({
          tasks: [
            { owner: 4, start: 3, end: 3, title: 'Footer', work: 'Replace footer' },
            { owner: 1, start: 2, end: 2, title: 'Heading', work: 'Replace heading' }
          ]
        })
      if (cmd.startsWith('Return JSON {"replacement"')) {
        patchPeak = Math.max(patchPeak, ++patching)
        await new Promise(done => setTimeout(done, 60))
        patching--
        content = JSON.stringify({ replacement: cmd.includes('Replace footer') ? 'new footer' : 'new heading' })
      }
    }
    if (assisted) {
      if (cmd.includes('As Planner'))
        content = JSON.stringify({
          plan: 'Build widget',
          tasks: [
            {
              owner: 1,
              title: 'Extract',
              work: 'Extract first word',
              after: [],
              fn: 'firstWord',
              args: ['text'],
              returns: 'string',
              exampleArgs: '["hi there"]',
              expected: '"hi"'
            },
            {
              owner: 4,
              title: 'Measure',
              work: 'Count words',
              after: [],
              fn: 'countWords',
              args: ['text'],
              returns: 'number',
              exampleArgs: '["hi there"]',
              expected: '2'
            }
          ]
        })
      if (cmd.startsWith('Write the body inside function')) {
        if (cmd.includes('firstWord') && overflow++ < 2)
          return send({ choices: [{ message: { content: 'PARTIAL' }, finish_reason: 'length' }] })
        content = JSON.stringify({
          body: cmd.includes('firstWord') ? 'return text.split(" ")[0]' : 'return text.split(" ").length'
        })
      }
      if (cmd.includes('Write executable'))
        content =
          '{"cases":[{"name":"Load","actions":[],"assertion":{"kind":"count","selector":"body","expected":"1"}}]}'
      if (cmd.includes('Return only a complete standalone')) content = '<html><body>Widget</body></html>'
      if (staged) {
        if (input[0].content.includes('Design one exploratory check'))
          content = JSON.stringify({
            cases: [
              {
                name: 'Click',
                actions: [{ kind: 'click', selector: '#add', value: '' }],
                assertion: { kind: 'text', selector: '#out', expected: '1' }
              }
            ]
          })
        if (cmd.includes('As Planner'))
          content = JSON.stringify({
            plan: 'Increment a number',
            tasks: [
              {
                owner: 4,
                title: 'Increment',
                work: checked ? 'Add one and update global state.' : 'Add one',
                ...(separate
                  ? { exampleArgs: '[2]', boundaryArgs: '[0]' }
                  : checked
                    ? { exampleArgs: '[2]', expected: '3' }
                    : {}),
                after: [],
                fn: 'increment',
                args: ['n'],
                result: 'nextNumber',
                returns: 'number'
              }
            ]
          })
        if (cmd.startsWith('Write the body inside function increment')) content = JSON.stringify({ body: 'return n+1' })
        if (
          cmd.startsWith('Implement exactly one pure function increment') ||
          (checked && cmd.startsWith('Resolve this finding'))
        )
          content =
            checked && !draftCount++ ? 'function increment(n) {return n-1}' : 'function increment(n) {return n+1}'
        if (input[0].content.includes('Create ONLY the static HTML'))
          content =
            mode === 'stageInterfaces' && !layoutAttempts++
              ? '<html><body><button>Go</button></body></html>'
              : '<html><body><button>Go</button><output>Widget 1</output></body></html>'
        if (input[0].content.includes('Write ONLY classic JavaScript')) content = 'const answer=increment(1)'
        if (input[0].content.includes('Add a single new behavior'))
          content = 'document.querySelector("button").onclick=()=>{}'
        if (cmd.includes('Choose a real pilot checkpoint'))
          content = JSON.stringify({ checkpoint: 'Load', handoff: 'Integrate the button before testing.' })
        if (cmd.includes('Split the brief into two'))
          content = JSON.stringify({
            pilot: 'One click to increment.',
            initial: '0',
            action: 'Click increment',
            expected: revise ? 'stale-result' : '1',
            update: 'Add reset.'
          })
        if (cmd.includes('Return only a complete standalone')) {
          content =
            '<html>\n' +
            (mode === 'stageDuplicate' || mode === 'stageStartup' ? 'bad startup' : 'Widget 1') +
            '\n<script>increment(0)</script></html>'
          version++
        }
        if (input[0].content.includes('three genuinely different')) {
          const proposals =
            mode === 'stageStartup' ? ['bad fix', 'good fix', 'bad fix'] : ['bad fix', 'bad attempt', 'bad patch']
          content = JSON.stringify({
            alternatives: proposals.map(word => ({ defect: 'Fault on startup', start: 2, end: 2, replacement: word }))
          })
        }
        if (cmd.includes('Write executable') && !input[0].content.includes('Design one exploratory check')) {
          const scenario = (id, n) => ({
            name: id,
            actions: [{ kind: 'click', selector: '#' + id }],
            assertion: { kind: 'text', selector: '#out', expected: String(n) }
          })
          const cases = cmd.includes('Reproduce the reported defect')
            ? [scenario('defect', 1), scenario('preserve', 2)]
            : cmd.includes('Explore an untested')
              ? [scenario('edge', 3)]
              : cmd.includes('Focus on newly')
                ? [scenario('reset', 0), scenario('double', 2)]
                : [scenario('add', 1), scenario('plus', 1)]
          if (mode === 'stageRouting') for (const c of cases) c.fixture = { value: 0 }
          if (['stageReport', 'stageUnknown'].includes(mode) && !layoutAttempts++)
            content =
              mode === 'stageUnknown'
                ? 'BLOCKED A99 | Need clarification about the input'
                : '{"workspaceAction":"BLOCKED A1 | Need the input type to write these tests"}'
          else content = JSON.stringify({ cases })
        }
        if (cmd.startsWith('Divide only independent')) content = '{"tasks":[]}'
      }
      if (mode === 'alternatives') {
        if (cmd.includes('Return only a complete standalone')) throw Error('Full document regeneration forbidden')
        if (cmd.includes('Propose one narrowly scoped'))
          content = '{"output":"Repair the label and verify widget rendering."}'
        if (input[0].content.includes('three genuinely different'))
          content = JSON.stringify({
            alternatives: ['bad', 'good', 'bad'].map(word => ({
              defect: 'Wrong text',
              start: 2,
              end: 2,
              replacement: word
            }))
          })
      }
      if (input[0].content.includes('independent reviewer'))
        content = '{"vote":"YES","reason":"Matches spec.","excerpt":""}'
    }
    if (cmd.startsWith('Review one proposed scope'))
      content = JSON.stringify({
        concern: true,
        quote: 'Add one',
        reason: 'Clarify whether the original value changes.'
      })
    if (
      cmd.includes('Resolve the cited scope concerns') ||
      cmd.includes('Write the complete replacement specification')
    )
      content = JSON.stringify({ output: 'Return a new number. For 2 return 3 without mutating inputs.' })
    if (input[0].content.startsWith('Confirm the assignment'))
      content = JSON.stringify({ plan: 'Follow the assigned contract.', answer: 'assigned component' })
    if (input[0].content.startsWith('All supplied documents'))
      content = JSON.stringify(
        input[0].content.includes('Assess the assigned')
          ? { evidence: 'E2', reason: 'Reviewed the exact scope.' }
          : {
              vote: 'YES',
              kind: 'approve',
              reason: 'The component meets its contract.',
              correction: '',
              evidence: 'E2'
            }
      )
    if (revise && input[0].content.includes('action ('))
      content = JSON.stringify({ action: 'revise', reason: 'Correct the expected result.' })
    else if (revise && cmd.includes('Recheck the pilot example'))
      content = JSON.stringify({ initial: '0', action: 'Click increment', expected: 'corrected-result' })
    else if (
      revise &&
      !cmd.includes('Adopt the orchestrator') &&
      input[0].content.startsWith('All supplied documents') &&
      cmd.includes('stale-result') &&
      !input[0].content.includes('Assess the assigned')
    )
      content = JSON.stringify({
        vote: 'NO',
        kind: 'concern',
        reason: 'The submitted example is wrong.',
        evidence: 'E2',
        correction: 'Correct the result.'
      })
    if (
      protectedRun &&
      input[0].content.startsWith('All supplied documents') &&
      cmd.includes('Does this pilot implement') &&
      cmd.includes('Widget 1')
    )
      content = JSON.stringify({
        vote: 'NO',
        kind: 'concern',
        reason: 'Increment fails.',
        evidence: 'E2',
        correction: 'Fix increment.'
      })
    if (mode === 'stageChallenge' && input[0].content.includes('submit NO kind challenge') && !challenged) {
      challenged = true
      content = JSON.stringify({
        vote: 'NO',
        kind: 'challenge',
        evidence: 'E2',
        reason: 'Second click fails.',
        correction: 'Accumulate each click.',
        challenge: extraCase
      })
    }
    if (input[0].content.startsWith('Predict the required browser result'))
      content = '{"value":"2","certain":true,"reason":"Add one after each click."}'
    if (mode === 'stageOwner' && cmd.startsWith('Correct only the reported defect.'))
      content = JSON.stringify({ edits: [{ before: 'n+1', after: 'n + 2' }] })
    if (cmd.startsWith('Apply just this change:')) {
      const original = cmd.split('Original source:\n').at(-1)
      const before = original.match(/Protocol \d|Widget \d|bad startup|good fix|previous content|broken/)?.[0]
      const after =
        mode === 'stageDuplicate'
          ? before
          : mode === 'alternatives'
            ? 'broken again'
            : staged
              ? 'Widget ' + ++version
              : 'Protocol ' + ++version
      content = JSON.stringify({ edits: [{ before, after }] })
    }
    const short = cmd.startsWith('As Planner') && ((mode === 'short' && drafts++ === 0) || mode === 'truncated')
    send({
      choices: [
        { message: { content: short ? 'TRUNCATED_SENTINEL' : content }, finish_reason: short ? 'length' : 'stop' }
      ]
    })
  })
  await new Promise(ok => service.listen(0, '127.0.0.1', ok))
  const actors = Array.from({ length: direct ? 7 : 21 }, (_, i) => ({
    role: i === 0 ? 'Engineer' : i === 1 ? 'Tester' : 'Designer',
    id: i + 1,
    brief: 'Test only'
  }))
  if (assisted || mode === 'parallelFix') actors[3].role = 'Engineer'
  if (mode !== 'consult') actors[mode === 'clean' ? 10 : 2].role = 'Planner'
  const session = {
    id: 1,
    assignments: [null, ...actors].map(a => ({
      actor: a?.id || 0,
      model: mode === 'missing' ? 'unknown' : 'fixture',
      provider: 'local',
      endpoint: 'http://127.0.0.1:' + service.address().port + '/v1'
    }))
  }
  if (staged) session.staged = true
  if (direct)
    Object.assign(session, {
      authorPolicy: 'single-v1',
      pilotPolicy: 'direct-v1',
      componentPolicy: 'contract-v1',
      blockerPolicy: 'owner-v1'
    })
  if (['stageRouting', 'stageReport', 'stageUnknown'].includes(mode)) session.blockerPolicy = 'owner-v1'
  if (separate) session.criteriaPolicy = 'criteria-v2'
  if (revise || separate) session.pilotPolicy = 'reviewable-v1'
  if (checked) session.componentPolicy = 'contract-v1'
  if (checked || direct || mode === 'stageInterfaces' || ['stageConsensus', 'stageChallenge'].includes(mode)) {
    session.planPolicy = 'collective-v1'
    session.votingProtocol = deliberation.protocol
    session.votingPolicy =
      direct || separate || ['stageConsensus', 'stageChallenge'].includes(mode) ? 'consensus' : 'adaptive'
    if (direct || separate || ['stageConsensus', 'stageChallenge'].includes(mode))
      Object.assign(session, {
        evidencePolicy: 'executable-v1',
        orchestrated: !separate,
        disputePolicy: deliberation.consensusPolicy,
        blockerPolicy: 'owner-v1'
      })
  }
  if (mode === 'stageInterfaces' || mode === 'stageRouting' || ['stageConsensus', 'stageChallenge'].includes(mode))
    session.interfaces = require('../src/workflow/plan.cjs').interfaces(
      {
        ...(mode === 'stageRouting' ? { fixture: { value: 'number' }, fixtureBefore: ['click'] } : {}),
        pilot: 'Add one',
        update: 'Reset',
        layout: 'Button and output',
        integration: 'Increment the number',
        qa: 'Verify increment',
        appendScript: true,
        gates: {
          layout: [{ name: 'Output present', steps: [['count', 'output', 1]] }],
          pilot: [{ name: 'Load', steps: [['text', 'output', '0']] }],
          update: [
            {
              name: 'Reset',
              steps: [
                ...(mode === 'stageRouting' ? [['fixture', 'body', '{"value":0}']] : []),
                ['click', 'button'],
                ['text', 'output', '0']
              ]
            }
          ]
        },
        tasks: [
          {
            owner: 4,
            title: 'Increment',
            fn: 'increment',
            args: ['n'],
            result: 'nextNumber',
            returns: 'Number',
            work: 'Add one',
            examples: [
              [[1], 2],
              [[2], 3]
            ]
          }
        ]
      },
      [actors[3]]
    )
  if (assisted) {
    session.distributed = true
    session.implementation = session.assignments[1]
  }
  const events = [],
    files = [],
    r = { tickets: [], events }
  let resume,
    answered = false
  const emit = (type, text, data) => {
    const e = { id: events.length + 1, session: 1, type, text, ...data }
    events.push(e)
    if (type === 'Decision' && resume && !answered) {
      answered = true
      resume('Blue')
    }
    return e
  }
  let error
  const runChecks = async (s, h, signal, inspect, options) => {
    if (checked && JSON.parse(s)[0]?.name === 'increment')
      return [{ name: 'increment', passed: h.includes('return n+1'), error: 'example 2 must yield 3' }]
    if (mode === 'stageChallenge' && JSON.parse(s).length === 2 && JSON.parse(s)[0]?.name.startsWith('Regression ')) {
      const [test] = JSON.parse(s)
      return [
        { name: test.name, passed: false, assertionStep: test.steps.length, error: 'Expected two, got one' },
        { name: test.name, passed: true }
      ]
    }
    if (protectedRun && options?.preflight)
      return JSON.parse(s).map(t => {
        const failed =
          options.negativeControl ||
          (h.includes('Widget 1') && t.name === 'defect') ||
          (h.includes('Widget 2') && t.name === 'preserve')
        return failed
          ? { name: t.name, passed: false, assertionStep: t.steps.length, error: 'Unexpected text' }
          : { name: t.name, passed: true }
      })
    if (mode === 'stageRouting' && options?.preflight && h.includes('Widget 1'))
      return JSON.parse(s).map(t => ({
        name: t.name,
        passed: false,
        error: 'Step 1 · window.loadFixture is not a function'
      }))
    if (mode === 'stageInterfaces' && JSON.parse(s)[0]?.name === 'Output present')
      return [{ name: 'Output present', passed: h.includes('<output>') }]
    if (mode === 'disputedTest') {
      const broken = h.includes('Protocol 1')
      return JSON.parse(s).map(t =>
        options?.negativeControl
          ? {
              name: t.name,
              passed: false,
              assertionStep: t.steps.length,
              error: 'Step ' + t.steps.length + ' · assertion rejected control'
            }
          : {
              name: t.name,
              passed: !!inspect || !broken,
              assertionStep: inspect || !broken ? undefined : t.steps.length,
              error: inspect || !broken ? undefined : 'Step ' + t.steps.length + ' · body expected 1 got 0'
            }
      )
    }
    if (options?.preflight)
      return JSON.parse(s).map(t => ({
        name: t.name,
        passed: !options.negativeControl,
        assertionStep: options.negativeControl ? t.steps.length : undefined,
        error: options.negativeControl ? 'Step ' + t.steps.length + ' · assertion rejected control' : undefined
      }))
    if (mode === 'alternatives')
      return JSON.parse(s).map(t => ({ name: t.name, passed: !!inspect || h.includes('good') }))
    if (mode === 'stageOwner' && inspect && h.includes('n+1'))
      return JSON.parse(s).map(t => ({ name: t.name, passed: false, error: 'Error at document line 5' }))
    if (staged && inspect && h.includes('bad'))
      return JSON.parse(s).map((t, i) => ({ name: t.name, passed: i !== 1, error: 'Fault at document line 1' }))
    if (staged)
      return JSON.parse(s).map(t => ({
        name: t.name,
        passed:
          inspect ||
          !(
            (mode === 'stageBroken' && t.name === 'add') ||
            (mode === 'stageRecovery' && h.includes('Widget 2') && t.name === 'add')
          )
      }))
    if (assisted) return JSON.parse(s).map(t => ({ name: t.name, passed: true }))
    if (mode === 'targeted') return [{ name: 'Load', passed: !h.includes('broken'), error: 'Expected widget' }]
    if (mode === 'regressed')
      return [
        {
          name: 'Load',
          passed: inspect ? !h.includes('Protocol 2') : h.includes('Protocol 3'),
          error: 'Fixture failure'
        }
      ]
    return [
      {
        name: 'Load',
        passed: inspect
          ? mode !== 'brokenPilot'
          : mode === 'parallelFix'
            ? h.includes('new heading\nnew footer')
            : mode !== 'failedTests'
      }
    ]
  }
  try {
    await (project?.develop || workflow)({
      requests,
      workspace: project?.workspace,
      askUser:
        mode === 'waiting'
          ? () =>
              new Promise(resolve => {
                resume = resolve
              })
          : operator,
      runChecks,
      prior:
        mode === 'targeted' || mode === 'alternatives'
          ? {
              src: '<html>\nbroken\n</html>',
              session: 0,
              version: 2,
              digest: require('../src/browser/checks.cjs').hash('<html>broken</html>'),
              feedback: 'Check widget',
              suite: JSON.stringify([{ name: 'Load', steps: [['count', 'body', 1]] }])
            }
          : mode === 'followup'
            ? { src: '<html><body>previous content</body></html>', feedback: 'Previous defect' }
            : null,
      actors,
      r,
      p: { id: project?.id, brief: 'fixture', criteria: 'protocol', name: 'Dry run' },
      session,
      emit,
      write: (name, src) => {
        if (project) project.write(name, src)
        if (name.endsWith('.html')) files.push(name)
        if (name === 'README.md') r.readme = src
      },
      signal: new AbortController().signal,
      auth: () => ''
    })
  } catch (e) {
    error = e
  } finally {
    service.closeAllConnections()
    service.close()
  }
  return {
    files,
    events,
    r,
    error,
    patchPeak,
    retries,
    messages,
    peak,
    session,
    requests,
    queuedSnapshot,
    streamingSeen
  }
}
test('A reservation pins file, base, actor and disjoint ranges', () => {
  const edits = require('../src/workflow/changes.cjs')
  const source = '<html>\nfirst label\nnext label\n</html>'
  const file = 'index.html',
    left = { start: 2, end: 2, owner: 1 },
    right = { start: 3, end: 3, owner: 2 }
  assert.throws(() => edits.reserve(file, source, [left, { ...right, start: 2 }]), /Overlapping/)
  const [grant] = edits.reserve(file, source, [left, right])
  const replace = (before, after) => JSON.stringify({ edits: [{ before, after }] })
  assert.equal(edits.apply(source, grant, 1, replace('first', 'previous')).html, source.replace('first', 'previous'))
  assert.throws(() => edits.apply(source + ' ', grant, 1, replace('first', 'x')), /Stale/)
  assert.throws(() => edits.apply(source, grant, 2, replace('first', 'x')), /owner/)
  assert.throws(() => edits.apply(source, grant, 1, replace('next', 'z')), /outside/)
  assert.throws(() => edits.apply(source, grant, 1, replace('label', 'other')), /exactly once/)
  assert.throws(() => edits.apply(source, grant, 1, replace('first', '<html></html>')), /wrapper/)
  assert.throws(
    () =>
      edits.apply(
        source,
        grant,
        1,
        JSON.stringify({
          edits: [
            { before: 'first', after: 'a' },
            { before: 'first label', after: 'b' }
          ]
        })
      ),
    /Overlapping/
  )
  assert.throws(() => edits.permits(grant, 'other.js', source, 1, 2, 2), /File/)
})
test('Pilot helper contracts reject duplicate scopes, classes and copied module definitions', () => {
  const plan = require('../src/workflow/plan.cjs'),
    changes = require('../src/workflow/changes.cjs')
  const task = {
    title: 'Increase',
    owner: 2,
    work: 'Increment a number',
    after: [],
    args: ['x'],
    fn: 'increment',
    result: 'nextNumber',
    returns: 'number'
  }
  for (const clash of [{ fn: 'increment' }, { work: 'Increment a number' }, { title: 'Increase' }]) {
    assert.throws(
      () =>
        plan.pilotTasks(
          {
            tasks: [
              { ...task },
              { ...task, title: 'Another', work: 'Another task', owner: 3, fn: 'other', result: 'separate', ...clash }
            ]
          },
          [{ id: 2 }, { id: 3 }]
        ),
      /Overlapping/
    )
  }
  assert.throws(
    () =>
      plan.pilotTasks(
        { tasks: [{ ...task }, { ...task, fn: 'again', title: 'Another', work: 'Separate', owner: 3 }] },
        [{ id: 2 }, { id: 3 }]
      ),
    /already assigned/
  )
  assert.throws(() => plan.pilotTasks({ tasks: [{ ...task, result: 'x' }] }, [{ id: 2 }]), /Remove/)
  plan.pilotTasks({ tasks: [task] }, [{ id: 2 }])
  for (const body of ['x[0][1]=2; return x', 'x.sort();return x', 'const move=dir=>dir;return move(x)'])
    assert.throws(() => plan.componentSource(task, JSON.stringify({ body })))
  assert.throws(() => plan.componentSource(task, JSON.stringify({ body: 'class CompleteApp {} return x' })))
  const modules = [{ ...task, source: plan.componentSource(task, JSON.stringify({ body: 'return x+1' })) }]
  const html = changes.embed('<html><script>increment(1)</script></html>', modules)
  changes.validateModules(html, modules)
  const base = '<body>' + html + '</body>',
    [grant] = changes.reserve('index.html', base, [{ owner: 2 }])
  const update = changes.addScript(base, grant, 2, 'increment(3)')
  assert.equal(update.html.replace('<script>\nincrement(3)\n</script>\n', ''), base)
  assert.throws(() => changes.addScript(base, grant, 3, 'increment(3)'), /owner/)
  assert.throws(() => changes.addScript(base, grant, 2, '</script>'))
  assert.throws(() => changes.addScript(update.html, grant, 2, 'increment(4)'), /Stale/)
  assert.throws(() => changes.validateModules(html.replace('x+1', 'x+2'), modules), /Reserved/)
  assert.throws(
    () => changes.validateModules(html.replace('<script>increment(1)', 'increment(1)'), modules),
    /Call the supplied/
  )
  assert.throws(
    () => changes.validateModules(html.replace('increment(1)', 'function increment(x){}'), modules),
    /redeclaring/
  )
})
test('Local Git keeps candidates off main and refuses a stale writer', t => {
  const path = require('node:path'),
    cp = require('node:child_process')
  const { root, load } = installation(t)
  const changes = load('changes')
  const open = () => changes.repository(1, 1)
  const repo = open()
  if (!repo) return t.skip('Git unavailable')
  const stale = open()
  const git = (...args) =>
    cp
      .execFileSync('git', ['--git-dir=' + path.join(root, 'data', 'projects/1/history/changes.git'), ...args], {
        windowsHide: true,
        encoding: 'utf8'
      })
      .trim()
  const a = repo.commit(2, { 'delta.js': 'return 42' }, 'Helper')
  assert.equal(git('show', 'work-1:delta.js'), 'return 42')
  assert.equal(git('for-each-ref', 'refs/heads/main'), '')
  assert.throws(() => stale.commit(1, { 'index.html': 'other' }, 'stale'))
  const b = repo.commit(1, { 'index.html': 'approved' }, 'Pilot', true)
  assert.equal(b.parent, a.oid)
  repo.commit(1, { 'index.html': 'unapproved' }, 'Update')
  assert.equal(git('show', 'main:index.html'), 'approved')
  assert.equal(git('show', 'work-1:index.html'), 'unapproved')
  assert.equal(git('log', '-1', '--pretty=%an'), 'A01')
  assert.throws(() => repo.commit(1, { '../private': 'invalid' }, 'No'))
  const follow = changes.repository(1, 2)
  follow.commit(2, { 'delta.js': 'return 43' }, 'Fix delta', true)
  assert.equal(git('show', 'main:index.html'), 'approved')
  assert.equal(git('show', 'main:delta.js'), 'return 43')
  const tree = load('workspace').open(1)
  const [grant] = changes.reserve('delta.js', '', [{ owner: 2 }])
  const e = {
    type: 'File accepted',
    actor: 2,
    session: 1,
    id: 1,
    module: true,
    filename: 'delta.js',
    grant,
    text: 'return 42',
    commit: a
  }
  tree.publish({ ...e, type: 'Contribution', draftOnly: true })
  assert.equal(tree.list().length, 0)
  tree.publish(e)
  assert.equal(tree.read('delta.js'), 'return 42')
  assert.equal(tree.list()[0].commit, a.oid)
  assert.throws(() => tree.publish({ ...e, id: 2, text: 'stale' }), /Stale/)
})
test('Versioned workflow promotes only accepted source, keeps candidate diffs and module ownership', async t => {
  const path = require('node:path')
  const { root, load } = installation(t)
  const develop = load('develop'),
    workspace = load('workspace').open(1)
  const artifacts = path.join(root, 'data', 'projects/1/artifacts/1')
  fs.mkdirSync(artifacts, { recursive: true })
  const { events, error } = await contract('stageRecovery', {
    id: 1,
    workspace,
    develop,
    write: (name, src) => fs.writeFileSync(path.join(artifacts, name), src)
  })
  assert.ifError(error)
  const all = workspace.list()
  assert.deepEqual(
    all.filter(x => x.kind === 'game').map(x => events.find(e => e.id === x.event).version),
    [1, 3]
  )
  assert.equal(all.find(x => x.name === 'increment.js').owner, 4)
  assert.match(workspace.read('index.html'), /Widget 3/)
  assert(!events.some(e => e.type === 'Voting' && e.question.startsWith('Does version') && !e.proposal.files.length))
})
test('Fixed milestones use an actual pilot check and preserve the dependencies', () => {
  const review = require('../src/workflow/plan.cjs').pilotReview({
    pilot: 'Add',
    gates: { pilot: [{ name: 'Sum' }] },
    tasks: [
      { owner: 1, title: 'Parse', after: [] },
      { owner: 2, title: 'Add', after: [1] }
    ]
  })
  assert.match(review.dependencies, /Add .*after 1/)
  assert.throws(() => review.parse('{"checkpoint":"Made up","handoff":"Check it"}'))
  assert.equal(review.parse('{"checkpoint":"Sum","handoff":"Verify the integrated page."}').checkpoint, 'Sum')
})
test('Stage plans need concrete scopes and a complete example before voting', () => {
  const { stages, pilotTasks } = require('../src/workflow/plan.cjs')
  const task = {
    owner: 1,
    after: [],
    fn: 'increment',
    args: ['n'],
    result: 'nextNumber',
    returns: 'count',
    title: 'Increment',
    work: 'Increment a number'
  }
  assert.throws(() => pilotTasks({ tasks: [task, task] }, [{ id: 1 }]))
  assert.throws(() => pilotTasks({ tasks: [task] }, [{ id: 2 }]))
  assert.doesNotThrow(() => pilotTasks({ tasks: [task] }, [{ id: 1 }]))
  const fields = {
    pilot: 'Increment the count',
    initial: '0',
    action: 'Click increment',
    expected: '1',
    update: 'Add reset'
  }
  for (const key of Object.keys(fields)) assert.throws(() => stages(JSON.stringify({ ...fields, [key]: '' })))
  assert.throws(() => stages(JSON.stringify({ ...fields, pilot: 'version: 1.0' })))
  assert.deepEqual(stages(JSON.stringify(fields)), fields)
})
test('Collective scope inspection distributes reviews and rechecks changed dependencies only', async () => {
  const { inspectPlan } = require('../src/workflow/plan.cjs')
  const actors = Array.from({ length: 6 }, (_, i) => ({ id: i + 1 }))
  const tasks = ['Read numbers', 'Compute mean', 'Draw chart'].map((work, i) => ({
    owner: i + 1,
    title: work,
    work,
    after: i === 1 ? [1] : []
  }))
  const cache = new Map()
  const calls = []
  let reports
  const event = (type, text, e) => {
    reports = e.reports
  }
  const ask = async (a, prompt) => {
    const n = Number(prompt.match(/Review only #(\d+)/)[1])
    assert.notEqual(a.id, tasks[n - 1].owner)
    calls.push(n)
    return JSON.stringify({
      component: 999,
      concern: n !== 1,
      quote: n === 2 ? 'Compute mean' : 'invented concern',
      reason: 'Specify how empty input is handled.'
    })
  }
  const inspect = () => inspectPlan({ tasks, actors, ask, objective: 'Show a chart', event, cache })
  const first = await inspect()
  assert.equal(calls.length, 6)
  assert.deepEqual(
    first.holds.map(x => x.length),
    [0, 1, 0]
  )
  assert.equal(new Set(reports.map(x => x.component)).size, 3)
  assert.equal(new Set(reports.map(x => x.reviewer)).size, 6)
  assert.match(first.text, /Compute mean .*HOLD/)
  await inspect()
  assert.equal(calls.length, 6)
  tasks[0].work += ' from a file'
  await inspect()
  assert.deepEqual(new Set(calls.slice(6)), new Set([1, 2]))
  const missing = await inspectPlan({
    tasks,
    actors,
    ask: async (a, prompt) => (prompt.includes('Review only #3 ') ? 'invalid' : ask(a, prompt)),
    objective: 'Show a chart',
    event
  })
  assert.match(missing.holds[2][0], /No valid independent review/)
  assert.equal(missing.holds[0].length, 0)
})
test('An unrelated owner suggestion goes to orchestrator triage', async () => {
  const { events, error } = await contract('stageUnknown')
  assert.ifError(error)
  const route = events.find(e => e.type === 'Blocker routed')
  assert.equal(route.blocker.suggested, 99)
  assert.equal(route.to, 0)
  assert.equal(route.blocker.responsible, 0)
})
test('A missing required setup routes to engineering and replays the identical QA submission', async () => {
  const { events, r, error } = await contract('stageRouting')
  assert.ifError(error)
  const route = events.find(e => e.type === 'Blocker routed')
  assert.equal(route.blocker.reporter, 2)
  assert.equal(route.blocker.responsible, 1)
  const tests = r.tickets.filter(t => t.title === 'Smoke tests')
  assert.equal(tests.length, 1)
  assert.equal(tests[0].owner, 2)
  assert.equal(tests[0].blocker, undefined)
  const proofs = events.filter(e => e.type === 'Test verification' && e.ticket === route.ticket)
  assert.ok(proofs[0].setupBlocked)
  assert.equal(proofs[0].source, proofs[1].source)
  assert.notEqual(proofs[0].proof.digest, proofs[1].proof.digest)
  assert.ok(proofs[1].proof.eligible)
  assert.ok(events.some(e => e.type === 'Blocker cleared' && e.ticket === route.ticket))
})
test('A tester can request the submitted build owner without transferring the test assignment', async () => {
  const { events, error } = await contract('stageReport')
  assert.ifError(error)
  const route = events.find(e => e.type === 'Blocker routed')
  assert.equal(route.actor, 2)
  assert.equal(route.to, 1)
  assert.equal(route.blocker.suggested, 1)
  assert.ok(events.some(e => e.type === 'Feedback received' && e.actor === 1 && e.to === 2))
  assert.ok(events.some(e => e.type === 'Task completed' && e.ticket === route.ticket && e.actor === 2))
})
const extraCase = {
  actions: [
    { kind: 'click', selector: '#add', value: '' },
    { kind: 'click', selector: '#add', value: '' }
  ],
  assertion: { kind: 'text', selector: '#out', expected: '2' },
  actual: '1'
}
test('Executable challenge blocks a passing handoff and remains in the repaired and updated suites', async t => {
  const { root, load } = installation(t)
  const path = require('node:path')
  const folder = path.join(root, 'data', 'projects/1/artifacts/1')
  fs.mkdirSync(folder, { recursive: true })
  const { events, error, session } = await contract('stageChallenge', {
    id: 1,
    write: (name, s) => fs.writeFileSync(path.join(folder, name), s, { flag: 'wx' })
  })
  assert.ifError(error)
  const validated = events.find(e => e.type === 'Challenge validated')
  assert.ok(validated)
  const decision = events.find(e => e.type === 'Decision' && e.challenge === validated.id)
  assert.equal(decision.yes, false)
  assert.ok(decision.comparison.blocked)
  assert.equal(decision.comparison.raw.finalUnsupported, 0)
  assert.equal(decision.comparison.effectiveApprovals, undefined)
  assert.match(decision.text, /1 no .*regression confirmed/)
  assert.doesNotMatch(decision.text, /advisory/)
  assert.equal(load('voting').summary([decision]).unsupported, 0)
  assert.equal(events.filter(e => e.type === 'Challenge review').length, 2)
  assert.equal(events.filter(e => e.type === 'Disputed').length, 0)
  const approval = events.find(e => e.type === 'Tests approved' && e.challenge === validated.id)
  assert.equal(approval.suiteHash, validated.suiteHash)
  const storage = load('storage'),
    hash = load('checks').hash
  assert.equal(hash(fs.readFileSync(storage.suite(1, 1, 1), 'utf8')), validated.parentHash)
  assert.equal(hash(fs.readFileSync(storage.suite(1, 1, 1, validated.id), 'utf8')), validated.suiteHash)
  assert.ok(JSON.parse(fs.readFileSync(storage.suite(1, 1), 'utf8')).some(t => t.name === validated.test.name))
  const reruns = events.filter(e => e.type === 'Test results' && e.id > approval.id)
  assert.ok(reruns.length >= 2)
  for (const run of reruns) assert.ok(run.results.some(t => t.name === validated.test.name && t.passed))
  assert.ok(events.some(e => e.type === 'Approved'))
  const now = new Date().toISOString()
  const save = () =>
    fs.writeFileSync(
      load('storage').journal(1),
      JSON.stringify({
        project: 1,
        sessions: [{ ...session, start: now }],
        actors: Array.from({ length: 21 }, (_, i) => ({ id: i + 1 })),
        events: events.map(e => ({ ...e, time: now }))
      })
    )
  save()
  const report = load('audit')
    .audit(1)
    .sessions[0].decisions.find(d => d.id === decision.decision)
  assert.equal(report.no, 1)
  assert.equal(report.unverified, 0)
  validated.reviews[0].answer.value = '999'
  save()
  assert.throws(() => load('audit').audit(1), /Invalid independent prediction/)
})

test('Executable challenge uses real browser evidence before blind review and drops false predictions', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Browser unavailable')
  const { examine } = require('../src/browser/challenges.cjs')
  const actors = Array.from({ length: 6 }, (_, i) => ({ id: i + 1 }))
  const ballots = actors.map(a => ({ actor: a.id, model: 'model' + a.id }))
  const suite = JSON.stringify([
    {
      name: 'First click',
      steps: [
        ['click', '#add'],
        ['text', '#out', '1']
      ]
    }
  ])
  const source =
    '<button id="add" onclick="document.querySelector(\'#out\').textContent=1">Add</button><output id="out">0</output>'
  const seen = new Set(),
    reviewers = [],
    events = []
  let calls = 0,
    expected = '2'
  const check = (challenge, build = source) =>
    examine({
      decision: 1,
      actors,
      maker: 1,
      ballots: ballots.map(b => (b.actor === 2 || b.actor === 3 ? { ...b, challenge } : b)),
      source: build,
      suite,
      goal: 'Add one for each click. Start at zero.',
      seen,
      signal: new AbortController().signal,
      run: (...args) => {
        calls++
        return checks.run(...args)
      },
      call: async (peer, system, prompt) => {
        reviewers.push(peer.id)
        assert.ok(![1, 2, 3].includes(peer.id))
        assert.doesNotMatch(prompt, /expected|actual|vote|reporter|#out.*1/)
        return { raw: JSON.stringify({ value: expected, certain: true, reason: 'Two increments from zero.' }) }
      },
      event: (type, text, data) => {
        const e = { type, ...data }
        events.push(e)
        return e
      }
    })
  assert.equal(await check({ ...extraCase, actions: [] }), undefined)
  assert.equal(calls, 0)
  assert.equal(await check({ ...extraCase, actual: '42' }, source + ' '), undefined)
  assert.equal(reviewers.length, 0)
  const result = await check(extraCase)
  assert.equal(result.type, 'Challenge validated')
  assert.equal(result.samples.length, 3)
  assert.equal(new Set(reviewers).size, 2)
  assert.equal(calls, 4)
  assert.equal(await check(extraCase), undefined)
  assert.equal(calls, 4)
  assert.equal(await check(extraCase, source.replace('textContent=1', 'textContent++')), undefined)
  assert.equal(reviewers.length, 2)
})
test('Executable challenge stops at the first dissent and never asks peers about setup failures or flakes', async () => {
  const { examine } = require('../src/browser/challenges.cjs')
  const checks = require('../src/browser/checks.cjs')
  const actors = [1, 2, 3, 4].map(id => ({ id }))
  for (const mode of ['dissent', 'setup', 'flaky']) {
    let calls = 0,
      runs = 0
    const proof = await examine({
      ballots: [{ actor: 2, challenge: extraCase }],
      decision: 1,
      actors,
      maker: 1,
      source: 'example',
      suite: '[{"name":"Load","steps":[["visible","body",true]]}]',
      goal: 'Count',
      seen: new Set(),
      signal: new AbortController().signal,
      event: () => {},
      run: async s => {
        runs++
        const [test] = checks.parse(s)
        return [
          {
            name: test.name,
            passed: false,
            error: mode === 'flaky' ? String(runs) : 'mismatch',
            assertionStep: mode === 'setup' ? undefined : test.steps.length
          },
          { name: test.name, passed: true }
        ]
      },
      call: async () => {
        calls++
        return { raw: '{"certain":true,"value":"1","reason":"No cumulative count required."}' }
      }
    })
    assert.equal(proof, undefined)
    assert.equal(calls, mode === 'dissent' ? 1 : 0)
  }
})
test('Verified consensus distributes scope inspection but votes on the development plan once', async () => {
  const { events, error } = await contract('stageConsensus')
  assert.ifError(error)
  const polls = events.filter(e => e.type === 'Voting')
  assert.equal(polls.filter(e => e.proposal?.collective).length, 1)
  assert.ok(!polls.some(e => e.question.startsWith('Is the scope of')))
  assert.ok(events.some(e => e.type === 'Scope cleared'))
  assert.ok(events.some(e => e.type === 'Test results'))
})
test('Direct pilot review starts with inspected source and still requires QA and release', async () => {
  const c = await contract('stageDirect')
  assert.ifError(c.error)
  const votes = c.events.filter(e => e.type === 'Voting')
  assert.ok(c.events.find(e => e.type === 'Pilot inspection').id < votes[0].id)
  assert.ok(votes[0].proposal.pilotSource)
  const probe = c.events.find(e => e.type === 'QA observation')
  assert.equal(probe.digest, votes[0].check.digest)
  assert.ok(probe.id < c.events.find(e => e.type === 'Decision').id)
  assert.match(votes[0].cards.E2, /<html>.*Widget 1.*<[/]html>/s)
  assert.ok(c.events.find(e => e.type === 'Tests approved').id < votes.at(-1).id)
  assert.match(votes.at(-2).question, /handoff/)
  assert.match(votes.at(-1).question, /README/)
  assert.match(votes[1].question, /plan/)
  assert.equal(votes.at(-1).cards.E2, c.r.readme)
  assert.ok(c.r.readme.includes('v1.html'))
  for (const vote of votes) {
    const ballots = c.events.filter(e => e.type === 'Initial ballot' && e.decision === vote.id)
    assert.equal(vote.expected, 6)
    assert.equal(ballots.length, vote.expected)
    assert.ok(!ballots.some(b => b.actor === vote.maker))
  }
})

test('Data-only interface contracts separate layout, behavior and integration without full document generation', async () => {
  const c = await contract('stageInterfaces')
  assert.ifError(c.error)
  const votes = c.events.filter(e => e.type === 'Voting')
  assert.equal(votes.filter(e => e.proposal?.collective).length, 1)
  assert.ok(!votes.some(e => e.question.startsWith('Is the scope of')))
  const cleared = c.events.find(e => e.type === 'Scope cleared')
  assert.ok(cleared)
  assert.ok(c.events.find(e => e.type === 'Preparing' && e.workType === 'Layout').id < cleared.id)
  assert.ok(c.events.find(e => e.type === 'Preparing' && e.workType === 'Contribution').id > cleared.id)
  const component = votes.find(e => e.question.startsWith('Does this contribution'))
  assert.match(component.cards.E2, /function increment/)
  assert.doesNotMatch(
    JSON.stringify(component.cards),
    /Integrate the button|Button and output|Pilot checkpoint|Increment the number/
  )
  const missing = c.events.find(e => e.type === 'Invalid contribution' && e.text.includes('Output present'))
  const layoutVotes = c.events.filter(e => e.type === 'Voting' && e.question.includes('offline layout'))
  assert.ok(missing)
  assert.equal(layoutVotes.length, 1)
  const layout = c.events.find(e => e.type === 'Layout')
  assert.ok(missing.id < layout.id && layout.id < layoutVotes[0].id)
  assert.match(layout.text, /<output>/)
  assert(c.events.some(e => e.type === 'File accepted' && e.filename === 'increment.js'))
  assert(c.events.some(e => e.type === 'Layout' && e.actor !== 1))
  assert.deepEqual(
    c.events.filter(e => e.type === 'Test results').map(e => e.benchmark.map(b => b.name)),
    [['Load'], ['Load', 'Reset']]
  )
  assert.deepEqual(
    c.events.filter(e => e.type === 'Candidate checks').map(e => e.results.length),
    [1, 2]
  )
  assert(c.events.some(e => e.type === 'Approved' && e.version === 2))
  assert(!c.messages.some(m => m.includes('Return only a complete standalone')))
  const plan = require('../src/workflow/plan.cjs')
  const spec = require('../benchmarks/orbit/interfaces.json')
  const actors = Array.from({ length: 5 }, (_, i) => ({ id: i + 2 }))
  const contractData = plan.interfaces(spec, actors)
  assert.throws(
    () =>
      plan.interfaces(
        {
          ...spec,
          gates: {
            layout: [
              {
                name: 'Click',
                steps: [
                  ['click', 'button'],
                  ['text', 'p', 'done']
                ]
              }
            ]
          }
        },
        actors
      ),
    /static elements/
  )
  const { validateFixtures } = require('../src/browser/checks.cjs')
  const random = [
    {
      name: 'Keyboard merge horizontal',
      steps: [
        ['key', 'body', 'ArrowRight'],
        ['text', '#points', '4']
      ]
    }
  ]
  assert.throws(
    () => validateFixtures(random, contractData.fixture, contractData.fixtureBefore),
    /deterministic fixture before key/
  )
  assert.doesNotThrow(() => validateFixtures(random, contractData.fixture))
  assert.throws(() => plan.interfaces({ ...spec, fixtureBefore: ['unknown'] }, actors), /fixtureBefore/)
  assert.throws(() => plan.interfaces({ ...spec, gates: { pilot: random } }, actors), /deterministic fixture/)
  const fn = contractData.tasks[0]
  const wrap = code => 'function ' + fn.signature + ' {' + code + '}'
  assert.match(plan.functionReply(fn, wrap('let x=key[0], a=[]; a[0]=x; return a')), /^function /)
  for (const bad of [
    wrap('return 0') + '; sideEffect()',
    wrap('return 0') + wrap('return 1'),
    wrap('key[0]=0; return key'),
    wrap('return 0').replace(fn.fn, 'other')
  ])
    assert.throws(() => plan.functionReply(fn, bad))
  assert.equal(contractData.tasks.length, new Set(contractData.tasks.map(t => t.owner)).size)
  const child = contractData.tasks.at(-1)
  assert.deepEqual(child.after, [1, 2])
  assert.deepEqual(
    child.imports,
    contractData.tasks.slice(0, 2).map(t => t.fn)
  )
  assert(!plan.entryPoints(contractData.tasks).includes(fn))
  assert.throws(() => plan.functionReply(child, 'function ' + child.signature + ' {return 0}'), /provided/)
  for (const after of [[1, 1], [5], [0], ['1']])
    assert.throws(
      () => plan.interfaces({ ...spec, tasks: [...spec.tasks.slice(0, -1), { ...spec.tasks.at(-1), after }] }, actors),
      /earlier task/
    )
  assert.throws(
    () => plan.interfaces({ ...spec, tasks: [{ ...spec.tasks[0], examples: [[['x'], 2]] }] }, actors),
    /examples/
  )
  assert.throws(() => plan.interfaces(spec, [{ id: 9 }]), /owner/)
  assert.throws(
    () => plan.interfaces({ ...spec, gates: { pilot: [{ name: 'Invalid', steps: [['click', 'button']] }] } }, actors),
    /assertion/
  )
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
test('Orbit boundary suite covers every on-board edge exactly once', () => {
  const { edges } = require('../benchmarks/orbit/verify.cjs')
  const pairs = new Set()
  for (const { steps } of edges()) {
    const { cells } = JSON.parse(steps[0][2])
    const matches = []
    for (let i = 0; i < 16; i++)
      for (const j of [i + 1, i + 4]) {
        if (j >= 16 || (j === i + 1 && j % 4 === 0)) continue
        if (cells[i] === cells[j]) matches.push(i + '-' + j)
      }
    assert.equal(matches.length, 1)
    pairs.add(matches[0])
  }
  assert.equal(pairs.size, 24)
})
test('Composed modules call approved prerequisites inside the isolated browser', async t => {
  const plan = require('../src/workflow/plan.cjs'),
    checks = require('../src/browser/checks.cjs'),
    changes = require('../src/workflow/changes.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const parent = { fn: 'double', signature: 'double(x)', file: 'double.js', source: 'function double(x){return 2*x}' }
  const child = {
    fn: 'sum',
    file: 'sum.js',
    signature: 'sum(x)',
    imports: ['double'],
    source: 'function sum(x){return double(x)+1}',
    examples: [[[3], 7]]
  }
  const modules = [parent, child]
  const page = changes.embed('<script>sum(8)</script>', modules)
  changes.validateModules(page, modules)
  assert.throws(() => changes.validateModules(page.replace('sum(8)', 'double(8)'), modules))
  await assert.rejects(plan.checkComponent(child, child.source, checks.run), /Missing approved/)
  await plan.checkComponent(child, child.source, checks.run, undefined, modules)
  await assert.rejects(
    plan.checkComponent(child, child.source, checks.run, undefined, [
      { ...parent, source: 'function double(x){return x}' }
    ]),
    /example failed/
  )
})
test('Staged delivery freezes smoke cases, blocks a regression despite YES votes and retests before handoff', async () => {
  const { events, error, files } = await contract('stageRecovery')
  assert.ifError(error)
  const all = type => events.filter(e => e.type === type)
  assert.deepEqual(files, ['v1.html', 'v2.html', 'v3.html'])
  assert.deepEqual(
    all('Tests approved').map(e => e.count),
    [2, 5]
  )
  assert.deepEqual(
    all('Test results').map(e => e.passedCount),
    [2, 4, 5]
  )
  assert.deepEqual(
    all('Approved').map(e => e.version),
    [3]
  )
  assert(all('Submitted')[0].id < all('Acceptance scenarios')[0].id)
  assert(all('Stage approved')[0].id < all('Stage started')[1].id)
  assert(all('Decision').every(e => e.yes))
  assert.equal(all('Exploration').length, 1)
  assert(
    all('Submitted')
      .slice(1)
      .every((e, i) => e.patch.base === all('Submitted')[i].digest && e.patch.hunks.length === 1)
  )
  const [base, update, explored] = all('Acceptance scenarios').map(e => JSON.parse(e.text))
  assert.deepEqual(update.slice(0, base.length), base)
  assert.deepEqual(explored.slice(0, update.length), update)
})
test('An intermittent startup failure triggers local candidate checks before QA and still requires a voted build', async () => {
  const { events, error } = await contract('stageStartup')
  assert.ifError(error)
  const first = type => events.find(e => e.type === type)
  assert.equal(first('Candidate checks').selected, 2)
  assert.equal(first('Pilot failed').version, 1)
  assert.equal(first('Tests approved').milestone, 1)
  assert.equal(first('Stage approved').version, 2)
  assert.equal(first('Approved').version, 3)
})
test('Duplicate preflight failures retain the original browser error and do not dispatch QA', async () => {
  const { events, error } = await contract('stageDuplicate')
  assert.match(error?.message || '', /targeted change/)
  assert.equal(events.filter(e => e.type === 'Candidate checks').length, 1)
  assert.equal(events.filter(e => e.type === 'Invalid patch').length, 3)
  assert.equal(events.filter(e => e.type === 'Submitted').length, 1)
  assert(events.find(e => e.type === 'Pilot failed').text.includes('Fault at document line 1'))
  assert(!events.some(e => e.type === 'Acceptance scenarios'))
})
test('A fault inside an embedded helper goes back to the owning engineer as a voted patch', async () => {
  const { error, events } = await contract('stageOwner')
  assert.ifError(error)
  const approved = events.filter(e => e.type === 'File accepted')
  assert.equal(approved.length, 2)
  assert(approved.every(e => e.actor === 4 && e.filename === 'increment.js'))
  assert.match(approved.at(-1).text, /return n \+ 2/)
  const patch = events.find(e => e.type === 'Submitted' && e.version === 2).patch
  assert.deepEqual(patch.owners, [4])
  assert.equal(patch.file, 'increment.js')
  assert(events.some(e => e.type === 'Decision' && e.yes && e.question.includes('increment.js')))
})
test('A direction reopens only the exhausted work and never waives failing checks', async () => {
  let prompts = 0
  const direction = 'Keep the requirement and check the smallest correction first.'
  const result = await contract('stageBroken', null, async (actor, text, details) => {
    assert.equal(actor, 0)
    assert.equal(details.kind, 'direction')
    assert.equal(details.owner, 1)
    assert.match(text, /Correction budget exhausted/)
    if (++prompts === 2) throw Error('Operator chose to stop')
    return direction
  })
  assert.match(result.error?.message || '', /Operator chose to stop/)
  assert.equal(prompts, 2)
  assert.equal(result.files.length, 6)
  assert.equal(result.events.filter(e => e.type === 'Tests approved').length, 1)
  assert.equal(result.events.filter(e => e.type === 'Direction applied').length, 1)
  assert.ok(result.messages.some(m => m.includes(direction)))
  assert.ok(!result.events.some(e => e.type === 'Voting' && e.question.includes(direction)))
  assert.ok(!result.events.some(e => e.milestone === 2 || e.type === 'Approved'))
})
test('A broken pilot stops after three attempts without assigning updates or releasing', async () => {
  const { events, error, files } = await contract('stageBroken')
  assert.match(error?.message || '', /Correction budget exhausted/)
  assert.equal(files.length, 3)
  assert.equal(events.filter(e => e.type === 'Tests approved').length, 1)
  assert(!events.some(e => e.milestone === 2 || ['Stage approved', 'Approved'].includes(e.type)))
})
test('Identical actions cannot demand contradictory outcomes in one ballot or across stages', () => {
  const checks = require('../src/browser/checks.cjs')
  const theme = value => ({
    name: value,
    steps: [
      ['click', '#theme'],
      ['attr', 'html', 'data-theme', value]
    ]
  })
  const dark = theme('dark'),
    light = theme('light')
  assert.throws(() => checks.compile(JSON.stringify([dark, light])), /Conflicting/)
  assert.throws(() => checks.extend(JSON.stringify([dark]), [light], true), /Conflicting/)
  assert.throws(
    () =>
      checks.compile(
        JSON.stringify([
          {
            name: 'key',
            steps: [
              ['input', 'body', 'ArrowLeft'],
              ['text', '#points', '4']
            ]
          }
        ])
      ),
    /editable/
  )
  light.steps.unshift(['click', '#theme'])
  assert.equal(checks.compile(JSON.stringify([dark, light])).length, 2)
})
test('Staged checks require distinct interactive cases, bounded data fixtures and a final assertion', async t => {
  const checks = require('../src/browser/checks.cjs')
  const fixture = ['fixture', 'body', '{"value":7}']
  const c = { name: 'increment', steps: [fixture, ['click', 'button'], ['text', 'output', '8']] }
  const gesture = {
    name: 'gesture',
    steps: [
      ['swipe', 'body', 'right'],
      ['text', 'output', '9']
    ]
  }
  checks.validateFixtures([c], { value: 'number' })
  assert.throws(() => checks.validateFixtures([c], { items: 16 }), /Fixture/)
  assert.throws(
    () => checks.validateFixtures([{ steps: [['fixture', 'body', '[[1],0]']] }], { items: 1, score: 'number' }),
    /Fixture/
  )
  const gates = { pilot: [c], update: [gesture] }
  const reference = checks.keyboardReference([c, gesture])
  assert.deepEqual(reference[0], c)
  assert.deepEqual(reference[1].steps, [
    ['key', 'body', 'ArrowRight'],
    ['text', 'output', '9']
  ])
  assert.equal(gesture.steps[0][0], 'swipe')
  assert.deepEqual(checks.publicCases(gates, 1), [c])
  assert.deepEqual(checks.publicCases(gates, 2), [c, gesture])
  const prop = attribute =>
    checks.compile(
      JSON.stringify({
        cases: [
          { name: 'read', actions: [], assertion: { kind: 'attr', selector: 'output', attribute, expected: '8' } }
        ]
      })
    )[0].steps[0]
  assert.deepEqual(prop('textContent'), ['text', 'output', '8'])
  assert.deepEqual(prop('data-value'), ['attr', 'output', 'data-value', '8'])
  const suite = checks.extend(null, [c, gesture])
  assert.throws(() => checks.extend(suite, [c], true), /already covered/)
  const similar = { name: 'Another start', steps: [['fixture', 'body', '{"value":3}'], ...c.steps.slice(1)] }
  assert.throws(() => checks.extend(suite, [similar], true), /Only the starting data/)
  const unchanged = actions =>
    checks.compile(
      JSON.stringify({
        cases: [{ name: 'Protected', actions, assertion: { kind: 'unchanged', selector: 'output', expected: 'text' } }]
      })
    )
  const setup = { kind: 'fixture', selector: 'body', value: '{"value":7}' }
  assert.throws(() => unchanged([setup]), /needs an action/)
  const [invariant] = unchanged([setup, { kind: 'key', selector: 'body', value: 'Escape' }])
  assert.deepEqual(invariant.steps, [
    fixture,
    ['remember', 'output', 'text'],
    ['key', 'body', 'Escape'],
    ['unchanged', 'output', 'text']
  ])
  assert.equal(JSON.parse(checks.extend(suite, [invariant], true)).length, 3)
  assert.throws(
    () => checks.extend(null, [{ name: 'no action', steps: [fixture, ['text', 'output', '8']] }, gesture]),
    /Fixture is setup/
  )
  assert.throws(() => checks.extend(null, [{ name: 'load', steps: [['count', 'button', 1]] }], true), /interaction/)
  for (const steps of [
    [fixture],
    [
      ['fixture', 'body', 'false'],
      ['count', 'body', 1]
    ],
    [['swipe', 'button', 'back']]
  ])
    assert.throws(() => checks.parse(JSON.stringify([{ name: 'bad', steps }])))
  if (!checks.browser()) return t.skip('Browser unavailable')
  const html =
    '<html><body><button>+</button><output>0</output><script>const out=document.querySelector("output");window.loadFixture=o=>out.value=o.value;document.querySelector("button").onclick=()=>out.value++;let x;document.body.addEventListener("touchstart",e=>x=e.touches[0].clientX);document.body.addEventListener("touchend",e=>out.value=e.changedTouches[0].clientX>x?9:0)</script></body></html>'
  const results = await checks.run(suite, html)
  assert.deepEqual(
    results.map(x => x.passed),
    [true, true],
    JSON.stringify(results)
  )
  const [failure] = await checks.run(
    JSON.stringify([c]),
    '<html>\n<body>Example</body>\n<script>throw Error("startup defect")</script></html>',
    undefined,
    true
  )
  assert.match(failure.error, /startup defect at document line 3/)
})
for (const mode of [
  'clean',
  'repair',
  'scope',
  'short',
  'truncated',
  'duplicate',
  'blocked',
  'transfer',
  'missing',
  'invalid',
  'followup'
])
  test('Isolated model contract · ' + mode, async () => {
    const c = await contract(mode)
    const decisions = c.events.filter(e => e.type === 'Decision')
    if (mode === 'missing' || mode === 'invalid') {
      assert.match(c.error.message, mode === 'missing' ? /Missing model/ : /Invalid ballot/)
      assert.equal(c.events.filter(e => e.type === 'Ballot').length, 0)
      assert.equal(c.files.length, 0)
      assert(mode === 'invalid' ? c.retries >= 1 && c.retries <= 21 : c.retries === 0)
      assert(!decisions.length)
      return
    }
    assert(!c.messages.some(m => m.includes('TRUNCATED_SENTINEL')))
    if (mode === 'truncated') {
      assert.equal(c.error.code, 'REVIEW_BLOCKED')
      assert.equal(c.r.tickets.length, 0)
      assert.equal(decisions.length, 0)
      return
    }
    if (mode === 'short') assert.equal(c.events.filter(e => e.type === 'Draft retry').length, 1)
    assert(c.peak > 1)
    const ballots = c.messages.filter(m => m.startsWith('Evaluate') || m.startsWith('Begin'))
    assert(!ballots.some(m => m.includes('quicksort')))
    assert(!c.messages.some(m => m.includes('A09 recommends')))
    for (const d of decisions) {
      assert.equal(d.comments.length, d.ballots.filter(b => !b.yes).length)
      assert(d.comments.every(m => m.to === d.maker && m.text.includes('quicksort')))
    }
    if (mode === 'scope' || mode === 'repair') {
      const edits = c.messages.filter(m => m.includes('quicksort'))
      assert.equal(edits.length, 1)
      assert.equal(edits[0].split('quicksort').length, 2)
      assert(edits[0].startsWith(mode === 'scope' ? 'As Planner' : 'Apply just this change:'))
    }
    assert.equal(c.session.planner, mode === 'clean' ? 11 : 3)
    assert.equal(c.events.filter(e => e.type === 'Objective').length, 1)
    assert(!c.events.some(e => e.type === 'Ballot' && !e.actor))
    const deliveries = c.events.filter(e => e.type === 'Feedback delivered')
    assert.equal(deliveries.length, decisions.filter(d => d.comments.length).length)
    for (const e of deliveries) {
      const d = decisions.find(d => d.decision === e.sourceDecision)
      assert.equal(e.to, d.maker)
      assert(e.id > d.id)
      assert.equal(e.text.split('quicksort').length, 2)
    }
    if (mode === 'duplicate') {
      assert.equal(c.error.code, 'REVIEW_BLOCKED')
      assert.equal(decisions.length, 1)
      assert.equal(c.events.filter(x => x.type === 'Unchanged draft').length, 3)
      assert.equal(c.r.tickets.length, 0)
      return
    }
    if (mode === 'blocked') {
      assert.equal(c.error.code, 'REVIEW_BLOCKED')
      assert.equal(decisions.length, 4)
      assert.equal(c.r.tickets.length, 0)
      return
    }
    assert.ifError(c.error)
    assert.equal(c.r.tickets[0].creator, mode === 'transfer' ? 2 : c.session.planner)
    assert(c.events.findIndex(e => e.type === 'Assigned') > c.events.findIndex(e => e.type === 'Decision' && e.yes))
    for (const q of c.events.filter(e => e.type === 'Voting')) {
      const seq = c.events.filter(e => e.decision === q.id)
      assert(seq.slice(0, 21).every(e => e.type === 'Considering'))
    }

    assert.equal(
      decisions.length,
      mode === 'repair' ? 8 : mode === 'scope' ? 7 : mode === 'transfer' ? 9 : mode === 'followup' ? 5 : 6
    )
    if (mode === 'clean') {
      const types = c.events.map(e => e.type)
      assert(types.indexOf('Design') < types.indexOf('Submitted'))
      assert(types.indexOf('Submitted') < types.indexOf('Pilot inspection'))
      assert(types.indexOf('Pilot inspection') < types.lastIndexOf('Preparing'))
      assert(types.lastIndexOf('Preparing') < types.indexOf('Acceptance scenarios'))
      assert(types.indexOf('Tests approved') < types.indexOf('Testing'))
      assert(types.indexOf('Test results') < types.indexOf('Review'))
      const qa = c.r.tickets.find(t => t.title === 'Executable acceptance tests')
      assert.equal(qa.pilot.digest, c.events.find(e => e.type === 'Submitted').digest)
      let voting = false
      for (const e of c.events) {
        if (e.type === 'Voting') {
          assert(!voting)
          voting = true
        }
        if (e.type === 'Decision') voting = false
        if (voting) assert(['Voting', 'Considering', 'Ballot'].includes(e.type))
      }
    }
    assert.equal(c.files.length, mode === 'repair' ? 2 : 1)
    assert.equal(c.r.tickets[0].status, 'Approved')
    for (const d of decisions) {
      assert.equal(new Set(d.ballots.map(b => b.actor)).size, 21)
      assert(d.question.endsWith('?'))
      assert.equal(d.yes, d.ballots.filter(b => b.yes).length > 10)
    }
    if (mode === 'followup')
      assert(
        c.messages.find(
          x =>
            x.startsWith('Apply just this change:') && x.includes('previous content') && x.includes('Previous defect')
        )
      )
    if (mode === 'repair')
      assert(c.messages.find(x => x.startsWith('Apply just this change:') && x.includes('Handoff rejected')))
  })

test('A bare rejection needs a reason and minority comments reach the author after closure', async () => {
  const { events, error, retries, messages } = await contract('comments')
  assert.ifError(error)
  assert.equal(retries, 1)
  const decision = events.find(e => e.type === 'Decision')
  assert(decision.yes)
  assert.equal(decision.comments.length, 2)
  assert.deepEqual(
    decision.comments.map(m => m.from),
    [1, 2]
  )
  const delivery = events.find(e => e.type === 'Feedback delivered')
  assert.equal(delivery.to, 3)
  assert(delivery.id > decision.id)
  assert.match(delivery.text, /empty list/)
  assert.match(delivery.text, /required order/)
  assert(messages.every(m => !m.includes('empty list')))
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
test('Local slots bound dispatch, with independent reasoned ballots for every voter', async () => {
  const c = await contract('structured')
  assert.ifError(c.error)
  assert.equal(c.peak, 4)
  assert.equal(c.queuedSnapshot.filter(x => x.state === 'Queued').length, 17)
  assert.equal(c.queuedSnapshot.filter(x => x.state === 'In flight').length, 4)
  assert.equal(new Set(c.queuedSnapshot.map(x => x.actor)).size, 21)
  assert(c.queuedSnapshot.every(x => Object.keys(x).sort().join(',') === 'actor,mode,model,state'))
  assert(c.streamingSeen)
  assert.equal(c.requests.size, 0)
  assert(c.session.inference.some(x => x.queueMs >= 20))
  const rounds = c.events.filter(e => e.type === 'Decision')
  assert.equal(rounds.length, 6)
  assert.equal(c.retries, 6)
  for (const d of rounds) {
    assert.equal(d.ballots.length, 21)
    assert.equal(d.comments.length, 1)
    assert.equal(d.comments[0].text, 'Add a boundary test.')
  }
})

test('A stalled response body cancels the round without dispatching the remaining queue', async t => {
  const normal = setInterval
  t.mock.method(globalThis, 'setInterval', (fn, ms) =>
    normal(
      () => {
        for (let i = 0; i < 301; i++) fn()
      },
      ms === 1000 ? 250 : ms
    )
  )
  let now = 0
  t.mock.method(performance, 'now', () => (now += 1000))
  const c = await contract('timeout')
  assert.match(c.error.message, /timed out after 300s/)
  assert.equal(c.requests.size, 0)
  assert.equal(c.messages.filter(m => m.startsWith('Evaluate')).length, 4)
  assert.equal(c.events.filter(e => e.type === 'Considering').length, 21)
  assert(!c.events.some(e => ['Decision', 'Ballot'].includes(e.type)))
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

test('Approved executable checks remain binding even when every handoff vote is yes', async () => {
  const c = await contract('failedTests')
  assert.equal(c.error?.code, 'REVIEW_BLOCKED')
  assert.equal(c.events.filter(e => e.type === 'Tests approved').length, 1)
  const runs = c.events.filter(e => e.type === 'Test results')
  assert.equal(runs.length, 3)
  assert.equal(new Set(runs.map(e => e.suiteHash)).size, 1)
  assert(!c.events.some(e => e.type === 'Approved'))
})
test('A tester can maintain a failing test and the operator decides whether the build is wrong', async () => {
  const asked = []
  const kept = await contract('disputedTest', null, async (actor, text, details) => {
    asked.push({ text, details })
    return details.options[0]
  })
  assert.ifError(kept.error)
  assert.equal(asked.length, 1)
  assert.match(asked[0].details.stage, /^Test · Load$/)
  assert.match(asked[0].text, /fails on the current build/)
  const invalid = kept.events.filter(e => e.type === 'Invalid tests')
  assert.equal(invalid.length, 1)
  assert.match(invalid[0].text, /submit that case again unchanged/)
  const proof = kept.events.findLast(e => e.type === 'Test verification').proof
  assert.ok(proof.eligible && proof.cases[0].productFailure && proof.cases[0].basis === 'operator')
  const checks = require('../src/browser/checks.cjs')
  const approved = kept.events.findLast(e => e.type === 'Test verification')
  const steps = checks.parse(approved.source)[0].steps
  const key = checks.caseKey(proof.digest, steps)
  assert.equal(asked[0].details.testKey, key)
  assert.equal(kept.events.find(e => e.type === 'Direction applied').testKey, key)
  assert.equal(kept.events.filter(e => e.type === 'Tests approved').length, 1)
  const runs = kept.events.filter(e => e.type === 'Test results')
  assert.ok(runs.length >= 2 && runs[0].results.some(x => !x.passed) && runs.at(-1).results.every(x => x.passed))
  assert.ok(kept.events.some(e => e.type === 'Approved'))
  const later = []
  const declined = await contract('disputedTest', null, async (actor, text, details) => {
    later.push(details.stage)
    if (later.length === 2) throw Error('Operator chose to stop')
    return details.options[1]
  })
  assert.match(declined.error?.message || '', /Operator chose to stop/)
  assert.deepEqual(
    later.map(stage => stage.startsWith('Test · ')),
    [true, false]
  )
  assert.ok(!declined.events.some(e => e.type === 'Tests approved'))
  // A typed reply is an instruction, not a ruling that the test is wrong. The same
  // case submitted again returns the same question.
  const typed = []
  const instructed = await contract('disputedTest', null, async (actor, text, details) => {
    typed.push(details.stage)
    if (typed.length === 3) throw Error('Operator chose to stop')
    return typed.length === 1 ? 'Check the requirement again before deciding.' : details.options[0]
  })
  assert.deepEqual(typed.slice(0, 2), ['Test · Load', 'Test · Load'])
  assert.ok(
    instructed.events.some(
      e => e.type === 'Direction applied' && e.text === 'Check the requirement again before deciding.'
    )
  )
  const silent = await contract('disputedTest')
  assert.equal(silent.error?.code, 'REVIEW_BLOCKED')
  assert.ok(
    silent.events
      .filter(e => e.type === 'Invalid tests')
      .every(e => e.text.startsWith('Correct the invalid executable suite.'))
  )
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

test('Independent workers overlap and approved prerequisites feed dependent tasks', async () => {
  const c = await contract('graph')
  assert.ifError(c.error)
  const [first, second] = c.r.tickets
  assert.deepEqual(second.dependsOn, [first.id])
  const start = c.events.findIndex(e => e.ticket === second.id && e.type === 'Preparing')
  const done = c.events.findIndex(e => e.ticket === first.id && e.type === 'Task completed')
  assert(done > 0 && start > done)
  assert(c.messages.some(m => m.startsWith('Complete the assigned') && m.includes(first.output)))
  assert(c.messages.some(m => m.startsWith('Return only') && m.includes(second.output)))
  assert.equal(
    new Set(
      c.events
        .slice(0, done)
        .filter(e => e.type === 'Preparing' && e.actor !== 0)
        .map(e => e.actor)
    ).size,
    2
  )
})

test('One worker waiting for input yields to productive work and the private vote', { timeout: 6000 }, async () => {
  const c = await contract('waiting')
  assert.ifError(c.error)
  const order = c.events.map(e => e.type)
  assert(order.indexOf('Design') < order.indexOf('Contribution'))
  assert.equal(c.r.tickets.filter(t => t.done).length, 4)
})
test('Planner cannot assign an outsider or create circular prerequisites', () => {
  const { parse } = require('../src/workflow/plan.cjs')
  for (const [owner, after] of [
    [0, []],
    [99, []],
    [1, [1]],
    [1, [2]]
  ]) {
    assert.throws(() =>
      parse(JSON.stringify({ plan: 'build', tasks: [{ owner, after, title: 'a', work: 'b' }] }), [{ id: 1 }])
    )
  }
  const checks = require('../src/browser/checks.cjs')
  for (const steps of [[['click', 'a']], [['shell', 'cmd']], [['text', 'body']]])
    assert.throws(() => checks.parse(JSON.stringify([{ name: 'test', steps }])))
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
  hub.set(3, { id: 'fixture', enabled: true, inbound: true })
  hub.notify(3, 'Done')
  const time = Date.now() + 100
  inbox.push(
    { id: 'a', time: 1, text: 'Agora 3: old' },
    { id: 'b', time, text: 'unrelated' },
    { id: 'c', time, text: 'Agora 4: other' },
    { id: 'd', time, text: 'Agora 3: Hello' }
  )
  await Promise.all([hub.tick(), hub.tick()])
  await hub.tick()
  assert.deepEqual(requests, [[3, 'Hello']])
  assert.deepEqual(sent, ['Team 3 · Done', 'Team 3 · Answer'])
  assert(!saved.includes('sensitive') && !JSON.stringify(hub.list(3)).includes('sensitive'))
  hub.notify(3, 'Discard')
  hub.set(3, { id: 'fixture', enabled: false })
  await hub.tick()
  assert.equal(sent.length, 2)
})
test('Remote answers require opt-in, a current channel code and an explicit reply', async () => {
  const { create } = require('../src/chat/plugins.cjs')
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
  const post = text => inbox.push({ id: String(inbox.length + 1), time: Date.now() + 100, text: 'Agora 0: ' + text })
  const q = {
    id: 12,
    projectName: 'Alpha',
    text: 'Choose a theme?',
    options: ['Dark', 'Light'],
    answer: value => {
      answers.push(value)
      pending = []
    }
  }
  pending = [q]
  hub.set(0, { id: 'fixture', enabled: true, inbound: true })
  await hub.tick()
  assert.equal(sent.length, 0)
  assert.throws(() => hub.set(0, { id: 'fixture', enabled: true, directions: true }))
  hub.set(0, { id: 'fixture', enabled: true, inbound: true, directions: true })
  await hub.tick()
  const code = sent[0].match(/Agora 0: (#[a-f0-9]{8})/)[1]
  assert.match(sent[0], /1\. Dark/)
  post('What is happening?')
  post(code + ' 3')
  await hub.tick()
  assert.deepEqual(replies, ['What is happening?'])
  assert.deepEqual(answers, [])
  post(code + ' 2')
  await hub.tick()
  assert.deepEqual(answers, ['Light'])
  pending = [{ ...q }]
  post(code + ' 1')
  await hub.tick()
  assert.deepEqual(answers, ['Light'])
  const current = sent.findLast(m => m.includes('Choose a theme?')).match(/Agora 0: (#[a-f0-9]{8})/)[1]
  assert.notEqual(code, current)
  post(current + ' Use the system setting')
  await hub.tick()
  await hub.tick()
  assert.deepEqual(answers, ['Light', 'Use the system setting'])
  assert.deepEqual(replies, ['What is happening?'])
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
  const enable = id => service.set(0, { id, enabled: true, inbound: true, directions: true, control: true })
  const text = 'Agora 0: timer',
    chat = { type: 'private', id: 42 },
    date = Date.now() + 1000
  enable('telegram')
  telegram.push({ update_id: 1, message: { chat, from: { id: 42 }, date: date / 1000, text } })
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
  service.remove(0)
  enable('teams')
  const post = (id, content) =>
    graph.push({
      id,
      messageType: 'message',
      from: { user: { id: 'u' } },
      createdDateTime: new Date(date).toISOString(),
      body: { content }
    })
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
  history.push({ type: 'message', user: 'u', ts: String(date / 1000), text })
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
  await teams.send(config, 'Team 0 · Question #1', signal)
  assert.match(out, /🟣 Question/)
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

test('explicit uncertainty is approval and leaves no rejection comment', async () => {
  const { events, error } = await contract('uncertain')
  assert.ifError(error)
  const decision = events.find(e => e.type === 'Decision')
  assert(decision.ballots.some(b => b.actor === 1 && b.yes && b.defaulted))
  assert.equal(decision.comments.length, 0)
})

test('unsupported rejections become approvals before the tally and author feedback', async () => {
  const { events, error } = await contract('unsupported')
  assert.ifError(error)
  const rounds = events.filter(e => e.type === 'Decision')
  assert(rounds.length > 0)
  for (const d of rounds) {
    assert(d.yes)
    assert.equal(d.comments.length, 0)
    assert(d.ballots.every(b => b.yes && b.defaulted && b.defaultReason === 'unverified_excerpt'))
  }
  assert(!events.some(e => e.type === 'Feedback delivered'))
})
test('evidence policy distinguishes an unsupported NO from unavailable votes', () => {
  const check = text =>
    require('../src/workflow/develop.cjs').evaluateBallot(text, 'Reset button hidden', 'Keyboard required')
  for (const raw of [
    'NO',
    'NO. Missing control',
    'NO. Wrong | excerpt: hidden',
    '{"vote":"NO","reason":"No reason","excerpt":"Reset"}',
    '{"vote":"NO","reason":"Unsupported","excerpt":3}'
  ]) {
    assert(check(raw).yes && check(raw).defaulted)
  }
  assert.equal(check('NO. Show the button | excerpt: Reset button hidden').yes, false)
  assert.equal(check('{"vote":"NO","reason":"Handle key input","excerpt":"keyboard required"}').yes, false)
  for (const raw of ['', 'garbage', '{"vote":"NO"']) assert.equal(check(raw), undefined)
})

test('a failed pilot never dispatches a tester or authorizes release', async () => {
  const c = await contract('brokenPilot')
  assert.equal(c.error?.code, 'REVIEW_BLOCKED')
  assert.equal(c.events.filter(e => e.type === 'Pilot failed').length, 3)
  assert(!c.events.some(e => ['Testing', 'Tests approved', 'Acceptance scenarios', 'Approved'].includes(e.type)))
  assert(!c.messages.some(m => m.startsWith('Write executable browser tests')))
  assert(!c.r.tickets.some(t => t.title === 'Executable acceptance tests'))
})

test('no planner uses two unanimous advisory rounds with no vote on the action plan', async () => {
  const c = await contract('consult')
  assert.ifError(c.error)
  assert.equal(c.session.planner, 0)
  assert.equal(c.events.filter(e => e.type === 'Consultation').length, 2)
  assert.equal(c.events.filter(e => e.type === 'Plan feedback').length, 42)
  assert(c.events.findIndex(e => e.type === 'Plan ready') < c.events.findIndex(e => e.type === 'Voting'))
  assert(!c.events.some(e => e.type === 'Voting' && e.maker === 0))
  assert(c.messages.some(m => m.startsWith('Complete the assigned') && m.includes('Inspect the result')))
  assert.equal(c.r.tickets[0].creator, 0)
})
test('orchestrator handles every suggestion and stops after round three', async () => {
  const events = [],
    actors = [
      { id: 1, role: 'Engineer', brief: 'Implement' },
      { id: 2, role: 'Tester', brief: 'Check' }
    ]
  let drafts = 0
  const ask = async (agent, prompt) => {
    if (agent.id) {
      assert.match(prompt, /Original request/)
      return JSON.stringify({ accept: agent.id === 1, suggestion: agent.id === 2 ? 'Expose data' : '' })
    }
    drafts++
    return JSON.stringify({
      plan: 'Version ' + drafts,
      tasks: [{ title: 'Build', owner: 1, work: 'Implement', after: [] }],
      responses: [{ id: 1, applied: false, reason: 'Outside the requested scope.' }]
    })
  }
  let escalations = 0
  const resolveDispute = async reason => {
    escalations++
    assert.match(reason, /Expose data/)
    assert.equal(drafts, 3)
  }
  const out = await require('../src/workflow/plan.cjs').consult({
    actors,
    ask,
    manager: { id: 0 },
    goal: 'Original request',
    event: (type, text) => events.push({ type, text }),
    resolveDispute
  })
  assert.equal(escalations, 1)
  assert.equal(JSON.parse(out.draft).plan, 'Version 4')
  assert.equal(events.filter(e => e.type === 'Plan feedback').length, 6)
  assert.equal(events.filter(e => e.type === 'Plan rationale' && e.text.includes('Outside')).length, 3)
  assert.equal(events.at(-1).type, 'Plan ready')
})

test('repairs overlap in time, then pass separate votes before integration and retest', async () => {
  const c = await contract('parallelFix')
  assert.ifError(c.error)
  assert.equal(c.patchPeak, 2)
  const drafts = c.events.filter(e => e.type === 'Patch')
  assert.deepEqual(drafts.map(e => e.actor).sort(), [1, 4])
  const votes = c.events.filter(e => e.type === 'Decision' && e.question.startsWith('Accept this correction'))
  assert.equal(votes.length, 2)
  assert.ok(votes[0].id > drafts.at(-1).id)
  assert.equal(c.events.find(e => e.type === 'Approved').version, 2)
})
test('parallel edits cannot overlap, change owners, or target stale text', () => {
  const { mergeRepairs } = require('../src/workflow/plan.cjs')
  const actors = [{ id: 1 }, { id: 2 }]
  const a = {
    title: 'Heading',
    work: 'Change',
    start: 1,
    end: 1,
    owner: 1,
    before: 'one',
    output: JSON.stringify({ replacement: 'alpha\nbeta' })
  }
  const b = { ...a, start: 2, end: 2, owner: 2, before: 'two', output: JSON.stringify({ replacement: 'gamma' }) }
  const apply = t => mergeRepairs('one\ntwo\nuntouched', actors, [t, a])
  assert.equal(apply(b), 'alpha\nbeta\ngamma\nuntouched')
  for (const bad of [{ start: 1 }, { owner: 1 }, { owner: 3 }, { before: 'other' }, { end: 3 }, { output: '{}' }])
    assert.throws(() => apply({ ...b, ...bad }))
})

test('scoped engineering retries only the incomplete function and preserves accepted work', async () => {
  const c = await contract('helpers')
  assert.ifError(c.error)
  assert.equal(c.messages.filter(m => m.startsWith('Write the body inside function countWords')).length, 1)
  assert.equal(c.messages.filter(m => m.startsWith('Write the body inside function firstWord')).length, 3)
  assert.equal(c.events.filter(e => e.type === 'Contribution').length, 2)
  assert.ok(c.events.some(e => e.type === 'Approved'))
  assert.ok(!c.events.some(e => e.text.includes('PARTIAL')))
})
test('component contracts require unique owners and separately parseable function bodies', () => {
  const { contracts, componentSource } = require('../src/workflow/plan.cjs')
  const a = {
    fn: 'measure',
    exampleArgs: '["hi"]',
    expected: '2',
    args: ['value'],
    work: 'Count',
    returns: 'count',
    owner: 1,
    after: []
  }
  const b = { ...a, owner: 2, work: 'Trim', fn: 'clean' }
  const plan = x => contracts({ tasks: [{ ...a }, x] }, [{ id: 1 }, { id: 2 }])
  for (const bad of [{ fn: a.fn }, { owner: 1 }, { args: ['a,b'] }, { work: a.work }, { after: [1] }])
    assert.throws(() => plan({ ...b, ...bad }))
  assert.throws(() => plan({ ...b, expected: 'unquoted' }), /clean needs expected/)
  assert.throws(() => plan({ ...b, exampleArgs: 'unquoted' }), /clean needs exampleArgs/)
  const task = plan(b).tasks[0]
  for (const body of ['function extra(){return 1}', 'return }', 'return document.body', 'return 0' + ' '.repeat(2200)])
    assert.throws(() => componentSource(task, JSON.stringify({ body })))
  assert.match(componentSource(task, '{"body":"return value.length"}'), /^function measure/)
})

test('startup failure never displaces a runnable repair base or reaches handoff', async () => {
  const c = await contract('regressed')
  assert.ifError(c.error)
  const comparison = c.events.find(e => e.type === 'Repair comparison')
  assert.equal(comparison.version, 2)
  assert.equal(comparison.baseVersion, 1)
  assert(c.events.some(e => e.type === 'Pilot failed' && e.version === 2))
  assert(!c.events.some(e => e.type === 'Voting' && e.question.startsWith('Does version 2')))
  assert.equal(c.events.filter(e => e.type === 'Tests approved').length, 1)
  assert.deepEqual(
    c.events.filter(e => e.type === 'Test results').map(e => e.version),
    [1, 3]
  )
  assert.equal(c.events.find(e => e.type === 'Approved').version, 3)
  const repair = c.messages.findLast(m => m.startsWith('Apply just this change:'))
  assert.match(repair, /Original source:\s*<html><body>Protocol 1/)
  assert.doesNotMatch(repair, /Protocol 2/)
})

test('existing suite reproduces an issue and scopes a voted fix without fresh project planning', async () => {
  const c = await contract('targeted')
  assert.ifError(c.error)
  const stages = c.events.map(e => e.type)
  assert(stages.indexOf('Baseline checks') < stages.indexOf('Diagnosis'))
  assert(stages.indexOf('Diagnosis') < stages.indexOf('Task revision'))
  assert(!stages.includes('Proposal') && !stages.includes('Contribution'))
  assert.equal(stages.filter(x => x === 'Decision').length, 2)
  assert.equal(c.events.find(e => e.type === 'Decision').ballots.length, 21)
  assert.deepEqual(c.events.find(e => e.type === 'Test results').comparison, {
    fixed: ['Load'],
    regressed: [],
    improved: true
  })
  assert(stages.includes('Approved'))
})
test('explicit repairs resolve the retained version across sessions and reject a wrong hash', () => {
  const { repairSource } = workflow
  const good = { id: 1, type: 'Submitted', session: 1, version: 1, digest: 'a' }
  const worse = { id: 2, type: 'Submitted', session: 2, version: 1, digest: 'b' }
  const choice = {
    id: 3,
    type: 'Repair comparison',
    session: 2,
    version: 1,
    baseSession: 1,
    baseVersion: 1,
    baseDigest: 'a'
  }
  assert.equal(repairSource([good, worse]), worse)
  assert.equal(repairSource([good, worse, choice]), good)
  assert.throws(() => repairSource([good, worse, { ...choice, baseDigest: 'b' }]), /Invalid/)
  const latest = { ...good, id: 4, session: 3 }
  assert.equal(repairSource([good, worse, choice, latest]), latest)
})

test('a patch that fixes no checks can use a tested alternative and still needs a handoff vote', async () => {
  const c = await contract('alternatives')
  assert.ifError(c.error)
  const tries = c.events.filter(e => e.type === 'Candidate checks')
  assert.equal(tries.length, 1)
  assert.equal(tries[0].selected, 2)
  const test = c.events.findLast(e => e.type === 'Test results')
  assert.equal(c.events.find(e => e.type === 'Test results').passedCount, 0)
  assert.equal(test.version, 2)
  assert.equal(test.comparison.fixed.length, 1)
  const decision = c.events.find(e => e.type === 'Decision' && e.question.startsWith('Does version 2'))
  assert(decision.id > test.id && decision.yes)
  assert.equal(decision.ballots.length, 21)
  assert.equal(c.events.find(e => e.type === 'Approved').version, 2)
})
test('local candidate selection refuses regressions, duplicate changes and invalid ranges', async () => {
  const { evaluateAlternatives } = require('../src/workflow/plan.cjs')
  const source = 'old\nfooter'
  const row = (replacement, start = 1) => ({ replacement, start, end: start, defect: 'Change' })
  const run = (...alternatives) =>
    evaluateAlternatives({
      source,
      author: { id: 1 },
      criteria: [
        { name: 'a', passed: false },
        { name: 'b', passed: true }
      ],
      raw: JSON.stringify({ alternatives }),
      verify: async html => [
        { name: 'a', passed: true },
        { name: 'b', passed: html === 'new\nfooter' }
      ]
    })
  const a = await run(row('bad'), row('new'), row('bad'))
  assert.equal(a.best.index, 2)
  assert.deepEqual(a.reports[0].regressed, ['b'])
  assert(a.reports[2].duplicate)
  assert.equal((await run(row('bad'), row('good', 3), row('old'))).best, undefined)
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

test('Automatic pilot replaces superseded scope and checks drafts before opening a ballot', async () => {
  const { error, events, messages } = await contract('stageContract')
  assert.ifError(error)
  const cleared = events.find(e => e.type === 'Scope cleared')
  assert.match(cleared.specification, /Return a new number/)
  assert(!cleared.specification.includes('update global state'))
  const planVote = events.find(e => e.type === 'Voting' && e.proposal?.collective)
  assert.match(planVote.cards.E2, /Required examples.*\[\[\[2\],3\]\]/)
  const failure = events.find(e => e.type === 'Invalid contribution')
  const verified = events.find(e => e.type === 'Component verified')
  const votes = events.filter(e => e.type === 'Voting' && e.question.includes('complete Increment'))
  assert.equal(votes.length, 1)
  assert(failure.id < verified.id && verified.id < votes[0].id)
  assert.match(failure.text, /example 2 must yield 3/)
  assert.match(votes[0].cards.E1, /Return a new number/)
  assert.doesNotMatch(JSON.stringify(votes[0].cards), /update global state|n-1/)
  assert.equal(votes[0].tests[0].passed, true)
  assert(
    messages.some(
      m => m.includes('Return a new number') && m.includes('increment(n)') && !m.includes('update global state')
    )
  )
})
test('Automatic helper contracts need an executable example with matching arity', () => {
  const plan = require('../src/workflow/plan.cjs')
  const task = {
    owner: 1,
    title: 'Increment',
    fn: 'increment',
    args: ['n'],
    result: 'next',
    returns: 'number',
    work: 'Add one',
    after: []
  }
  const validate = fields => plan.pilotTasks({ tasks: [{ ...task, ...fields }] }, [{ id: 1 }], true)
  assert.throws(() => validate({ exampleArgs: '[1e999]', expected: '2' }), /finite/)
  assert.throws(() => validate({}), /example/)
  assert.throws(() => validate({ exampleArgs: '[]', expected: '2' }), /parameter/)
  assert.throws(() => validate({ exampleArgs: '[1]', expected: 'oops' }), /JSON result/)
})

test('Separate acceptance review gates implementation and keeps approved cases on repair', async () => {
  const { events, messages, error } = await contract('stageCriteria')
  assert.ifError(error)
  const proposed = events.find(e => e.type === 'Criteria proposed')
  const approved = events.filter(e => e.type === 'Criteria approved')
  assert.equal(approved.length, 1)
  const criteria = approved[0]
  assert.deepEqual(criteria.examples, [
    [[2], 3],
    [[0], 1]
  ])
  assert.ok(proposed.id < criteria.decision && criteria.decision < criteria.id)
  assert.ok(criteria.id < events.find(e => e.type === 'Invalid contribution').id)
  const prompts = messages.filter(m => m.includes('Apply the specification to each call'))
  assert.equal(prompts.length, 21)
  for (const p of prompts) {
    assert.match(p, /increment\(2\) and increment\(0\)/)
    assert.doesNotMatch(p, /return n|global state|Expected return values/)
  }
  const vote = events.find(e => e.type === 'Voting' && e.question.includes('complete Increment'))
  assert.equal(vote.tests.length, 2)
})
test('Independent expectations preserve complete typed vectors and refuse ties', async () => {
  const { derive } = require('../src/workflow/criteria.cjs')
  const run = async values =>
    derive({
      scope: 'Rule',
      count: 2,
      actors: values.map((_, id) => ({ id })),
      call: async a => ({
        raw: JSON.stringify({ reason: 'Rule', first: JSON.parse(values[a.id])[0], second: JSON.parse(values[a.id])[1] })
      })
    })
  const x = await run(['[1,true]', '["1",true]', '[1]'])
  assert.equal(x.candidate, null)
  assert.equal(x.rows[2].invalid, true)
  const y = await run(['[{"a":1,"b":2},null]', '[{"b":2,"a":1},null]', '[0,0]'])
  assert.deepEqual(y.candidate, [{ a: 1, b: 2 }, null])
})

test('Private prediction channels enforce required keys, native values and one retry', async () => {
  const { derive } = require('../src/workflow/criteria.cjs')
  const valid = { first: [0, 1], second: false, reason: 'Two distinct outcomes' }
  for (const invalid of [
    null,
    { ...valid, extra: 1 },
    { ...valid, reason: ' ' },
    { ...valid, reason: 'x'.repeat(241) },
    { outputs: '[1,2]', reason: 'No' }
  ]) {
    let attempts = 0
    const { candidate } = await derive({
      actors: [{ id: 1 }],
      count: 2,
      scope: 'Two calls',
      call: async (a, system, user, schema) => {
        assert.deepEqual(schema.json_schema.schema.required, ['first', 'second', 'reason'])
        assert.equal(schema.json_schema.schema.additionalProperties, false)
        return { raw: JSON.stringify(++attempts === 1 ? invalid : valid) }
      }
    })
    assert.equal(attempts, 2)
    assert.deepEqual(candidate, [[0, 1], false])
  }
  const legacy = await derive({
    actors: [{ id: 1 }],
    scope: 'Two calls',
    count: 2,
    policy: 'criteria-v1',
    call: async () => ({ raw: '{"outputs":"[true,null]","reason":"Rule","edge":""}' })
  })
  assert.deepEqual(legacy.candidate, [true, null])
})
test('Pilot revision replaces the rejected example in both cards and preserves packaging context', async () => {
  const { events, error, messages } = await contract('stageRevised')
  const votes = events.filter(e => e.type === 'Voting' && e.question.startsWith('Approve this development plan'))
  assert.ifError(error)
  assert.equal(votes.length, 2)
  assert.match(votes[0].cards.E2, /stale-result/)
  for (const key of ['E1', 'E2']) {
    assert.match(votes[1].cards[key], /corrected-result/)
    assert.doesNotMatch(votes[1].cards[key], /stale-result/)
    assert.match(votes[1].cards[key], /embeds the helper scripts/)
  }
  assert.ok(messages.some(m => m.includes('Review one proposed scope') && m.includes('embeds the helper scripts')))
  assert.equal(events.filter(e => e.type === 'Stage plan' && e.revised).length, 1)
})

test('Numbered patches use immutable line addresses and reject unsafe changes', () => {
  const changes = require('../src/workflow/changes.cjs')
  const lines = [
    'first',
    '  repeat();',
    '  repeat();',
    'stay',
    'end',
    'untouched',
    'more',
    'extra',
    'still here',
    'last'
  ]
  const source = lines.join('\n')
  const [grant] = changes.reserve('index.html', source, [{ owner: 1, start: 2, end: 5 }])
  const apply = (edits, base = source, owner = 1) => changes.applyLines(base, grant, owner, JSON.stringify({ edits }))
  const second = { start: 3, end: 3, after: '  updated();\n  again();' }
  const tail = { start: 4, end: 5, after: 'done' }
  assert.equal(apply([second, tail]).html, [...lines.slice(0, 2), second.after, 'done', ...lines.slice(5)].join('\n'))
  assert.throws(() => apply([second], source + '!', 1), /Stale/)
  assert.throws(() => apply([second], source, 2), /owner/)
  const single = edits => changes.applyLines(source, grant, 1, JSON.stringify({ edits }), true)
  assert.deepEqual(single([{ line: 3, after: second.after }]), apply([second]))
  assert.throws(() => single([second]), /range/)
  const blank = source.replace('stay', '')
  const [blankGrant] = changes.reserve('index.html', blank, [{ owner: 1 }])
  const insertion = { start: 4, end: 4, after: 'new line' }
  const insert = edits => changes.applyLines(blank, blankGrant, 1, JSON.stringify({ edits }))
  assert.equal(insert([insertion]).html, source.replace('stay', 'new line'))
  assert.throws(() => insert([insertion, insertion]), /Overlapping/)
  const unchanged = { start: 2, end: 2, after: lines[1] }
  assert.deepEqual(apply([unchanged, second]), apply([second]))
  assert.deepEqual(apply([{ ...unchanged, after: lines[1].trim() }, second]), apply([second]))
  assert.throws(() => apply([unchanged]), /Unchanged/)
  assert.throws(() => apply([{ start: 1, end: 1, after: lines[0] }, second]), /outside/)
  assert.throws(() => apply([second, second]), /Overlapping/)
  assert.throws(() => apply([{ ...second, start: 1 }]), /outside/)
  assert.throws(() => apply([{ ...second, end: 42 }]), /range/)
  assert.throws(() => apply([{ ...second, after: '3|x' }]), /prefix/)
  assert.throws(() => apply([{ ...second, after: '<html>' }]), /wrapper/)
})

test('Direct corrections protect the original pilot and never offer a regression for voting', async () => {
  const c = await contract('stageProtected')
  assert.ifError(c.error)
  const builds = c.events.filter(e => e.type === 'Submitted')
  assert.equal(builds.length, 3)
  const repairVote = c.events.find(e => e.type === 'Voting' && e.question.startsWith('Do these tests reproduce'))
  assert.match(repairVote.cards.E4, /REPRODUCED/)
  assert.doesNotMatch(repairVote.cards.E4, /reference-backed/)
  const gate = c.events.filter(e => e.type === 'Repair checks')
  assert.deepEqual(
    gate.map(e => e.passed),
    [false, true]
  )
  assert.deepEqual(gate[0].comparison.regressed, ['preserve'])
  assert.deepEqual(gate[0].comparison.fixed, ['defect'])
  assert.equal(builds[2].baseDigest, builds[0].digest)
  assert.ok(!c.events.some(e => e.type === 'Voting' && e.check?.digest === builds[1].digest))
  assert.ok(c.events.some(e => e.type === 'Voting' && e.check?.digest === builds[2].digest && e.id > gate[1].id))
  assert.ok(c.events.some(e => e.type === 'Tests approved' && e.repair && e.id < builds[1].id))
  assert.ok(c.events.some(e => e.type === 'Test results' && e.results.some(t => t.name === 'preserve')))
})

test('Real browser distinguishes a repaired pilot from a regression and a missing control', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const suite = JSON.stringify(
    ['increase', 'reset'].map((id, i) => ({
      name: id,
      steps: [
        ['click', '#' + id],
        ['text', '#value', i ? '0' : '2']
      ]
    }))
  )
  const page = (add, reset) =>
    '<button id="increase" onclick="document.querySelector(\'#value\').textContent=' +
    add +
    '">Increase</button><button id="reset" onclick="document.querySelector(\'#value\').textContent=' +
    reset +
    '">Reset</button><output id="value">1</output>'
  const check = (source, reproduction = false) =>
    checks.verifyTests({ suite, source, run: checks.run, signal: new AbortController().signal, reproduction })
  const original = await check(page(1, 0), true)
  assert.ok(original.eligible, original.issues.join(' '))
  const baseline = original.cases.map(c => ({ name: c.name, passed: !c.productFailure }))
  assert.deepEqual(
    baseline.map(c => c.passed),
    [false, true]
  )
  const broken = checks.compareRepair(baseline, await check(page(2, 1)))
  assert.equal(broken.passed, false)
  assert.deepEqual(broken.comparison.regressed, ['reset'])
  const fixed = await check(page(2, 0))
  assert.equal(checks.compareRepair(baseline, fixed).passed, true)
  fixed.cases[0].control.detected = false
  assert.equal(checks.compareRepair(baseline, fixed).passed, false)
  const missing = await check(page(1, 0).replace('id="increase"', 'id="absent"'), true)
  assert.equal(missing.eligible, false)
})

test('Audit checks the pilot repair verdict and the exact approved file', async t => {
  const { root, load } = installation(t)
  const path = require('node:path')
  const folder = path.join(root, 'data', 'projects/1/artifacts/1')
  fs.mkdirSync(folder, { recursive: true })
  const { events, error, session } = await contract('stageProtected', {
    id: 1,
    write: (name, s) => fs.writeFileSync(path.join(folder, name), s, { flag: 'wx' })
  })
  assert.ifError(error)
  const now = new Date().toISOString()
  const save = () =>
    fs.writeFileSync(
      load('storage').journal(1),
      JSON.stringify({
        project: 1,
        sessions: [{ ...session, start: now, testVerification: 'executable-v1' }],
        actors: Array.from({ length: 7 }, (_, i) => ({ id: i + 1 })),
        events: events.map(e => ({ ...e, time: now }))
      })
    )
  save()
  load('audit').audit(1)
  const gate = events.find(e => e.type === 'Repair checks')
  gate.passed = true
  save()
  assert.throws(() => load('audit').audit(1), /Incorrect repair verdict/)
  gate.passed = false
  save()
  fs.appendFileSync(path.join(folder, 'repair-v1.json'), ' ')
  assert.throws(() => load('audit').audit(1), /Repair checks changed/)
})
