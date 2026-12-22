const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path')
const { repo, installation } = require('./helpers.cjs')
const browser = require('../src/browser/review.cjs')
test('Exploration can target unused visible controls without prescribing their outcome', () => {
  const checks = require('../src/browser/checks.cjs')
  const previous = JSON.stringify([
    {
      name: 'Submit',
      steps: [
        ['click', '#submit'],
        ['text', '#status', 'Sent']
      ]
    }
  ])
  const button = { tag: 'button', visible: true, count: 1 }
  const observed = [
    { ...button, selector: '#submit' },
    { ...button, selector: '#more' },
    { ...button, selector: '#hidden', visible: false },
    { ...button, selector: '#ambiguous', count: 2 },
    { ...button, selector: 'button' },
    { ...button, selector: '#output', tag: 'p' }
  ]
  const choices = checks.untriedButtons(observed, previous)
  assert.deepEqual(choices, ['#more'])
  const focused = checks.stageTests(true, {}, choices).json_schema.schema.properties.cases.items.properties
  assert.deepEqual(focused.actions.items.properties.selector.enum, choices)
  assert.equal(focused.actions.minItems, 1)
  assert.equal(focused.actions.maxItems, 1)
  assert.ok(focused.assertion.anyOf.some(a => a.properties.kind.const === 'attr'))
  assert.equal(checks.stageTests(true, {}).json_schema.schema.properties.cases.items.properties.actions.maxItems, 12)
})
test('A stage with known initial state constrains fresh actions and compiles typed fixtures', () => {
  const checks = require('../src/browser/checks.cjs')
  const contract = { fixture: { values: 3, total: 'number' }, fixtureBefore: ['key', 'swipe'] }
  const schema = checks.stageTests(false, contract).json_schema.schema.properties.cases
  assert.equal(schema.maxItems, 2)
  const [configured, fresh] = schema.items.anyOf.map(x => x.properties)
  assert.equal(configured.actions.maxItems, 1)
  assert.equal(fresh.actions.maxItems, 1)
  const explore = checks.stageTests(true, contract).json_schema.schema.properties.cases
  assert.equal(explore.maxItems, 1)
  assert.ok(explore.items.anyOf[0].properties.actions.maxItems > 1)
  assert.deepEqual(fresh.actions.items.properties.kind.enum, ['click', 'input'])
  assert.equal(fresh.fixture.type, 'null')
  assert.equal(configured.actions.minItems, 1)
  const entries = configured.fixture.properties.values.properties.entries
  assert.equal(entries.maxItems, 3)
  assert.equal(entries.items.properties.index.maximum, 2)
  assert.equal(configured.fixture.properties.total.type, 'number')
  assert.ok(!configured.actions.items.properties.kind.enum.includes('fixture'))
  const first = {
    name: 'Start',
    fixture: null,
    actions: [],
    assertion: { kind: 'text', selector: '#total', expected: '0' }
  }
  const fixture = { values: [3, 5, 1], total: 2 }
  const action = { kind: 'key', selector: 'body', value: 'Enter' }
  const enter = {
    ...first,
    name: 'Submit',
    fixture,
    actions: [action],
    assertion: { ...first.assertion, expected: '11' }
  }
  const compile = (...cases) => checks.compile(JSON.stringify({ cases }), [], contract.fixture)
  const indexed = entries => ({ ...enter, fixture: { values: { entries }, total: 2 } })
  const sparse = indexed([
    { index: 2, value: 6 },
    { index: 0, value: 3 }
  ])
  assert.deepEqual(compile(sparse), compile({ ...enter, fixture: { values: [3, 0, 6], total: 2 } }))
  assert.deepEqual(compile(indexed([])), compile({ ...enter, fixture: { values: [0, 0, 0], total: 2 } }))
  for (const invalid of [
    [{ index: 3, value: 1 }],
    [{ index: -1, value: 1 }],
    [{ index: 0, value: 'bad' }],
    [
      { index: 0, value: 1 },
      { index: 0, value: 2 }
    ]
  ])
    assert.throws(() => compile(indexed(invalid)), /unique indices/)
  const suite = compile(first, enter)
  assert.deepEqual(suite[0].steps, [['text', '#total', '0']])
  assert.deepEqual(suite[1].steps, [
    ['fixture', 'body', JSON.stringify(fixture)],
    ['key', 'body', 'Enter'],
    ['text', '#total', '11']
  ])
  checks.validateFixtures(suite, contract.fixture, contract.fixtureBefore)
  assert.throws(
    () => checks.validateFixtures(compile({ ...enter, fixture: null }), contract.fixture, contract.fixtureBefore),
    /deterministic fixture/
  )
  assert.throws(
    () => checks.validateFixtures(compile({ ...enter, fixture: { values: [3], total: 2 } }), contract.fixture),
    /matching/
  )
  assert.throws(() => compile({ ...enter, actions: [] }), /followed by/)
  const legacy = {
    ...enter,
    fixture: null,
    actions: [{ kind: 'fixture', selector: 'body', value: JSON.stringify(fixture) }, action]
  }
  assert.deepEqual(compile(legacy), [suite[1]])
  assert.throws(() => compile({ ...legacy, fixture }), /one initial fixture/)
  assert.ok(
    checks
      .stageTests(false)
      .json_schema.schema.properties.cases.items.properties.actions.items.properties.kind.enum.includes('fixture')
  )
})

