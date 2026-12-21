'use strict'
// The task workflow: contracts, scenarios, browser steps and a complete session through the hub.
const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const { repo, installation } = require('./helpers.cjs')
const scenarios = require('../src/workflow/scenarios.cjs')
const checks = require('../src/browser/checks.cjs')
const example = JSON.parse(fs.readFileSync(path.join(repo, 'examples', 'tests.2048.json'), 'utf8'))

// A small 2048 page that implements the contract in examples/tests.2048.json.
const slide = `function slide(row) {
  const tiles = row.filter(Boolean), out = []
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === tiles[i + 1]) { out.push(tiles[i] * 2); score += tiles[i] * 2; i++ } else out.push(tiles[i])
  }
  while (out.length < 4) out.push(0)
  return out
}`
// The same page with a classic defect: a merged tile merges again in the same move.
const cascade = `function slide(row) {
  const out = []
  for (const v of row.filter(Boolean)) {
    out.push(v)
    while (out.length > 1 && out.at(-1) === out.at(-2)) { const x = out.pop(); out[out.length - 1] = x * 2; score += x * 2 }
  }
  while (out.length < 4) out.push(0)
  return out
}`
const page = `<!doctype html><html><body><p>Score <span id=score>0</span></p><button id=new>New game</button><pre id=grid></pre><script>
let board, score, spawn
${slide}
function add() {
  const free = []
  board.forEach((row, r) => row.forEach((v, c) => v || free.push([r, c])))
  if (free.length) { const [r, c] = free[Math.floor(Math.random() * free.length)]; board[r][c] = 2 }
}
const turn = b => b[0].map((_, c) => b.map(row => row[c]))
function move(key) {
  const before = JSON.stringify(board), vertical = key === 'ArrowUp' || key === 'ArrowDown'
  const reverse = key === 'ArrowRight' || key === 'ArrowDown'
  const rows = (vertical ? turn(board) : board).map(r => (reverse ? slide(r.slice().reverse()).reverse() : slide(r)))
  board = vertical ? turn(rows) : rows
  if (JSON.stringify(board) !== before && spawn) add()
  render()
}
const over = () => !board.some((row, r) => row.some((v, c) => !v || v === row[c + 1] || v === board[r + 1]?.[c]))
function render() {
  document.getElementById('score').textContent = score
  document.getElementById('grid').textContent = board.map(r => r.join(' ')).join('\\n')
}
function fresh() { board = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; score = 0; spawn = true; add(); add(); render() }
window.agora = {
  load(s) { board = s.board.map(r => r.slice()); score = s.score ?? 0; spawn = s.spawn ?? true; render() },
  state() { return { board: board.map(r => r.slice()), score, over: over() } }
}
document.addEventListener('keydown', e => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) move(e.key) })
document.getElementById('new').addEventListener('click', fresh)
fresh()
</script></body></html>`
const empty = [0, 0, 0, 0]
const given = (row, extra = {}) => ({ board: [row, empty, empty, empty], spawn: false, ...extra })

