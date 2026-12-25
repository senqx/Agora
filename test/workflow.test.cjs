const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path')
// The hub, workspace files, activity records and browser checks shared by every session.
const { repo, installation } = require('./helpers.cjs')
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
  load('tasks')
  let worker
  t.mock.method(require.cache[path.join(root, 'src', 'workflow', 'tasks.cjs')], 'exports', session => {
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
test('A team-written test must detect missing behavior before it becomes binding', async t => {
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
    }
  ])
  const proof = await checks.verifyTests({ source, suite, run: checks.run })
  assert.equal(proof.eligible, false)
  assert.deepEqual(
    proof.cases.map(r => r.control.detected),
    [true, true, false]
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
test('A reply picks an option by its number or opening words and keeps any other text', async () => {
  const r = { events: [] }
  const q = require('../src/storage/activity.cjs').inputQueue(new AbortController().signal, () => {}, r)
  const options = ['Drop the test. The reviewers are right.', 'Keep the test. The reviewers are wrong.']
  for (const [typed, answer] of [
    ['2', options[1]],
    ['drop', options[0]],
    ['Keep the test', options[1]],
    ['Keep the test. The reviewers are wrong.', options[1]],
    ['3', '3'],
    ['Keep A10.4 but fix its angle', 'Keep A10.4 but fix its angle']
  ]) {
    const pending = q.ask(0, 'Which one is right?', { kind: 'direction', stage: 'Test conflict', options })
    assert.deepEqual(q.reply(r.questions[0].id, typed), { ok: true, answer })
    assert.equal(await pending, answer)
  }
  // Recovery replays the recorded answer unchanged.
  const pending = q.ask(0, 'Approve?', { kind: 'direction', stage: 'Acceptance tests', options: ['Approve.'] })
  q.answer(r.questions[0].id, 'approve')
  assert.equal(await pending, 'approve')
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
  const [result] = await checks.run(suite, shell, undefined, { viewport: [360, 780] })
  assert(result.passed, result.error)
})