test('Workspace preferences tolerate blocked writes and do not restore deleted layout data', () => {
  const page = fs.readFileSync(path.join(repo, 'web', 'workspace.html'), 'utf8')
  const source = page.slice(
    page.indexOf('const prefs = (() =>'),
    page.indexOf('})()', page.indexOf('const prefs = (() =>')) + 4
  )
  const window = {
    localStorage: {
      getItem: () => 'saved',
      setItem() {
        throw Error('Quota exceeded')
      },
      removeItem() {
        throw Error('Read only')
      }
    }
  }
  const prefs = require('node:vm').runInNewContext(source + '; prefs', { window })
  assert.equal(prefs.getItem('layout'), 'saved')
  prefs.setItem('layout', 'moved')
  assert.equal(prefs.getItem('layout'), 'moved')
  prefs.removeItem('layout')
  assert.equal(prefs.getItem('layout'), null)
  Object.defineProperty(window, 'localStorage', {
    get() {
      throw Error('Disabled')
    }
  })
  assert.equal(prefs.getItem('theme'), null)
  prefs.setItem('theme', 'dark')
  assert.equal(prefs.getItem('theme'), 'dark')
})
test('A team below the simulation target retains live controls and a failed session cannot write late events', async t => {
  const { root, load } = installation(t)
  const hub = load('hub').createHub({ host: '127.0.0.1' })
  let admitted = true
  const people = [1, 2, 3].map(id => ({ id, role: 'Engineer', brief: 'Review the work' }))
  hub.teams.push({ id: 0, name: 'Alpha', status: 'live' })
  hub.engines.set(0, {
    people: () => people,
    channels: () => load('team/simulator').newMesh(),
    admitted: () => admitted,
    roleNames: () => ['Engineer'],
    policyRevision: () => 1,
    setVoting() {}
  })
  hub.projectCommand({
    action: 'create',
    team: 0,
    name: 'Example',
    brief: 'Show the counter on a page',
    criteria: 'Start at zero'
  })
  // Replace the worker only in the disposable installation. The hub and journal are real.
  load('develop')
  let worker
  t.mock.method(require.cache[path.join(root, 'src', 'workflow', 'develop.cjs')], 'exports', session => {
    const pending = Promise.withResolvers()
    worker = { ...session, ...pending }
    return pending.promise
  })
  const control = (op, details = {}) => hub.projectRuntime({ project: 1, op, model: 'fixture', session: 1, ...details })
  control('start')
  admitted = false
  assert.equal(control('pause').paused, true)
  const answer = worker.askUser(1, 'Which color?')
  control('input', { request: hub.journal(1).questions[0].id, text: 'Blue' })
  assert.equal(await answer, 'Blue')
  assert.equal(control('resume').paused, false)
  control('stop')
  assert.ok(worker.signal.aborted)
  worker.reject(worker.signal.reason)
  await new Promise(resolve => setImmediate(resolve))
  control('start')
  worker.reject(Error('One model failed'))
  await new Promise(resolve => setImmediate(resolve))
  assert.ok(worker.signal.aborted)
  const ended = hub.journal(1)
  assert.equal(ended.status, 'Stopped')
  worker.emit('Working', 'A late response')
  const files = worker.workspace.list()
  worker.workspace.publish(worker.emit('Source accepted', 'Late build', { version: 2 }))
  assert.deepEqual(worker.workspace.list(), files)
  assert.throws(() => worker.write('late.html', 'Late artifact'), { name: 'AbortError' })
  assert.deepEqual(hub.journal(1), ended)
})