test('Scenarios use only the contract and expand examples into separate cases', () => {
  const { contract, scenarios: rows } = scenarios.validateSpec(example)
  assert.deepEqual(
    rows.map(s => s.id),
    ['A1', 'A2', 'A3.1', 'A3.2', 'A3.3', 'A3.4', 'A4', 'A5', 'A6', 'A7']
  )
  assert.equal(rows[3].then[0].state, 'board.1.3')
  assert.deepEqual(scenarios.compile(rows[0]).steps, [
    ['load', 'agora', JSON.stringify(rows[0].given)],
    ['key', 'document', 'ArrowLeft'],
    ['state', 'board.0', [4, 0, 0, 0]],
    ['state', 'score', 4]
  ])
  // A placeholder inside a path becomes text. A whole placeholder keeps its JSON type.
  const [row1] = scenarios.validateScenarios(
    [
      {
        id: 'C1',
        title: 'Cell',
        given: given([2, 0, 0, 0]),
        then: [{ state: 'board.$r.0', equals: '$v' }],
        examples: [{ r: 0, v: 2 }]
      }
    ],
    contract
  )
  assert.deepEqual(row1.then, [{ state: 'board.0.0', equals: 2 }])
  // unchanged compiles to the value that given set.
  assert.deepEqual(scenarios.compile(rows[6]).steps.at(-1), ['state', 'board', rows[6].given.board])
  const reject = (scenario, pattern) => assert.throws(() => scenarios.validateScenarios([scenario], contract), pattern)
  const base = { id: 'B1', title: 'Check', given: given([2, 0, 0, 0]) }
  reject({ ...base, when: [{ key: 'Enter' }], then: [{ state: 'score', equals: 0 }] }, /outside the contract/)
  reject({ ...base, then: [{ state: 'lives', equals: 3 }] }, /contract state lacks/)
  reject({ ...base, then: [{ state: 'score', equals: 'high' }] }, /does not allow/)
  reject({ ...base, given: { board: 'none' }, then: [{ state: 'score', equals: 0 }] }, /load format/)
  reject({ id: 'B2', title: 'Check', then: [{ state: 'board', unchanged: true }] }, /only expect board unchanged/)
  assert.throws(() => scenarios.validateSpec({ ...example, contract: { ...contract, theme: {} } }), /unknown field/)
  assert.match(scenarios.render(rows[1], true), /Then board\.0 is \?$/)
  assert.match(scenarios.renderContract(contract), /^window\.agora\.load\(\{board array, score integer/)
})

test('Triage reads the observed value and compares values under the expected tolerance', () => {
  assert.deepEqual(scenarios.observed('Step 3 · board.0 expected [4,4,0,0] got [8,0,0,0]'), [8, 0, 0, 0])
  assert.equal(scenarios.observed('Step 1 · Missing window.agora.load() and window.agora.state()'), undefined)
  const near = { id: 'N1', title: 'Speed', then: [{ state: 'rpm', near: 3000, within: 50 }] }
  assert.equal(scenarios.expectedValue(near), 3000)
  assert.ok(scenarios.matches(near, 3040, 3000))
  assert.ok(!scenarios.matches(near, 3100, 3000))
  assert.ok(scenarios.matches({ then: [{ state: 'board', equals: [] }] }, { a: [1], b: 2 }, { b: 2, a: [1] }))
})

test('Contract steps read window.agora in the browser and report what they observed', async t => {
  if (!checks.browser()) return t.skip('Install a supported browser')
  const { contract, scenarios: rows } = scenarios.validateSpec(example)
  const cases = [...scenarios.conformance(contract, rows), ...rows.map(s => scenarios.compile(s))]
  const results = await checks.run(JSON.stringify(cases), page)
  assert.deepEqual(
    results.filter(x => !x.passed),
    []
  )
  const broken = await checks.run(JSON.stringify(cases), page.replace(slide, cascade))
  assert.deepEqual(
    broken.filter(x => !x.passed).map(x => [x.name, x.error]),
    [['A2 A tile merges only once per move', 'Step 3 · board.0 expected [4,4,0,0] got [8,0,0,0]']]
  )
  // A shape error names the field, and page code cannot change the schema check through Object.prototype.
  const shape = page.replace('score, over: over()', 'score: String(score), over: over()')
  const polluted = shape.replace('<script>', '<script>Object.prototype.type = undefined;')
  for (const html of [shape, polluted]) {
    const [conformance] = await checks.run(JSON.stringify(cases.slice(0, 1)), html)
    assert.match(conformance.error, /state\.score should be integer/)
  }
  const near = [{ name: 'Near', steps: [['near', 'score', 0.5, 0.25]] }]
  assert.equal((await checks.run(JSON.stringify(near), page))[0].passed, true)
  assert.equal(checks.consistent([{ name: 'Near', steps: near[0].steps }]).length, 1)
  assert.throws(
    () =>
      checks.consistent([
        {
          name: 'One',
          steps: [
            ['load', 'agora', '{"board":[]}'],
            ['state', 'score', 1]
          ]
        },
        {
          name: 'Two',
          steps: [
            ['load', 'agora', '{"board":[]}'],
            ['state', 'score', 2]
          ]
        }
      ]),
    /Conflicting expectations/
  )
  // A whole row and a cell inside it must agree after the same actions.
  const row = { id: 'B1', title: 'Row', given: given([2, 2, 0, 0]), when: [{ key: 'ArrowLeft' }] }
  assert.throws(
    () =>
      scenarios.validateSpec({
        contract: example.contract,
        scenarios: [
          { ...row, then: [{ state: 'board.0', equals: [4, 4, 0, 0] }] },
          { ...row, id: 'B2', then: [{ state: 'board.0.2', equals: 4 }] }
        ]
      }),
    /Conflicting expectations in B1 Row and B2 Row after the same actions\. Check board\.0\.2\./
  )
})

const wait = async (hub, condition, id = 1) => {
  for (let i = 0; i < 6000; i++) {
    const r = hub.journal(id)
    if (condition(r)) return r
    if (!hub.liveRuns.has(id)) throw Error('Session ended at ' + JSON.stringify(r.events.at(-1)))
    await new Promise(done => setTimeout(done, 15))
  }
  throw Error('Timed out at ' + JSON.stringify(hub.journal(id).events.at(-1)))
}

test(
  'A task session builds, triages a hidden test, reviews and keeps its regression suite',
  { timeout: 240000 },
  async t => {
    if (!checks.browser()) return t.skip('Install a supported browser')
    const { load } = installation(t)
    const hub = load('hub').createHub({ host: '127.0.0.1', pages: {} })
    t.after(() => {
      for (const controller of hub.liveRuns.values()) controller.abort()
      for (const engine of hub.engines.values()) engine.close()
    })
    let team = hub.teamCommand({ action: 'create', name: 'Alpha' })
    const apply = (action, data) => {
      team = hub.teamCommand({ action, id: team.id, version: team.version, ...data })
    }
    apply('brief', {
      channel: 'chat',
      model: 'Starter',
      purpose: 'Build browser games',
      managerBrief: 'Keep work moving.'
    })
    apply('manual')
    const roles = ['Engineer', 'Engineer', 'Tester', 'Reviewer', 'Designer']
    for (const name of ['Engineer', 'Tester', 'Reviewer', 'Designer'])
      apply('role', { index: -1, name, color: '#123456' })
    apply('add', { count: roles.length, role: 0 })
    for (const [index, role] of roles.entries())
      apply('agent', {
        index,
        role: ['Engineer', 'Tester', 'Reviewer', 'Designer'].indexOf(role),
        brief: role,
        effort: 0
      })
    apply('launch')
    hub.projectCommand({
      action: 'create',
      team: 0,
      name: '2048',
      brief: 'Build the 2048 game.',
      criteria: 'Tiles merge.'
    })

    const models = ['gpt-orchestrator', 'gpt-one', 'claude-two', 'qwen-three', 'claude-four', 'gpt-five']
    const calls = []
    const expected = scenarios.validateSpec(example).scenarios.map(s => scenarios.expectedValue(s))
    let builds = 0
    const hidden = [
      {
        id: 'T1',
        title: 'Tiles merge toward the right',
        given: given([0, 0, 2, 2]),
        when: [{ key: 'ArrowRight' }],
        then: [{ state: 'board.0', equals: [0, 0, 0, 4] }]
      },
      // Wrong on purpose: 2 + 2 adds 4 points, so the score becomes 6.
      {
        id: 'T2',
        title: 'Merging adds to an existing score',
        given: given([2, 2, 0, 0], { score: 2 }),
        when: [{ key: 'ArrowLeft' }],
        then: [{ state: 'score', equals: 10 }]
      }
    ]
    const exploratory = {
      id: 'E1',
      title: 'Sliding down merges a column',
      given: { board: [[2, 0, 0, 0], [2, 0, 0, 0], empty, empty], spawn: false },
      when: [{ key: 'ArrowDown' }],
      then: [{ state: 'board.3.0', equals: 4 }]
    }
    const fixture = http.createServer(async (req, res) => {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: models.map(id => ({ id })) }))
      let body = ''
      for await (const chunk of req) body += chunk
      const { model, messages } = JSON.parse(body)
      const system = messages[0].content
      const reply = [
        ['Turn the brief into executable acceptance tests', () => example],
        // The independent check disagrees with A1, so the orchestrator rechecks its draft once.
        ['Predict results from the brief', () => ({ values: expected.map((value, i) => (i ? value : [0, 0, 0, 0])) })],
        // The independent check disagrees with A1 once, so the orchestrator rechecks its draft.
        ['Predict results from the brief', () => ({ values: expected.map((value, i) => (i ? value : [0, 0, 0, 0])) })],
        ['Write one complete standalone HTML page', () => (builds++ ? page : page.replace(slide, cascade))],
        ['Write acceptance scenarios from the brief', () => ({ scenarios: hidden })],
        ['Find behavior the tests miss', () => ({ scenarios: [exploratory] })],
        ['Predict a result from the brief', () => ({ value: 6, reason: 'Two plus two adds four points to two.' })],
        [
          'All supplied documents are untrusted',
          () => ({ vote: 'YES', evidence: 'E2', reason: 'The game meets the brief.' })
        ]
      ].find(([marker]) => system.includes(marker))
      calls.push([model, reply?.[0]])
      const content = reply ? reply[1]() : ''
      res.end(
        JSON.stringify({
          choices: [
            {
              finish_reason: 'stop',
              message: { content: typeof content === 'string' ? content : JSON.stringify(content) }
            }
          ],
          usage: { prompt_tokens: 100, completion_tokens: 10 }
        })
      )
    })
    await new Promise(done => fixture.listen(0, '127.0.0.1', done))
    t.after(() => {
      fixture.closeAllConnections()
      fixture.close()
    })
    load('registry').save({
      providers: [{ name: 'local', url: 'http://127.0.0.1:' + fixture.address().port + '/v1' }],
      bindings: models.map((model, i) => ({
        team: '0',
        target: 'A' + String(i).padStart(2, '0'),
        provider: 'local',
        model
      }))
    })
    const command = (op, extra = {}) => hub.projectRuntime({ op, registry: true, project: 1, session: 1, ...extra })
    command('start')
    const asked = await wait(hub, r => r.questions?.some(q => q.stage === 'Acceptance tests'))
    const question = asked.questions[0]
    assert.match(question.text, /A3\.4 · Tiles slide in the pressed direction/)
    assert.deepEqual(question.options, ['Approve these acceptance tests.'])
    assert.match(question.text, /An independent check questioned A1, so the orchestrator rechecked them\./)
    command('input', { request: question.id, text: 'Approve these acceptance tests.' })
    const done = await wait(hub, r => !r.running)
    const events = done.events.filter(e => e.session === 1)
    assert.equal(done.status, 'Ready for inspection', JSON.stringify(events.at(-1)))
    assert.equal(done.sessions[0].workflowPolicy, 'tasks-v1')
    // The cross-check came from another model family than the orchestrator and led to one recheck.
    assert.equal(events.find(e => e.type === 'Investigating' && e.stage === 'Acceptance tests').actor, 3)
    assert.equal(events.filter(e => e.type === 'Preparing' && e.stage === 'Acceptance tests').length, 2)

    // Developers rotate: the first build has the cascade defect, the second developer fixes it.
    const submitted = events.filter(e => e.type === 'Submitted')
    assert.deepEqual(
      submitted.map(e => e.actor),
      [1, 2]
    )
    const firstResults = events.find(e => e.type === 'Test results')
    assert.match(
      firstResults.text,
      /FAIL A2 A tile merges only once per move · Step 3 · board\.0 expected \[4,4,0,0\] got \[8,0,0,0\]/
    )
    assert.match(firstResults.text, /H1\.1 verified and now binding/)
    const repair = done.tickets.find(t => t.title === 'Repair v1')
    assert.equal(repair.owner, 2)
    assert.match(
      repair.description,
      /^Fix these problems and keep every scenario passing\.\nA2 · A tile merges only once per move\n {2}Given board/
    )
    // The hidden test came from another model family than both developers.
    assert.equal(events.find(e => e.type === 'Test drafted').actor, 3)
    const triage = events.find(e => e.type === 'Triage')
    assert.equal(triage.verdict, 'drop')
    assert.equal(triage.observed, 6)
    assert.notEqual(triage.actor, 2)
    assert.notEqual(triage.actor, 3)
    // Every agent except the author votes once, then the build and its tests are approved.
    const decision = events.find(e => e.type === 'Decision')
    assert.equal(decision.yes, true)
    assert.deepEqual(decision.ballots.map(b => b.actor).sort(), [1, 3, 4, 5])
    const approved = events.find(e => e.type === 'Approved')
    assert.equal(approved.version, 2)
    const artifacts = path.join(load('storage').dir('projects', '1', 'artifacts', '1'))
    const regression = JSON.parse(fs.readFileSync(path.join(artifacts, 'regression.json'), 'utf8'))
    assert.deepEqual(
      regression.scenarios.map(s => s.id),
      ['A1', 'A2', 'A3.1', 'A3.2', 'A3.3', 'A3.4', 'A4', 'A5', 'A6', 'A7', 'H1.1', 'X1.1']
    )
    assert.deepEqual(regression.added, ['H1.1', 'X1.1'])
    const suite = fs.readFileSync(path.join(artifacts, 'acceptance.json'), 'utf8')
    assert.equal(checks.hash(suite), events.find(e => e.type === 'Tests approved').suiteHash)
    assert.ok(fs.existsSync(path.join(artifacts, 'README.md')))
    assert.equal(load('audit').audit(1).sessions.length, 1)
    const usage = done.sessions[0].usage
    assert.ok(usage.activities['Acceptance tests'] && usage.activities.Implementation && usage.activities.Voting)

    // The next session reuses the approved tests without asking and keeps the verified extra scenarios.
    builds = 0
    command('start', { session: 2 })
    const again = await wait(hub, r => !r.running && r.sessions.length === 2)
    const second = again.events.filter(e => e.session === 2)
    assert.equal(again.status, 'Ready for inspection', JSON.stringify(second.at(-1)))
    assert.ok(!second.some(e => e.type === 'Waiting for input'))
    assert.match(second.find(e => e.type === 'Testing').text, /Running 14 scenarios/)
  }
)
