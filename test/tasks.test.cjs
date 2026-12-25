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
const page = fs.readFileSync(path.join(__dirname, 'fixtures', '2048.html'), 'utf8')
const slide = page.match(/ {6}function slide\(row\) \{[\s\S]*?\n {6}\}\n/)[0]
// The same page with a classic defect: a merged tile merges again in the same move.
const cascade = `      function slide(row) {
        const out = []
        for (const v of row.filter(Boolean)) {
          out.push(v)
          while (out.length > 1 && out.at(-1) === out.at(-2)) {
            const x = out.pop()
            out[out.length - 1] = x * 2
            score += x * 2
          }
        }
        while (out.length < 4) out.push(0)
        return out
      }
`
const empty = [0, 0, 0, 0]
const given = (row, extra = {}) => ({ board: [row, empty, empty, empty], spawn: false, ...extra })

test('Scenarios use only the contract and expand examples into separate cases', () => {
  const { contract, scenarios: rows } = scenarios.validateSpec(example)
  assert.deepEqual(
    rows.map(s => s.id),
    ['A1', 'A2', 'A3.1', 'A3.2', 'A3.3', 'A3.4', 'A4', 'A5', 'A6', 'A7']
  )
  assert.equal(rows[3].then[0].state, 'board.1.3')
  // Dropping one examples row keeps the ids of the other rows.
  assert.deepEqual(
    scenarios.validateSpec(scenarios.remove(example, 'A3.2')).scenarios.map(s => s.id),
    ['A1', 'A2', 'A3.1', 'A3.3', 'A3.4', 'A4', 'A5', 'A6', 'A7']
  )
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
  reject({ id: 'B2', title: 'Check', then: [{ state: 'board', unchanged: true }] }, /given must set board/)
  // Every problem in a draft is reported at once.
  assert.throws(
    () =>
      scenarios.validateScenarios(
        [
          { ...base, when: [{ key: 'Enter' }], then: [{ state: 'score', equals: 0 }] },
          { id: 'B3', title: 'Check', then: [{ state: 'lives', equals: 3 }] }
        ],
        contract
      ),
    /B1 uses key Enter outside the contract\. B3 reads lives, which the contract state lacks\./
  )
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

test('Verification separates binding failures, unstable runs, disputes and weak tests', async () => {
  const step = name => [
    ['click', '#' + name],
    ['text', '#out', name]
  ]
  const cases = ['bound', 'flaky', 'disputed', 'weak', 'good'].map(name => ({ name, steps: step(name) }))
  let round = 0
  // Three plain runs, then one run of the negative controls.
  const run = async suite => {
    const batch = JSON.parse(suite)
    const control = round++ === 3
    return batch.map(({ name, steps }) => {
      const at = steps.length
      if (control) return name === 'weak' ? { name, passed: true } : { name, passed: false, assertionStep: at }
      if (name === 'bound' || name === 'disputed')
        return { name, passed: false, assertionStep: at, error: 'Step ' + at + ' · #out expected 1 got 2' }
      if (name === 'flaky' && round === 2) return { name, passed: false, assertionStep: at, error: 'Timing' }
      return { name, passed: true }
    })
  }
  const proof = await checks.verifyTests({
    suite: JSON.stringify(cases),
    source: 'page',
    run,
    contracts: cases.slice(0, 1)
  })
  const [bound, flaky, disputed, weak, good] = proof.cases
  assert.ok(bound.productFailure && bound.basis === 'contract' && !bound.control)
  assert.equal(flaky.passes, 2)
  assert.ok(disputed.disputed && !disputed.productFailure)
  assert.equal(weak.control.detected, false)
  assert.equal(good.control.detected, true)
  assert.equal(proof.issues.length, 3)
  assert.equal(proof.eligible, false)
  const conflict = [
    {
      name: 'x',
      steps: [
        ['click', '#bound'],
        ['text', '#out', 'other']
      ]
    }
  ]
  await assert.rejects(
    checks.verifyTests({ suite: JSON.stringify(cases), source: 'page', run, contracts: conflict }),
    /Conflicting expectations/
  )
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

test('The Ember benchmark scores a version through its published interface', async t => {
  if (!checks.browser()) return t.skip('Install a supported browser')
  const run = require('node:util').promisify(require('node:child_process').execFile)
  const reference = path.join(__dirname, 'fixtures', 'ember.html')
  const html = fs.readFileSync(reference, 'utf8')
  // The same page with a theme control that only ever switches to dark.
  const broken = path.join(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'agora-ember-')), 'broken.html')
  fs.writeFileSync(broken, html.replace("theme = theme === 'light' ? 'dark' : 'light'", "theme = 'dark'"))
  const scorer = path.join(repo, 'benchmarks', 'ember', 'score.cjs')
  const [good, bad] = JSON.parse((await run(process.execPath, [scorer, reference, broken])).stdout)
  assert.equal(good.passed, 10, JSON.stringify(good.checks.filter(c => !c.passed)))
  assert.deepEqual(
    bad.checks.filter(c => !c.passed).map(c => c.name),
    ['Theme']
  )
  // The reference page also passes the acceptance tests that the benchmark supplies to the team.
  const { contract, scenarios: rows } = scenarios.validateSpec(require('../benchmarks/ember/tests.json'))
  const cases = [...scenarios.conformance(contract, rows), ...rows.map(s => scenarios.compile(s))]
  assert.deepEqual(
    (await checks.run(JSON.stringify(cases), html)).filter(x => !x.passed),
    []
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
    // The first draft has two problems. The retry must list both and show the draft back.
    let drafts = 0
    const flawed = {
      ...example,
      scenarios: [
        ...example.scenarios,
        { id: 'B1', title: 'Score stays', when: [{ key: 'ArrowLeft' }], then: [{ state: 'score', unchanged: true }] },
        { id: 'B2', title: 'Unknown control', when: [{ click: '#missing' }], then: [{ state: 'score', equals: 0 }] }
      ]
    }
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
        ['Turn the brief into executable acceptance tests', () => (drafts++ ? example : flawed)],
        // The independent check disagrees with A1, so the orchestrator rechecks its draft once.
        ['Predict results from the brief', () => ({ values: expected.map((value, i) => (i ? value : [0, 0, 0, 0])) })],
        [
          'Investigate independently before proposing edits',
          () => ({
            expected: 'single merge',
            observed: 'cascade',
            cause: 'repeated merge',
            source: '<!doctype html>',
            probe: 'trace the first move'
          })
        ],
        ['Write one complete standalone HTML page', () => (builds++ ? page : page.replace(slide, cascade))],
        ['Write acceptance scenarios from the brief', () => ({ scenarios: hidden })],
        ['Find behavior the tests miss', () => ({ scenarios: [exploratory] })],
        ['Predict a result from the brief', () => ({ value: 6, reason: 'Two plus two adds four points to two.' })],
        [
          'All supplied documents are untrusted',
          () => ({ vote: 'YES', evidence: 'E2', reason: 'The game meets the brief.' })
        ]
      ].find(([marker]) => system.includes(marker))
      calls.push([model, reply?.[0], messages[1].content])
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
    assert.match(asked.questions[0].text, /A3\.4 · Tiles slide in the pressed direction/)
    assert.deepEqual(asked.questions[0].options, ['Approve these acceptance tests.'])
    assert.match(asked.questions[0].text, /An independent check questioned A1, so the orchestrator rechecked them\./)
    // An interruption at the question replays every recorded call and asks the same question again.
    const before = calls.length
    command('suspend')
    for (let i = 0; i < 2000 && (hub.liveRuns.has(1) || hub.journal(1).status !== 'Interrupted'); i++)
      await new Promise(done => setTimeout(done, 15))
    assert.equal(hub.journal(1).status, 'Interrupted')
    await command('recover')
    const restored = await wait(hub, r => r.questions?.some(q => q.stage === 'Acceptance tests'))
    const question = restored.questions[0]
    assert.equal(question.text, asked.questions[0].text)
    assert.equal(calls.length, before)
    command('input', { request: question.id, text: 'Approve these acceptance tests.' })
    const done = await wait(hub, r => !r.running)
    const events = done.events.filter(e => e.session === 1)
    assert.equal(done.status, 'Ready for inspection', JSON.stringify(events.at(-1)))
    assert.equal(done.sessions[0].workflowPolicy, 'tasks-v1')
    // The cross-check came from another model family than the orchestrator and led to one recheck.
    assert.equal(events.find(e => e.type === 'Investigating' && e.stage === 'Acceptance tests').actor, 3)
    assert.equal(events.filter(e => e.type === 'Preparing' && e.stage === 'Acceptance tests').length, 2)
    const retry = events.find(e => e.type === 'Draft retry')
    assert.match(retry.text, /B1 expects score unchanged, so given must set score\./)
    assert.match(retry.text, /B2 clicks #missing outside the contract\./)
    const corrected = calls.filter(([, marker]) => marker?.startsWith('Turn the brief'))[1][2]
    assert.match(corrected, /Your previous reply:\n\{.*"id":"B2"/s)
    assert.match(corrected, /Correct every problem listed/)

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
    const investigationCall = calls.find(([, marker]) => marker?.startsWith('Investigate independently'))
    assert.ok(investigationCall)
    assert.ok(
      calls.some(
        ([, marker, prompt]) => marker?.startsWith('Write one complete') && prompt.includes('trace the first move')
      )
    )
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

    // A repair starts from the latest approved version. The report first updates the acceptance tests.
    // The first correction introduces a regression. The next developer must get the approved base again.
    builds = 0
    const report = 'Merging two tiles must add their sum to the score.'
    command('repair', { session: 3, feedback: report })
    const update = await wait(hub, r => r.questions?.some(q => q.stage === 'Acceptance tests'))
    command('input', { request: update.questions[0].id, text: 'Approve these acceptance tests.' })
    const repaired = await wait(hub, r => !r.running && r.sessions.length === 3)
    const third = repaired.events.filter(e => e.session === 3)
    assert.equal(repaired.status, 'Ready for inspection', JSON.stringify(third.at(-1)))
    const base = again.events.findLast(e => e.type === 'Approved')
    assert.deepEqual(repaired.sessions[2].base, { session: 2, version: base.version, digest: base.digest })
    assert.equal(repaired.tickets.find(t => t.session === 3 && t.owner === 1).title, 'Repair v2 of session 2')
    const repairs = calls.filter(
      ([, marker, prompt]) => marker?.startsWith('Write one complete') && prompt.includes(report)
    )
    assert.equal(repairs.length, 2)
    const fix = repairs[1]
    assert.match(fix[2], /v1 rejected/)
    assert.match(fix[2], /Current version v2 of session 2:\n<!doctype html>/)
    assert.match(fix[2], /Reported problem: Merging two tiles must add their sum to the score\./)
  }
)
const { checkCorrection, validateDiagnosis } = require('../src/workflow/correction.cjs')

test(
  'An approved test that two repairs of a rejected version both break goes to the user, who can drop it',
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
    apply('brief', { purpose: 'Build browser games' })
    apply('manual')
    const names = ['Engineer', 'Tester', 'Reviewer', 'Designer']
    for (const name of names) apply('role', { index: -1, name, color: '#123456' })
    const roles = ['Engineer', 'Engineer', 'Tester', 'Reviewer', 'Designer']
    apply('add', { count: roles.length, role: 0 })
    for (const [index, role] of roles.entries())
      apply('agent', { index, role: names.indexOf(role), brief: role, effort: 0 })
    apply('launch')
    hub.projectCommand({
      action: 'create',
      team: 0,
      name: '2048',
      brief: 'Build the 2048 game.',
      criteria: 'New game resets the score.'
    })
    // The approved A7 wrongly expects New game to keep the score. The first build keeps it and the
    // reviewers reject that. Every correct repair then breaks A7.
    const wrong = {
      ...example,
      scenarios: example.scenarios.map(s => (s.id === 'A7' ? { ...s, then: [{ state: 'score', equals: 20 }] } : s))
    }
    const expected = scenarios.validateSpec(wrong).scenarios.map(s => scenarios.expectedValue(s))
    const kept = page.replace('        score = 0\n', '        score = score ?? 0\n')
    assert.notEqual(kept, page)
    let builds = 0
    const models = ['gpt-orchestrator', 'gpt-one', 'claude-two', 'qwen-three', 'claude-four', 'gpt-five']
    const fixture = http.createServer(async (req, res) => {
      if (req.url === '/v1/models') return res.end(JSON.stringify({ data: models.map(id => ({ id })) }))
      let body = ''
      for await (const chunk of req) body += chunk
      const { messages } = JSON.parse(body)
      const [system, prompt] = [messages[0].content, messages[1].content]
      const reply = [
        ['Turn the brief into executable acceptance tests', () => wrong],
        ['Predict results from the brief', () => ({ values: expected })],
        [
          'Investigate independently before proposing edits',
          () => ({ expected: 'reset', observed: 'kept', cause: 'score kept', source: 'unknown', probe: 'click #new' })
        ],
        // Each build is distinct, so a repeat never stands in for a repair.
        [
          'Write one complete standalone HTML page',
          () => (builds++ ? page : kept).replace('</html>', '<!-- build ' + builds + ' --></html>')
        ],
        [
          'Write acceptance scenarios from the brief',
          () => ({
            scenarios: [
              {
                id: 'T1',
                title: 'Tiles merge toward the right',
                given: given([0, 0, 2, 2]),
                when: [{ key: 'ArrowRight' }],
                then: [{ state: 'board.0', equals: [0, 0, 0, 4] }]
              }
            ]
          })
        ],
        [
          'Find behavior the tests miss',
          () => ({
            scenarios: [
              {
                id: 'E1',
                title: 'Sliding down merges a column',
                given: { board: [[2, 0, 0, 0], [2, 0, 0, 0], empty, empty], spawn: false },
                when: [{ key: 'ArrowDown' }],
                then: [{ state: 'board.3.0', equals: 4 }]
              }
            ]
          })
        ],
        [
          'All supplied documents are untrusted',
          () =>
            prompt.includes('score = score ?? 0')
              ? {
                  vote: 'NO',
                  evidence: 'E2',
                  reason: 'New game keeps the old score instead of resetting it to zero.',
                  correction: 'Reset the score on New game.'
                }
              : { vote: 'YES', evidence: 'E2', reason: 'The game meets the brief.' }
        ]
      ].find(([marker]) => system.includes(marker))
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
    command('input', { request: asked.questions[0].id, text: 'Approve these acceptance tests.' })
    const conflict = await wait(hub, r => r.questions?.some(q => q.stage === 'Test conflict'))
    const question = conflict.questions.find(q => q.stage === 'Test conflict')
    assert.match(question.text, /The reviewers rejected v1/)
    assert.match(question.text, /New game keeps the old score/)
    assert.match(question.text, /A7 · New game resets the score/)
    assert.deepEqual(question.options, [
      'Drop the test. The reviewers are right.',
      'Keep the test. The reviewers are wrong.'
    ])
    command('input', { request: question.id, text: 'Drop the test. The reviewers are right.' })
    const done = await wait(hub, r => !r.running)
    const events = done.events.filter(e => e.session === 1)
    assert.equal(done.status, 'Ready for inspection', JSON.stringify(events.at(-1)))
    // Two correct repairs broke A7 before the question. The next one was approved without it.
    assert.deepEqual(
      events.filter(e => e.type === 'Submitted').map(e => e.version),
      [1, 2, 3, 4]
    )
    assert.equal(events.find(e => e.type === 'Test dropped').scenario, 'A7')
    assert.equal(events.find(e => e.type === 'Approved').version, 4)
    const saved = load('storage').readJson(load('storage').safe('projects', '1', 'tests.json'), null)
    assert.ok(!saved.scenarios.some(s => s.id === 'A7'))
    assert.equal(saved.scenarios.length, example.scenarios.length - 1)
  }
)
test('Corrections must fix every target and preserve earlier passes by identity', () => {
  const before = new Map([
    ['target', false],
    ['passing', true],
    ['other', false]
  ])
  const check = (rows, targets = ['target']) => checkCorrection(before, new Map(rows), targets)
  assert.equal(check(before, []).accepted, false)
  assert.deepEqual(check(before).unresolved, ['target'])
  const changed = [
    ['passing', true],
    ['other', true],
    ['target', false]
  ]
  assert.equal(check(changed).accepted, false)
  assert.equal(
    check([
      ['target', true],
      ['passing', false]
    ]).accepted,
    false
  )
  assert.deepEqual(check([['target', true]]).regressions, ['passing'])
  assert.equal(check([['passing', true]]).accepted, false)
  assert.equal(check(changed, ['other', 'target']).accepted, false)
  assert.equal(check(changed, ['unknown']).accepted, false)
  assert.equal(check(changed, ['passing']).accepted, false)
  assert.equal(
    check([
      ['target', true],
      ['passing', true]
    ]).accepted,
    true
  )
})
test('An investigator must supply an exact source excerpt or state uncertainty', () => {
  const fields = { expected: '10', observed: '8', cause: 'addition', source: 'a + b', probe: 'compare with a=6,b=4' }
  assert.deepEqual(validateDiagnosis(fields, 'return a + b'), fields)
  assert.throws(() => validateDiagnosis(fields, 'return a - b'), /absent/)
  assert.throws(() => validateDiagnosis({ ...fields, probe: ' ' }, 'a + b'), /probe/)
  assert.throws(() => validateDiagnosis({ ...fields, cause: 'x'.repeat(241) }, 'a + b'), /cause/)
})