test('The audit rejects a different test with the same label as a confirmed failure', t => {
  const { load } = installation(t)
  const storage = load('storage'),
    checks = load('checks'),
    { audit } = load('audit')
  const steps = [['text', 'output', '1']]
  const source = JSON.stringify([{ name: 'Result', steps }])
  const digest = checks.hash('fixture')
  const proof = {
    eligible: true,
    digest,
    suiteHash: checks.hash(source),
    issues: [],
    repetitions: 3,
    cases: [
      {
        name: 'Result',
        passes: 0,
        failures: ['Mismatch', 'Mismatch', 'Mismatch'],
        productFailure: true,
        basis: 'operator'
      }
    ]
  }
  const event = { session: 1, time: new Date().toISOString(), ticket: 2 }
  const question = {
    actor: 0,
    kind: 'direction',
    stage: 'Test · Result',
    owner: 1,
    request: 2,
    testKey: checks.caseKey(digest, steps)
  }
  const events = [
    { type: 'Submitted', version: 1, digest },
    { ...question, type: 'Waiting for input', text: 'Keep this check?' },
    { ...question, type: 'Input received', text: checks.keepTest },
    { ...question, type: 'Direction applied', to: 1, text: checks.keepTest },
    { type: 'Test verification', version: 1, source, proof }
  ].map((row, i) => ({ ...event, ...row, id: i + 1 }))
  const file = storage.artifact(1, 1, 1)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'fixture')
  const replay = () => {
    fs.writeFileSync(
      storage.journal(1),
      JSON.stringify({ actors: [{ id: 1 }], project: 1, sessions: [{ id: 1, start: event.time }], events })
    )
    return audit(1)
  }
  assert.doesNotThrow(replay)
  steps[0][2] = '2'
  events.at(-1).source = JSON.stringify([{ name: 'Result', steps }])
  proof.suiteHash = checks.hash(events.at(-1).source)
  assert.throws(replay, /Missing operator decision/)
})
test('Orchestrator chat sends a pending direction to its project and request without a second approval', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const panel =
    fs.readFileSync(path.join(repo, 'web', 'fragments', 'orchestrator.html'), 'utf8').split('</script>')[0] +
    '</script>'
  const source =
    `<main id="stageShell"></main><output id="posted"></output><script>
 const spaceId=0,selectedProject=0
 window.fetch=async (url,options)=>{
  if(options?.body){
   const data=JSON.parse(options.body)
   document.getElementById('posted').textContent=[url,data.op,data.project,data.request,data.text].join(' / ')
  }
  return {ok:true,json:async()=>({model:'fixture',rows:[{role:'assistant',text:${JSON.stringify('**Ready**. Use `answer`.\n\n- First\n- Second\n```js\nconst x = "<img src=x>";\n```')}}]})}
 }
 </script>` +
    panel +
    `<script>
 window.agoraUpdate({running:true,questions:[{id:37,kind:'direction',actor:0,text:'How should we continue?',options:['Proceed','Revise']}]},8,'Timer')
 document.getElementById('oAlert').click()
 // The test iframe disallows native form navigation. Dispatch the submit event locally.
 document.getElementById('oSend').onclick=e=>{
  e.preventDefault()
  e.currentTarget.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))
 }
 </script>`
  const [result] = await checks.run(
    JSON.stringify([
      {
        name: 'Direct reply',
        steps: [
          ['text', '#oFeed strong', 'Ready'],
          ['text', '#oFeed p code', 'answer'],
          ['count', '#oFeed li', 2],
          ['text', '#oFeed pre code', 'const x = "<img src=x>";'],
          ['count', '#oFeed img', 0],
          ['attr', '#oText', 'placeholder', 'Give the team your direction…'],
          ['count', '#oUpdate .answers button', 3],
          ['click', '#oUpdate .answers button:last-child'],
          ['attr', '#oText', 'placeholder', 'Write your own answer…'],
          ['input', '#oText', 'Preserve the clock.'],
          ['click', '#oSend'],
          ['text', '#posted', '/local / input / 8 / 37 / Preserve the clock.']
        ]
      }
    ]),
    source
  )
  assert.equal(result.passed, true, result.error)
})
test('Task cards display priority and sort both sources without changing scheduler state', () => {
  const page = fs.readFileSync(path.join(repo, 'web', 'workspace.html'), 'utf8')
  // Take the task-board helpers by their first and following declarations, independent of formatting.
  const start = page.search(/const priorityNames\s*=/),
    next = page.indexOf('function openLiveTicket(')
  assert(start > 0 && next > start)
  const src = page.slice(start, next)
  const jobs = [
    { id: 9, priority: 3 },
    { id: 6, priority: 0 },
    { id: 4, priority: 2 },
    { id: 1, priority: 2 },
    { id: 7, priority: 1 }
  ]
  const journalData = {
    sessions: [{ id: 1 }],
    events: [{ type: 'Assigned', ticket: 2, session: 1 }],
    tickets: [{ id: 2, title: 'Pilot', session: 1, status: 'Working' }]
  }
  const view = require('node:vm').runInNewContext(src + ';({openTasks,directoryCard,priorityLabel})', {
    state: { jobs, model: { t: { agents: [] } } },
    selectedProject: 0,
    journalData,
    esc: String,
    agent: String
  })
  const items = view.openTasks()
  assert.deepEqual(
    Array.from(items, t => t.id),
    [6, 7, 1, 2, 4, 9]
  )
  assert.deepEqual(
    jobs.map(t => t.id),
    [9, 6, 4, 1, 7]
  )
  assert.match(view.directoryCard(items[3]), /Default priority.*P2 Normal/)
  assert.match(view.priorityLabel(items[0]), /P0 Critical/)
  assert.match(view.priorityLabel(items[1]), /P1 High/)
  assert.match(view.priorityLabel(items[5]), /P3 Low/)
})
test('Test verification separates repeatability, product failures and bad controls', async () => {
  const checks = require('../src/browser/checks.cjs')
  const sample = {
    name: 'Result',
    steps: [
      ['click', '#go'],
      ['text', '#state', 'ready']
    ]
  }
  const suite = JSON.stringify([sample])
  async function attempt(pattern, contracts = [], reference) {
    let i = 0
    const run = async (s, html, signal, inspect, options) => {
      const passed = html === 'known' ? true : !!pattern[i++]
      return [
        {
          name: 'Result',
          passed,
          assertionStep: passed ? undefined : JSON.parse(s)[0].steps.length,
          error: passed ? undefined : 'Step ' + JSON.parse(s)[0].steps.length + ' · unexpected value'
        }
      ]
    }
    return checks.verifyTests({ suite, source: 'candidate', run, contracts, reference })
  }
  const ok = await attempt([1, 1, 1, 0])
  assert.ok(ok.eligible)
  assert.equal(ok.digest, checks.hash('candidate'))
  assert.equal(ok.suiteHash, checks.hash(suite))
  assert.equal((await attempt([1, 0, 1])).eligible, false)
  assert.equal((await attempt([1, 1, 1, 1])).eligible, false)
  assert.equal((await attempt([0, 0, 0])).eligible, false)
  const known = await attempt([0, 0, 0], [sample])
  assert.ok(known.eligible && known.cases[0].productFailure)
  // An unreferenced failure at the final assertion is a dispute, not a verdict.
  const failing = async () => [{ name: 'Result', passed: false, assertionStep: 2, error: 'Step 2 · unexpected value' }]
  const dispute = await attempt([0, 0, 0])
  assert.ok(!dispute.eligible && dispute.cases[0].disputed && !dispute.cases[0].productFailure)
  const confirmed = new Set([checks.caseKey(checks.hash('candidate'), sample.steps)])
  const upheld = await checks.verifyTests({ suite, source: 'candidate', upheld: confirmed, run: failing })
  assert.ok(upheld.eligible && upheld.cases[0].productFailure && upheld.cases[0].basis === 'operator')
  const setup = await checks.verifyTests({
    suite,
    source: 'candidate',
    run: async () => [{ name: 'Result', passed: false, error: 'Step 1 · Missing #go' }]
  })
  assert.ok(!setup.eligible && !setup.cases[0].disputed)
  const missing = async () => [{ name: 'Result', passed: false, error: 'Step 2 · Missing #state' }]
  const unobserved = await checks.verifyTests({ suite, source: 'candidate', run: missing })
  assert.ok(!unobserved.eligible && !unobserved.cases[0].disputed)
  const changed = await checks.verifyTests({ suite, source: 'candidate', upheld: confirmed, run: missing })
  assert.ok(!changed.eligible && !changed.cases[0].productFailure)
  // When the omitted action is what creates the asserted element, the control fails
  // on a missing target at its final step. That shows the action matters.
  const created = await checks.verifyTests({
    suite,
    source: 'candidate',
    run: async (s, html, signal, inspect, options) => {
      const steps = JSON.parse(s)[0].steps.length
      return options?.negativeControl
        ? [{ name: 'Result', passed: false, error: 'Step ' + steps + ' · Missing #state' }]
        : [{ name: 'Result', passed: true }]
    }
  })
  assert.ok(created.eligible && created.cases[0].control.detected, created.issues.join(' · '))
  // If no action was removed, a disappearing element indicates an unstable page.
  const unstable = await checks.verifyTests({
    suite: JSON.stringify([{ name: 'Initial state', steps: [['text', '#state', 'ready']] }]),
    source: 'candidate',
    run: async (s, html, signal, inspect, options) => [
      {
        name: 'Initial state',
        passed: !options.negativeControl,
        error: options.negativeControl ? 'Step 1 · Missing #state' : undefined
      }
    ]
  })
  assert.ok(!unstable.eligible && !unstable.cases[0].control.detected)
  const early = await checks.verifyTests({
    suite,
    source: 'candidate',
    run: async (s, html, signal, inspect, options) =>
      options?.negativeControl
        ? [{ name: 'Result', passed: false, error: 'Startup · Missing #state' }]
        : [{ name: 'Result', passed: true }]
  })
  assert.ok(!early.eligible && !early.cases[0].control.detected)
  const otherBuild = await checks.verifyTests({ suite, source: 'new build', upheld: confirmed, run: failing })
  assert.ok(!otherBuild.eligible && otherBuild.cases[0].disputed)
  const unrelated = {
    name: 'Result',
    steps: [
      ['click', '#go'],
      ['text', '#state', 'other']
    ]
  }
  const other = await checks.verifyTests({
    suite,
    source: 'candidate',
    upheld: new Set([checks.caseKey(checks.hash('candidate'), unrelated.steps)]),
    run: failing
  })
  assert.ok(!other.eligible)
  const mapped = await attempt([0, 0, 0], [], { source: 'known', cases: [sample] })
  assert.ok(mapped.eligible && mapped.cases[0].productFailure)
  await assert.rejects(
    attempt(
      [1, 1, 1, 0],
      [
        {
          name: 'Reference',
          steps: [
            ['click', '#go'],
            ['text', '#state', 'other']
          ]
        }
      ]
    ),
    /Conflicting/
  )
  await assert.rejects(checks.verifyTests({ suite, source: 'x', run: async () => [] }), /Missing/)
  // A contract case is not controlled again. Its author cannot edit it, so a build
  // that defeats its control must not reject the batch.
  let controlled = 0
  const frozen = await checks.verifyTests({
    suite,
    source: 'candidate',
    contracts: [sample],
    run: async (s, html, signal, inspect, options) => {
      if (options?.negativeControl) controlled++
      return [{ name: 'Result', passed: true }]
    }
  })
  assert.ok(frozen.eligible, frozen.issues.join(' · '))
  assert.equal(controlled, 0)
  assert.equal(frozen.cases[0].control, undefined)
  // Without the action, an earlier assertion can fail before the final one.
  const chained = {
    name: 'Result',
    steps: [
      ['click', '#go'],
      ['text', '#label', 'done'],
      ['text', '#state', 'ready']
    ]
  }
  const intermediate = await checks.verifyTests({
    suite: JSON.stringify([chained]),
    source: 'candidate',
    run: async (s, html, signal, inspect, options) =>
      options?.negativeControl
        ? [{ name: 'Result', passed: false, assertionStep: 1, error: 'Step 1 · unexpected value' }]
        : [{ name: 'Result', passed: true }]
  })
  assert.ok(intermediate.eligible && intermediate.cases[0].control.detected, intermediate.issues.join(' · '))
})
test('A browser test must detect missing behavior before its approval vote', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const source =
    '<button id="go" onclick="document.querySelector(\'output\').textContent=1">Add</button><button id="noop">No change</button><output>0</output>'
  const suite = JSON.stringify([
    { name: 'Initial', steps: [['text', 'output', '0']] },
    {
      name: 'Increment',
      steps: [
        ['click', '#go'],
        ['text', 'output', '1']
      ]
    },
    {
      name: 'Weak',
      steps: [
        ['click', '#noop'],
        ['text', 'output', '0']
      ]
    },
    {
      name: 'Invariant',
      steps: [
        ['remember', 'output', 'text'],
        ['click', '#noop'],
        ['unchanged', 'output', 'text']
      ]
    }
  ])
  const proof = await checks.verifyTests({ source, suite, run: checks.run })
  assert.equal(proof.eligible, false)
  assert.deepEqual(
    proof.cases.map(r => r.control.detected),
    [true, true, false, true]
  )
  assert.equal(proof.issues.length, 1)
  assert.match(proof.issues[0], /Weak still passed/)
  assert.ok(proof.issues[0].includes('Without ["click","#noop"], ["text","output","0"] still passed'))
  const rows = await checks.run(
    JSON.stringify([
      { name: 'Missing', steps: [['text', 'aside', '0']] },
      { name: 'Wrong value', steps: [['text', 'output', '1']] }
    ]),
    source
  )
  assert.deepEqual(
    rows.map(r => r.assertionStep),
    [undefined, 1]
  )
})
test('tester output is data and invalid executable cases fail closed', () => {
  const unit = { name: 'Boundary', clicks: ['#start'], assertion: 'text', selector: '#state', expected: 'ready' }
  assert.deepEqual(browser.compile(JSON.stringify(unit)).steps, [
    ['click', '#start'],
    ['text', '#state', 'ready']
  ])
  assert.throws(() => browser.compile(JSON.stringify({ ...unit, assertion: 'script' })))
  assert.throws(() => browser.compile(JSON.stringify({ ...unit, assertion: 'count', expected: 'NaN' })))
})
test('each voting seat receives an independent test execution', async () => {
  const suite = JSON.stringify([
    { name: 'One', steps: [['count', '#x', 1]] },
    { name: 'Two', steps: [['text', '#x', 'x']] }
  ])
  const actors = Array.from({ length: 21 }, (_, i) => ({ id: i + 1 }))
  const batches = []
  const results = await browser.recheck(
    actors,
    suite,
    'html',
    new AbortController().signal,
    async source => {
      const cases = JSON.parse(source)
      batches.push(cases.length)
      return cases.map(c => ({ name: c.name, passed: true }))
    },
    () => {}
  )
  assert.deepEqual(batches, [8, 8, 5])
  assert.equal(results.size, 21)
  assert.equal(results.get(2).name, 'Two')
  assert.equal(results.get(21).name, 'One')
})
test('workspace shares revisions, protects ballots and routes proposals without overwrites', t => {
  const { load } = installation(t)
  const tree = load('workspace').open(3)
  const e = { id: 7, session: 1, actor: 2, type: 'Design', text: 'Panel layout' }
  tree.publish(e)
  tree.publish({ id: 10, session: 1, actor: 4, type: 'Ballot', text: 'private' })
  const file = 'design.md'
  assert.equal(tree.read(file), e.text)
  assert.deepEqual(
    JSON.parse(tree.read('manifest.json')).map(x => x.name),
    [file]
  )
  assert.throws(() => tree.read('../journal.json'))
  assert.throws(() => tree.read('s1-e10-A4-ballot.md'))
  assert.throws(() => tree.publish({ ...e, text: 'Changed' }))
  assert.equal(tree.propose(5, file, 'Wider panel'), 2)
  assert.match(tree.context(2), /Wider panel/)
  assert.equal(tree.read(file), e.text)
  tree.publish({ ...e, id: 15, actor: 5, text: 'Second revision' })
  assert.equal(tree.read(file), 'Second revision')
  assert.equal(tree.revision(7), e.text)
  const files = load('workspace').projectFiles(3, { actors: [] })
  const versions = files.index().filter(f => f.path === 'workspace/design.md')
  assert.equal(versions.length, 2)
  assert.equal(versions[1].creator, 2)
  assert.equal(versions[1].owner, 5)
  assert.equal(files.read(versions[0].key), e.text)
  assert.equal(files.read(versions[1].key), 'Second revision')
})
test('HEAD marks the latest closed checkpoint across proposals and active work', () => {
  const { chainHead } = require('../src/storage/activity.cjs')
  const events = [
    { id: 1, type: 'Decision', yes: false },
    { id: 2, type: 'Feedback delivered' },
    { id: 3, type: 'Task revision' },
    { id: 4, type: 'Voting', expected: 21 }
  ]
  const state = chainHead(events, true)
  assert.equal(state.checkpoints.at(-1).id, 3)
  assert.equal(state.working, 'Voting · 0/21')
})

test('literal example selectors cannot pass as executable evidence', () => {
  assert.throws(
    () =>
      browser.compile(
        JSON.stringify({
          name: 'case',
          clicks: ['s1-e2-A0-objective.md:10'],
          assertion: 'text',
          selector: '#score',
          expected: '0'
        })
      ),
    /CSS selector/
  )
  assert.throws(
    () =>
      browser.compile(
        JSON.stringify({
          name: 'example',
          clicks: ['#selector-1'],
          assertion: 'text',
          selector: '#score',
          expected: '0'
        })
      ),
    /placeholder/
  )
})

test('contract and evidence validation reject impossible selectors', () => {
  assert.throws(
    () =>
      browser.compile(
        JSON.stringify({ name: 'unique', selector: '#board', clicks: [], assertion: 'count', expected: '42' })
      ),
    /unique ID/
  )
  assert.equal(browser.contract(['#board .cell', '#score', '#start']), '#board .cell, #score, #start')
  assert.throws(() => browser.contract(['#board', '#score', '#score']))
  const plan = browser.bindRequirements({ plan: 'Plan', tasks: [] }, 'First; Second')
  assert.match(plan.plan, /First; Second/)
})
test('project tree maps real files, keeps the journal private, and verifies snapshots', t => {
  const { root: dir, load } = installation(t)
  const workspace = load('workspace')
  workspace.open(1).publish({ type: 'Design', session: 1, id: 12, actor: 4, text: 'style' })
  const root = path.join(dir, 'data', 'projects', '1')
  fs.mkdirSync(path.join(root, 'src'))
  fs.writeFileSync(path.join(root, 'src', 'entry.js'), 'hello')
  fs.writeFileSync(path.join(root, 'journal.json'), 'secret')
  const view = workspace.projectFiles(1, { actors: [{ id: 4, role: 'Designer' }] })
  assert.deepEqual(
    view
      .index()
      .map(x => x.path)
      .sort(),
    ['src/entry.js', 'workspace/design.md']
  )
  const source = view.index().find(x => x.path === 'src/entry.js')
  assert.equal(view.read(source.key), 'hello')
  assert.throws(() => view.read('journal.json'))
  assert.throws(() => view.read('../journal.json'))
  fs.writeFileSync(path.join(root, 'src', 'entry.js'), 'modified')
  assert.throws(() => view.read(source.key), /changed/)
})
test('planner identifiers remain unique and the integration checklist survives compaction', () => {
  const fields = {
    container: 'board',
    itemClass: '.slot',
    value: 'points',
    theme: 'toggle',
    reset: 'toggle',
    status: 'info'
  }
  const selectors = browser.interfaceSelectors(fields)
  assert.equal(selectors.length, 6)
  assert.equal(selectors[1], '#board .slot')
  assert.equal(new Set(selectors).size, 6)
  assert.doesNotThrow(() => browser.contract(selectors))
})
test('separate markup, style and script assignments compose a standalone artifact', async () => {
  const authors = [],
    outputs = {
      body: '<body><main>Hello</main></body>',
      style: '<style>main{margin:0}</style>',
      script: '<script>void 0</script>'
    }
  const html = await browser.assemble({
    ask: async (...args) => outputs[args.at(-1).section],
    emit: (type, text, data) => {
      if (type === 'Contribution') authors.push(data.actor)
    },
    author: { id: 1 },
    designer: { id: 2 },
    plan: 'Hello',
    suite: '[]',
    design: '',
    parts: '',
    last: '',
    feedback: ''
  })
  assert.deepEqual(authors, [1, 2, 1])
  assert.ok(html.includes('<style>main{margin:0}</style>'))
  assert.ok(html.includes('<body><main>Hello</main><script>void 0</script></body>'))
})
test('resume requires complete matching votes, team, scope and prior assignment', () => {
  const actors = [1, 2, 3].map(id => ({ id }))
  const task = { owner: 2, title: 'Form', work: 'Validate input' }
  const old = { id: 1, objective: 'Build a form', distributed: true, assignments: actors, mesh: { groups: [] } }
  const decision = (id, question) => ({
    id,
    type: 'Decision',
    question,
    session: 1,
    yes: true,
    ballots: actors.map(a => ({ actor: a.id, yes: true }))
  })
  const r = {
    sessions: [old, { ...old, id: 2 }],
    tickets: [{ session: 1, ...task, description: task.work }],
    events: [
      {
        type: 'Proposal',
        actor: 1,
        id: 1,
        session: 1,
        text: JSON.stringify({
          tasks: [task],
          selectors: ['#list', '#list .field', '#count', '#reset', '#theme', '#status']
        })
      },
      decision(2, 'Is this division of work suitable for starting the project?'),
      decision(3, 'Is the scope of Form appropriate for this component? Other components are separate.'),
      { type: 'Stopped', session: 1 }
    ]
  }
  const resume = () => browser.approvedScope(r, r.sessions[1], actors)
  assert.deepEqual(resume().decisions, [2, 3])
  assert.equal(browser.approvedScope(r, { ...old, id: 2, objective: 'Different' }, actors), undefined)
  assert.equal(browser.approvedScope(r, { ...old, id: 2, assignments: [] }, actors), undefined)
  r.events[2].ballots.pop()
  assert.equal(resume(), undefined)
})
test('state comparisons require a matching observation before action', () => {
  const c = browser.compile(
    JSON.stringify({
      name: 'control',
      clicks: ['#switch'],
      selector: '#value',
      assertion: 'text',
      expected: 'unchanged'
    })
  )
  assert.deepEqual(c.steps, [
    ['remember', '#value', 'text'],
    ['click', '#switch'],
    ['unchanged', '#value', 'text']
  ])
  assert.throws(
    () => require('../src/browser/checks.cjs').parse(JSON.stringify([{ name: c.name, steps: c.steps.slice(1) }])),
    /baseline/
  )
})
test('ordinary plans do not require grid metadata', () => {
  const plan = browser.generalPlan([{ id: 1 }, { id: 2 }]).json_schema.schema
  assert.ok(!plan.required.includes('interface'))
  assert.equal(plan.properties.tasks.minItems, 1)
})
test('grid checks never grant a handoff on a partial pass', async () => {
  const source = '<html><body></body></html>'
  const result = await browser.validateModules(source, new AbortController().signal, async tests =>
    JSON.parse(tests).map((t, i) => ({ name: t.name, passed: i === 0 }))
  )
  assert.equal(result.filter(x => x.passed).length, 1)
  assert.equal(result.length, 6)
})
test('section extraction prevents nested page scripts in the markup section', () => {
  assert.equal(
    browser.extractSection('<html><body><main>Title</main><script>ignored()</script></body></html>', 'body'),
    '<main>Title</main>'
  )
  assert.equal(browser.extractSection('<html><head><style>body{}</style></head></html>', 'body'), '')
})
test('implementation routing keeps every private ballot and review on the original model', () => {
  const route = require('../src/workflow/develop.cjs').selectRuntime
  const session = { implementation: { model: 'coder' }, assignments: [{ actor: 1, model: 'small' }] }
  for (const type of ['Implementation', 'Contribution', 'Acceptance scenarios']) {
    assert.equal(route(session, 1, false, type).model, 'coder')
    assert.equal(route(session, 1, true, type).model, 'small')
  }
  for (const type of ['Proposal', 'Design', 'Review', undefined])
    assert.equal(route(session, 1, false, type).model, 'small')
  const { eventModel } = require('../src/workflow/develop.cjs')
  for (const type of ['Read-back', 'Read-back result', 'Preparing', 'Queued', 'Generating', 'Draft retry'])
    assert.equal(
      eventModel(session, { actor: 1, type, stage: 'Smoke tests', workType: 'Acceptance scenarios' }),
      'coder'
    )
  for (const type of ['Invalid tests', 'Test verification', 'Submitted', 'Invalid patch'])
    assert.equal(eventModel(session, { actor: 1, type }), 'coder')
  for (const type of ['Ballot', 'Initial ballot', 'Assessment', 'Review'])
    assert.equal(eventModel(session, { actor: 1, type, stage: 'Implementation' }), 'small')
  delete session.implementation
  assert.equal(eventModel(session, { actor: 1, type: 'Invalid tests' }), 'small')
  assert.equal(route(session, 1, false, 'Implementation').model, 'small')
})

test('proposals compare real revisions and distinguish planning from source', () => {
  const { changeSet, codeSubmission } = require('../src/workflow/develop.cjs')
  assert.equal(codeSubmission('This implements everything in the plan.'), false)
  assert.equal(codeSubmission('function useful(){return true}'), true)
  const [f] = changeSet('Correct output', 'Check changed line', [
    { path: 'new', base: 'old', before: 'one\ntwo\nthree', after: 'one\nsecond\nthree' }
  ]).files
  assert.equal(f.status, 'Modified')
  assert.match(f.diff, /-two\n\+second/)
  assert.equal(f.added, 1)
  assert.equal(f.removed, 1)
  assert.throws(() => changeSet('', 'missing'))
  assert.deepEqual(changeSet('Open ticket', 'Plan').files, [])
})

test('history binds instructions, proposals and ordered activity to a verifiable head', () => {
  const { ledger, verify } = require('../src/storage/storage.cjs')
  const p = { id: 4, name: 'Sample', brief: 'Build', team: 2 }
  const r = { events: [{ id: 1, type: 'Voting', proposal: { summary: 'Design' } }] }
  const chain = ledger(p, r)
  const head = chain.head
  assert.equal(chain.blocks[0].details.brief, p.brief)
  assert.equal(verify(JSON.parse(JSON.stringify(chain))), head)
  r.events.push({ id: 2, type: 'Ballot', reason: 'private' }, { id: 3, type: 'Decision', yes: true })
  ledger(p, r, false)
  assert.equal(chain.blocks[2].previous, head)
  assert.equal(chain.blocks.length, 3)
  assert.ok(!JSON.stringify(chain).includes('private'))
  assert.throws(() => verify(chain, head))
  const changed = structuredClone(r)
  changed.events[0].proposal.summary = 'Other'
  assert.throws(() => ledger(p, changed))
  chain.blocks.splice(1, 1)
  assert.throws(() => verify(chain))
})

test('mid-project clarification accepts variable suggestions and custom answers', async () => {
  const r = { events: [] }
  const q = require('../src/storage/activity.cjs').inputQueue(new AbortController().signal, () => {}, r)
  for (const options of [[], ['A', 'B'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D']]) {
    const pending = q.ask(3, ['Which layout?', ...options].join(' | '))
    assert.deepEqual(r.questions[0].options, options)
    q.answer(r.questions[0].id, 'My preference')
    assert.equal(await pending, 'My preference')
    assert.equal(r.questions.length, 0)
  }
})

test('pilot suites require a final assertion distinct from actions', () => {
  const { compile, format } = require('../src/browser/checks.cjs')
  assert(format.json_schema.schema.properties.cases.items.required.includes('assertion'))
  const run = obj => compile(JSON.stringify({ cases: [obj] }))
  const c = {
    name: 'Reset score',
    actions: [
      { kind: 'key', selector: 'body', value: 'ArrowRight' },
      { kind: 'click', selector: '#reset', value: '' }
    ]
  }
  for (const assertion of [
    null,
    {},
    undefined,
    { kind: 'click', selector: 'body', expected: '1' },
    { kind: 'count', selector: 'body', expected: '12abc' }
  ])
    assert.throws(() => run({ ...c, assertion }))
  assert.deepEqual(run({ ...c, assertion: { kind: 'text', selector: '#score', expected: '0' } })[0].steps, [
    ['key', 'body', 'ArrowRight'],
    ['click', '#reset'],
    ['text', '#score', '0']
  ])
})

test('multiple errors in one case count once and independent failures still block', () => {
  const { failedCases } = require('../src/browser/checks.cjs')
  const pass = { name: 'test', passed: true },
    a = { name: 'test', passed: false, error: 'x' },
    b = { ...a, error: 'y' }
  assert.deepEqual(failedCases([a, pass], [b, pass, a, pass]), [a])
  assert.deepEqual(failedCases([pass, pass], [b, a]), [b, a])
})

test('utilization uses elapsed time, unions parallel work, and separates queue and pause', () => {
  let time = 0
  const meter = require('../src/storage/activity.cjs').utilization([0, 1, 2], () => time)
  const leave = meter.begin('queue')
  time = 10
  leave()
  const a = meter.begin('model', 1)
  time = 20
  const b = meter.begin('model', 2)
  time = 30
  meter.pause(true)
  time = 50
  meter.pause(false)
  time = 60
  a()
  b()
  time = 70
  const stop = meter.begin('browser')
  time = 90
  stop()
  time = 100
  const u = meter.summary()
  assert.deepEqual(
    [u.activeMs, u.runPercent, u.teamPercent, u.queueAgentMs, u.pausedMs, u.waitingMs],
    [50, 50, 16.7, 10, 20, 30]
  )
  assert.deepEqual(
    u.agents.map(a => a.modelMs),
    [0, 30, 20]
  )
})
test('pause retains work until resume and abort releases every waiter', async () => {
  const c = new AbortController(),
    g = require('../src/storage/activity.cjs').pauseGate(c.signal)
  g.pause()
  let advanced = 0
  const tasks = [1, 2].map(async () => {
    await g.wait()
    advanced++
  })
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(advanced, 0)
  g.resume()
  await Promise.all(tasks)
  assert.equal(advanced, 2)
  g.pause()
  const pending = g.wait()
  c.abort()
  await assert.rejects(pending)
})

test('only a single complete document can be extracted from a model response', () => {
  const { submittedDocument } = require('../src/workflow/develop.cjs')
  const html = '<!doctype html>\n<html><body>ok</body></html>'
  assert.equal(submittedDocument('Notes\n```html\n' + html + '\n```\nNotes'), html)
  assert.equal(submittedDocument(html + html), html + html)
  assert.equal(submittedDocument('<html>'), '<html>')
})

test('interruption advances the ledger once and retains incomplete votes', () => {
  const { interrupt } = require('../src/storage/recovery.cjs')
  const storage = require('../src/storage/storage.cjs'),
    p = { id: 7, name: 'Sample', team: 0 }
  const r = {
    running: true,
    paused: true,
    questions: [{}],
    actors: [{ id: 1 }],
    sessions: [{ id: 1 }],
    events: [{ id: 1, session: 1, type: 'Voting', question: 'Proceed?', text: 'Proceed?' }],
    tickets: [{ session: 1, status: 'Working' }]
  }
  const old = storage.ledger(p, r).head
  assert.ok(interrupt(p, r))
  assert.equal(r.tickets[0].status, 'Blocked')
  assert.equal(r.status, 'Interrupted')
  assert.equal(r.paused, false)
  assert.notEqual(storage.ledger(p, r).head, old)
  assert.equal(interrupt(p, r), false)
  assert.deepEqual(
    r.events.map(e => e.type),
    ['Voting', 'Interrupted']
  )
})

test('a scoped helper must return the expected value in the isolated browser', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a browser for the isolated execution checks.')
  const { checkComponent } = require('../src/workflow/plan.cjs')
  const task = { fn: 'sizeOf', signature: 'sizeOf(values)', exampleArgs: '[[1,2]]', expected: '2' }
  await checkComponent(task, 'function sizeOf(values){return values.length}', checks.run)
  await assert.rejects(
    checkComponent(task, 'function sizeOf(values){return missing.length}', checks.run),
    /ReferenceError/
  )
  await assert.rejects(checkComponent(task, 'function sizeOf(values){return 0}', checks.run), /Returned 0/)
})

test('team guidance follows assigned identities and overrides duplicate project advice', () => {
  const { teamSkills } = require('../src/team/assignments.cjs'),
    { guidance } = require('../src/workflow/plan.cjs')
  const doc = {
    name: 'Check.md',
    kind: 'skill',
    targets: { agents: [], groups: [5], roles: [] },
    versions: [{ text: 'recheck state' }]
  }
  const view = {
    people: [{ id: 1 }, { id: 2 }],
    groups: [{ id: 5, members: [2] }],
    docs: [doc, { ...doc, name: 'past', archived: true }]
  }
  const team = teamSkills(view)
  assert.equal(guidance(1, team), '')
  assert.equal(guidance(2, team, [], true), 'READ_FILE skill.Check.md')
  assert.equal(guidance(2, team, [{ agents: [2], name: 'check', guide: 'duplicate' }]), 'Check.md — recheck state')
  assert.equal(guidance(2, team).includes('past'), false)
})

test('new action checks must inspect more than the presence of a fixed ID', () => {
  const { compile } = require('../src/browser/checks.cjs')
  const suite = selector =>
    JSON.stringify({
      cases: [
        {
          name: 'Visible state',
          actions: [{ kind: 'click', selector: '#toggle', value: '' }],
          assertion: { kind: 'count', selector, expected: '1' }
        }
      ]
    })
  assert.equal(compile(suite('#score'), [{ selector: '#score', count: 0 }]).length, 1)
  assert.throws(() => compile(suite('#score'), [{ selector: '#score', count: 1 }]), /single ID/)
  assert.equal(compile(suite('#panel.active')).length, 1)
})

test('a visible element cannot mask a startup or interaction exception on a revision', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const steps = [['count', '#score', 1]]
  const suite = JSON.stringify([
    { name: 'initial', steps },
    { name: 'interaction', steps: [['click', '#score'], ...steps] }
  ])
  const html = '<button id="score" onclick="missingMove()">0</button>'
  const result = await checks.run(suite, html)
  assert.deepEqual(
    result.map(r => r.passed),
    [true, false]
  )
  assert.match(result[1].error, /missingMove/)
  const broken = await checks.run(suite, html + '<script>addEventListener("load",()=>missingSetup())</script>')
  assert(broken.every(r => !r.passed && /missingSetup/.test(r.error)))
})

test('repair progress requires a strict gain without any lost checks', () => {
  const { compare, outcomes } = require('../src/browser/checks.cjs')
  const suite = (...flags) => flags.map((passed, i) => ({ name: 'Case ' + i, passed }))
  const base = suite(true, false, false)
  assert.deepEqual(compare(base, suite(true, true, false)), { fixed: ['Case 1'], regressed: [], improved: true })
  assert.deepEqual(compare(base, suite(false, true, true)), {
    fixed: ['Case 1', 'Case 2'],
    regressed: ['Case 0'],
    improved: false
  })
  assert(!compare(base, base).improved)
  assert.throws(() => compare(base, suite(true, true)), /changed/)
  assert.throws(() => outcomes(base, [{ name: 'unassigned', passed: true }]), /assigned/)
  const conflict = outcomes(suite(true, true, true), suite(true, true, true).concat(suite(false, true, true)))
  assert.equal(compare(base, conflict).improved, false)
})
test('QA can distinguish visibility from presence and cannot bypass checks with step arrays', () => {
  const { compile, parse } = require('../src/browser/checks.cjs')
  const observed = [{ selector: '#panel', visible: false, count: 1 }]
  const proposal = (kind, expected) =>
    JSON.stringify({
      cases: [
        {
          name: 'Dismiss',
          actions: [{ kind: 'click', selector: '#reset', value: '' }],
          assertion: { kind, selector: '#panel', expected }
        }
      ]
    })
  assert.deepEqual(compile(proposal('visible', 'false'), observed)[0].steps.at(-1), ['visible', '#panel', false])
  assert.throws(() => compile(proposal('visible', 'no'), observed))
  for (const want of [0, 1]) {
    const raw = JSON.stringify([
      {
        name: 'Dismiss',
        steps: [
          ['click', '#reset'],
          ['count', '#panel', want]
        ]
      }
    ])
    assert.throws(() => compile(raw, observed), /single ID/)
    assert.throws(() => compile(proposal('count', String(want)), observed), /single ID/)
    assert.equal(parse(raw).length, 1)
  }
})
test('visible checks verify a state transition, including ancestor opacity', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const html =
    '<button onclick="document.querySelector(\'div\').style.opacity=0">Hide</button><div><span id="notice">Notice</span></div>'
  const suite = JSON.stringify([
    {
      name: 'Notice',
      steps: [
        ['visible', '#notice', true],
        ['click', 'button'],
        ['visible', '#notice', false],
        ['count', '#notice', 1]
      ]
    }
  ])
  const wrong = {
    name: 'Trace',
    steps: [
      ['click', 'button'],
      ['visible', '#notice', true]
    ]
  }
  const [r, failed] = await checks.run(JSON.stringify([...JSON.parse(suite), wrong]), html)
  assert(r.passed, r.error)
  assert.equal(failed.passed, false)
  assert.match(failed.error, /load true -> click button false/)
})

test('Tideglass verifies both viewport sizes in the selected browser', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const verify = require('../benchmarks/tideglass/verify.cjs')
  const read = name => fs.readFileSync(path.join(repo, 'benchmarks', 'tideglass', 'fixtures', name), 'utf8')
  const html = read('bench-game.html').replace(
    '<script src="bench-engine.js"></script>',
    () => '<script>' + read('bench-engine.js') + '</script>'
  )
  assert.deepEqual(await verify(html, read), ['1280,850', '390,844'])
})

test('Model suggestions keep QA optional and cannot start offline downloads on a narrow screen', async t => {
  const checks = require('../src/browser/checks.cjs')
  if (!checks.browser()) return t.skip('Install a supported browser')
  const catalog = require('../src/models/public-models.cjs')
    .list()
    .map(m => ({ ...m, offline: true, installed: false, loaded: false }))
  const css = fs.readFileSync(path.join(repo, 'web/team-hub.html'), 'utf8').match(/<style>[\s\S]*?<\/style>/)[0]
  const fragment = fs.readFileSync(path.join(repo, 'web/fragments/smoke.html'), 'utf8')
  const shell =
    css +
    '<body class="dark"><section class="box" id="publicList"></section>' +
    fragment +
    '<script>const esc=String; const api=async()=>' +
    JSON.stringify(catalog) +
    ';publicCatalog().then(()=>document.body.dataset.fit=String(document.documentElement.scrollWidth<=innerWidth))</script>'
  const suite = JSON.stringify([
    {
      name: 'Offline',
      steps: [
        ['count', '#publicList > .row', 3],
        ['count', 'details button:disabled', 2],
        ['count', 'details[open]', 0],
        ['count', '#publicList a', 0],
        ['attr', 'body', 'data-fit', 'true'],
        ['click', 'summary'],
        ['visible', '[data-public="r1qa7"]', true]
      ]
    }
  ])
  const [result] = await checks.run(suite, shell, undefined, false, { viewport: [360, 780] })
  assert(result.passed, result.error)
})
