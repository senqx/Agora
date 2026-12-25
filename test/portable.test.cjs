'use strict'
const test = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http')
const { spawn, execFile } = require('node:child_process'),
  run = require('node:util').promisify(execFile)
const { repo, installation } = require('./helpers.cjs')
const wait = ms => new Promise(r => setTimeout(r, ms))
// Browser launches can take longer than the old 30-second poll loop on a cold runner.
async function waitForJournal(read, untilInput = false, signal = AbortSignal.timeout(90000)) {
  let journal
  while (!signal.aborted) {
    // A read cut off by the deadline must still report the last stage seen.
    try {
      journal = await read(signal)
    } catch (e) {
      if (!signal.aborted) throw e
      break
    }
    if (!journal.running || (untilInput && journal.questions?.length)) return journal
    await wait(150)
  }
  assert.fail('Timed out waiting for project. Last event was ' + (journal?.events.at(-1)?.type || 'unavailable'))
}
test('Journal polling waits through browser work and reports the last stage on timeout', async () => {
  const testing = { running: true, events: [{ type: 'Testing' }] }
  const states = [testing, { running: false, status: 'Blocked' }]
  assert.equal((await waitForJournal(() => states.shift())).status, 'Blocked')
  const stop = new AbortController()
  await assert.rejects(
    waitForJournal(
      () => {
        stop.abort()
        return testing
      },
      false,
      stop.signal
    ),
    /Last event was Testing/
  )
})
function fixtureEnv(port) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^AGORA_/i.test(k)))
  env.AGORA_PORT = String(port)
  if (process.env.AGORA_BROWSER) env.AGORA_BROWSER = process.env.AGORA_BROWSER
  return env
}
async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  return server.address().port
}
test('CLI help and the published reference agree on every command and alias', async () => {
  const help = async (...args) =>
    JSON.parse((await run(process.execPath, ['agora.cjs', ...args], { cwd: repo, windowsHide: true })).stdout)
  const { commands, version } = await help('--help', '--json')
  assert.equal(version, require('../package.json').version)
  const doc = fs.readFileSync(path.join(repo, 'docs', 'cli.md'), 'utf8').replaceAll('\\|', '|')
  const unique = new Set()
  for (const item of commands) {
    const row =
      '| `' +
      item.usage +
      '` | ' +
      item.description +
      (item.aliases.length ? ' Alias `' + item.aliases[0] + '`.' : '') +
      ' |'
    assert(doc.includes(row), 'Refresh docs/cli.md for ' + item.name)
    for (const name of [item.name, ...item.aliases]) {
      assert(!unique.has(name))
      unique.add(name)
    }
  }
  assert.equal(commands.length, doc.split('\n').filter(s => s.startsWith('| `')).length)
  assert.deepEqual((await help('help', 'save-activity', '--json')).commands, [commands.find(x => x.name === 'export')])
})
test('Dispute counts separate independent evidence, ratified proposals, user directions and open cases', () => {
  const { disputeReport } = require('../src/cli/cli.cjs')
  const { summary } = require('../src/voting/voting.cjs')
  const events = ['checks', 'evidence', 'team', 'operator', null].flatMap((source, i) => {
    const sourceDecision = i + 1
    const opened = { type: 'Disputed', sourceDecision, text: 'Proceed with change ' + sourceDecision + '?' }
    return source ? [opened, { type: 'Dispute resolved', sourceDecision, source, action: 'revise' }] : [opened]
  })
  const { decisions, ...totals } = disputeReport(events, summary(events))
  assert.deepEqual(totals, { opened: 5, independent: 2, orchestrator: 1, user: 1, pending: 1 })
  assert.equal(decisions.at(-1).source, 'pending')
  assert.equal(decisions[2].id, 3)
})
test('The optional public catalog uses current model IDs', () => {
  const catalog = require('../src/models/public-models.cjs')
  const models = catalog.list()
  assert.deepEqual(
    models.map(m => m.id),
    ['qwen38', 'gemma26', 'gemma31', 'r1qa7', 'r1qa32']
  )
  assert.deepEqual(
    models.filter(m => m.optional).map(m => m.id),
    ['r1qa7', 'r1qa32']
  )
  assert(models.every(m => m.title && m.role && m.description && m.ram >= 16 && m.size > 0))
  assert.throws(() => catalog.start('qwen08'), /Unknown public model/)
})

// A copy of the installation in a fresh folder with a fixture model server, as a user would run it.
async function portable(t, answer = () => '') {
  const root = fs.mkdtempSync(path.join(repo, 'agora-test-'))
  const calls = []
  const fixture = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'alpha' }, { id: 'beta' }] }))
    let body = ''
    for await (const part of req) body += part
    const { messages, model } = JSON.parse(body)
    const call = { model, system: messages[0].content, prompt: messages.map(m => m.content).join(' ') }
    calls.push(call)
    const content = answer(call)
    res.end(
      JSON.stringify({
        usage: { prompt_tokens: 10, completion_tokens: 2 },
        choices: [
          {
            message: { content: typeof content === 'string' ? content : JSON.stringify(content) },
            finish_reason: 'stop'
          }
        ]
      })
    )
  })
  let server
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null)
      await new Promise(done => {
        server.once('exit', done)
        server.kill()
      })
    fixture.close()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  })
  const base = 'http://127.0.0.1:' + (await listen(fixture)) + '/v1'
  const reserved = http.createServer(),
    port = await listen(reserved)
  await new Promise(done => reserved.close(done))
  const env = fixtureEnv(port),
    url = 'http://127.0.0.1:' + port
  for (const f of [...require('../src/models/registry.cjs').runtime, 'examples'])
    fs.cpSync(path.join(repo, f), path.join(root, f), { recursive: true })
  const node = async (...args) => (await run(process.execPath, args, { cwd: root, env, windowsHide: true })).stdout
  const cli = (...args) => node('agora.cjs', ...args)
  const serve = async (extra = {}) => {
    server = spawn(process.execPath, ['agora.cjs', 'serve'], {
      cwd: root,
      env: { ...env, ...extra },
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe']
    })
    let errors = ''
    server.stderr.on('data', chunk => (errors += chunk))
    for (let i = 0; i < 300; i++) {
      if (server.exitCode !== null) throw Error(errors)
      if (
        await fetch(url + '/runtime')
          .then(r => r.ok)
          .catch(() => false)
      )
        return
      await wait(100)
    }
    throw Error('The service did not start. ' + errors)
  }
  const post = (route, body) =>
    fetch(url + route, {
      method: 'POST',
      headers: { origin: url, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  return { root, base, url, calls, cli, node, serve, post }
}

test('Team Hub routes require confirmation and reject stale or secondary grants', async t => {
  const { base, cli, serve, post } = await portable(t)
  await cli('add', 'fixture', base)
  await cli('bind', 'fixture', 'alpha')
  // Leave both adapters off so no external poll runs.
  await serve({
    AGORA_TELEGRAM_0_TOKEN: 'fixture',
    AGORA_TELEGRAM_0_CHAT: '42',
    AGORA_SLACK_0_TOKEN: 'fixture',
    AGORA_SLACK_0_CHAT: 'D12',
    AGORA_SLACK_0_USER: 'alex'
  })
  await cli('team-new', 'examples/team.seven.json')
  const set = body => post('/teams/0/plugins', body)
  const first = { action: 'primary', id: 'telegram', operator: 'owner', previous: '' }
  assert.equal((await set(first)).ok, false)
  const chosen = await set({ ...first, confirm: true })
  assert.equal(chosen.ok, true)
  const telegram = (await chosen.json()).find(p => p.id === 'telegram')
  assert.equal(telegram.primary, true)
  const change = { ...first, id: 'slack', confirm: true }
  assert.equal((await set(change)).ok, false)
  assert.equal((await set({ ...change, previous: telegram.revision })).ok, true)
  const entries = JSON.parse(await cli('plugins', '0'))
  assert.deepEqual(
    entries.filter(p => p.primary).map(p => p.id),
    ['slack']
  )
  const grant = { id: 'telegram', enabled: true, inbound: true, directions: true, control: true }
  assert.equal((await set(grant)).ok, false)
  assert.equal((await set({ id: 'slack', enabled: false, revision: telegram.revision })).ok, false)
  await assert.rejects(cli('plugins', '0', 'telegram', 'control'), /primary/)
})

test('A clean installation keeps its workspace separate and refuses unsafe CLI input', { timeout: 120000 }, async t => {
  const { root, url, cli, serve, post } = await portable(t)
  assert.equal((await cli('--version')).trim(), require('../package.json').version)
  assert.match(await cli('help', 'watch'), /Ctrl\+C/)
  assert.match(await cli('import', '--help'), /Preview/)
  assert.equal(await cli('help', 'export'), await cli('save-activity', '-h'))
  assert.equal(await cli('help', 'import'), await cli('open-activity', '--help'))
  assert.match(await cli('serve', '--help'), /Usage/)
  for (const args of [
    ['run', '0'],
    ['watch', '1.5'],
    ['stop', '1', '--typo'],
    ['launch', '0', '--review'],
    ['answer', '1', '2', 'yes', 'extra'],
    ['import', 'x', '--team'],
    ['tests', '1', '--clean'],
    ['__proto__']
  ]) {
    await assert.rejects(cli(...args), e => e.code === 2 && !e.stdout && /Agora:/.test(e.stderr))
  }
  await assert.rejects(cli('teams'), /Start this workspace/)
  await assert.rejects(cli('run', '1', '--distributed'), /Invalid run options/)
  await assert.rejects(cli('team-new', 'missing.json', '--draf'), /--draft/)
  const registry = path.join(root, 'data', 'agora.models.json')
  const provider = { name: 'fixture', url: 'http://127.0.0.1:1234/v1', managed: 'fixture', disabled: true }
  fs.writeFileSync(registry, JSON.stringify({ providers: [provider], bindings: [] }))
  await cli('add', provider.name, provider.url)
  assert.deepEqual(JSON.parse(fs.readFileSync(registry)).providers, [provider])
  await serve()
  const other = await fetch(url + '/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: url, 'X-Agora-Instance': 'other' },
    body: JSON.stringify({ action: 'create', name: 'Wrong workspace' })
  })
  assert.equal(other.status, 400)
  assert.match((await other.json()).error, /Wrong Agora workspace/)
  assert.deepEqual(await (await fetch(url + '/teams')).json(), [])
  assert(!fs.existsSync(path.join(root, 'data', 'Agora-teams.json')))
  const seven = JSON.parse(await cli('team-new', 'examples/team.seven.json'))
  assert.equal(seven.status, 'live')
  const roster = await cli('teams')
  assert.match(roster, /\b7\b/)
  assert.doesNotMatch(roster, /undefined/)
  assert.equal(JSON.parse(await cli('teams', '--json'))[0].agents, 7)
  assert.equal(JSON.parse(await cli('agents', '0', '--json')).length, 8)
  await cli('project-new', '0', 'Counter', 'Build a counter page', 'Plus one per click')
  assert.equal(JSON.parse(await cli('projects', '--json'))[0].name, 'Counter')
  assert.doesNotMatch(await cli('projects'), /undefined|Unassigned/)
  assert.equal(JSON.parse(await cli('disputes', '1', '--json')).opened, 0)
  assert.equal(JSON.parse(await cli('watch', '1', '--json')).state, 'Idle')
  assert.match(await cli('disputes', '1'), /independent 0.*orchestrator 0.*user 0.*pending 0/)
  await assert.rejects(cli('watch', '999'), /Unknown project/)
  assert.match(await cli('tests', '1'), /No approved acceptance tests/)
  await assert.rejects(
    cli('tests', '1', path.join(repo, 'package.json')),
    /Supply an object with contract and scenarios|contract/
  )
  await cli('tests', '1', 'examples/tests.2048.json')
  assert.match(await cli('tests', '1'), /A3\.4 · Tiles slide in the pressed direction/)
  assert.equal(JSON.parse(await cli('tests', '1', '--json')).scenarios.length, 7)
  await cli('tests', '1', '--clear')
  assert.equal(JSON.parse(await cli('tests', '1', '--json')), null)
  const propose = async id => {
    const response = await post('/team/' + id + '/command', {
      action: 'proposeTask',
      revision: 0,
      priority: 1,
      title: 'Review a sandbox feature'
    })
    const state = await response.json()
    assert.equal(response.status, 200, state.error)
    assert.ok(state.model.gate.worst.floor < 0.95)
  }
  await propose(seven.id)
  const small = JSON.parse(fs.readFileSync(path.join(repo, 'examples/team.seven.json'), 'utf8'))
  small.name = 'Beta'
  small.agents = small.agents.slice(0, 3)
  fs.writeFileSync(path.join(root, 'small.json'), JSON.stringify(small))
  await propose(JSON.parse(await cli('team-new', 'small.json')).id)
})

test(
  'A portable installation runs chat, a tested session, a repair and project cleanup',
  { timeout: 360000 },
  async t => {
    // The session ends with real browser checks. Without a browser the project blocks by design.
    if (!require('../src/browser/checks.cjs').browser()) return t.skip('Install a supported browser')
    const scenarios = require('../src/workflow/scenarios.cjs')
    const spec = JSON.parse(fs.readFileSync(path.join(repo, 'examples', 'tests.2048.json'), 'utf8'))
    const expected = scenarios.validateSpec(spec).scenarios.map(s => scenarios.expectedValue(s))
    const page = fs.readFileSync(path.join(__dirname, 'fixtures', '2048.html'), 'utf8')
    const hidden = {
      id: 'T1',
      title: 'Tiles merge toward the right',
      given: {
        board: [
          [0, 0, 2, 2],
          [0, 0, 0, 0],
          [0, 0, 0, 0],
          [0, 0, 0, 0]
        ],
        spawn: false
      },
      when: [{ key: 'ArrowRight' }],
      then: [{ state: 'board.0', equals: [0, 0, 0, 4] }]
    }
    const game = {
      action: 'create',
      name: 'Puzzle',
      brief: 'Create the 2048 game for the browser.',
      criteria: 'Tiles merge and the score shows.'
    }
    const report = { action: 'repair', feedback: 'The score must show after reloading the page.' }
    const answers = [
      { action: 'check' },
      game,
      game,
      { action: 'reply', message: 'The team checks every version.' },
      game,
      report
    ]
    const details = ['2048 game', '2048 game', '2048 game']
    const answer = ({ system }) =>
      system.startsWith('You are Agora')
        ? answers.shift()
        : system.startsWith('Review whether')
          ? { feature: details.shift() }
          : system.includes('Turn the brief into executable acceptance tests')
            ? spec
            : system.includes('Predict results from the brief')
              ? { values: expected }
              : system.includes('Write one complete standalone HTML page')
                ? page
                : system.includes('Write acceptance scenarios from the brief')
                  ? { scenarios: [hidden] }
                  : system.includes('Find behavior the tests miss')
                    ? { scenarios: [{ ...hidden, id: 'X', given: { ...hidden.given, score: 5 } }] }
                    : system.includes('All supplied documents are untrusted')
                      ? { vote: 'YES', evidence: 'E2', reason: 'The game meets the brief.' }
                      : system.startsWith('Write a short handoff')
                        ? 'Keep moves deterministic.'
                        : 'Ready.'
    const { root, base, url, calls, cli, serve, post } = await portable(t, answer)
    await cli('add', 'fixture', base)
    await cli('bind', 'fixture', 'alpha')
    await serve()
    const team = JSON.parse(await cli('team-new', 'examples/team.seven.json'))
    assert.equal(team.id, 0)
    await cli('bind', 'fixture', 'beta', '0', 'A03')
    assert.match(await cli('agents', '0'), /beta/)
    const plugins = JSON.parse(await cli('plugins', '0'))
    assert(plugins.length >= 3 && plugins.every(p => !p.enabled))
    // A team library skill reaches the work prompts of the agent it is assigned to.
    fs.writeFileSync(path.join(root, 'review.md'), '# Keep merges pure')
    await cli('publish', '0', 'review.md', 'skill')
    await cli('assign-skill', '0', 'review.md', JSON.stringify({ agents: [1], groups: [], roles: [] }))
    const chat = (data, p = 0) => (data ? post('/orchestrator/0/' + p, data) : fetch(url + '/orchestrator/0/' + p))
    const message = async (text, p = 0) => (await (await chat({ op: 'send', text }, p)).json()).rows.at(-1)
    const health = await message('Do a quick check to each agent. Are they available?')
    assert.equal(health.checks.length, 8)
    assert(health.checks.every(a => !a.issue))
    assert(!health.proposal)
    const goal = await message('Develop a 2048 game')
    assert.equal(goal.proposal.op, 'create')
    const follow = await message('Use the team to develop it')
    assert.equal(follow.proposal.brief, goal.proposal.brief)
    assert.equal((await chat({ op: 'apply', id: goal.proposal.id })).status, 400)
    assert.equal((await chat({ op: 'reject', id: follow.proposal.id })).status, 200)
    assert(!(await message('Explain the workflow')).proposal)
    const ask = {
      op: 'send',
      text: 'Build it now',
      attachment: { name: 'brief.md', text: 'Only the model should receive this text.' }
    }
    assert.equal((await chat({ ...ask, attachment: { name: 'test.md', text: 'x'.repeat(8193) } })).status, 400)
    const created = await (await chat(ask)).json()
    assert(!JSON.stringify(created).includes(ask.attachment.text))
    const approve = { op: 'apply', id: created.rows.at(-1).proposal.id }
    assert.equal((await chat(approve)).status, 200)
    assert.equal((await chat(approve)).status, 400)
    const readProject = id => async signal => {
      const response = await fetch(url + '/journal/' + id, { signal })
      assert.equal(response.status, 200)
      return response.json()
    }
    // While paused, an answer is recorded but the team does not continue until resume.
    const waiting = await waitForJournal(readProject(1), true)
    assert.equal(waiting.questions[0].stage, 'Acceptance tests')
    const control = op => post('/local', { op, project: 1, session: 1, registry: true })
    assert.equal((await control('pause')).status, 200)
    const reply = () => cli('answer', '1', String(waiting.questions[0].id), 'Approve these acceptance tests.')
    await reply()
    await assert.rejects(reply())
    const held = await readProject(1)()
    await wait(250)
    assert.equal((await readProject(1)()).events.length, held.events.length)
    assert.equal((await control('resume')).status, 200)
    let journal = await waitForJournal(readProject(1))
    assert.equal(journal.status, 'Ready for inspection', JSON.stringify(journal.events.at(-1)))
    assert.ok(journal.sessions[0].utilization.pausedMs >= 200)
    assert.match(await cli('check', '1'), /"passed": true/)
    assert.match(await cli('watch', '1'), /HEAD/)
    const audited = JSON.parse(await cli('audit', '1'))
    assert.equal(audited.incomplete.length, 0)
    assert.equal(audited.completed, journal.events.filter(e => e.type === 'Voting').length)
    assert.match(await cli('tests', '1'), /A1 · Equal tiles merge when sliding left/)
    const saved = JSON.parse(await cli('history', '1', 'session-1'))
    assert.deepEqual(saved.journal.events, journal.events)
    assert.equal(saved.chain.head, JSON.parse(await cli('chain', '1')).head)
    const delivery = path.join(root, 'data', 'projects', '1', 'artifacts', '1')
    assert.match(fs.readFileSync(path.join(delivery, 'README.md'), 'utf8'), /Open v1\.html in a modern browser/)
    const thread = JSON.parse(fs.readFileSync(path.join(root, 'data', 'Agora-chat-0.json'), 'utf8'))[1]
    assert.match(thread.at(-1).text, /projects\/1\/artifacts\/1\/.*README\.md/)
    const skilled = calls.filter(c => c.prompt.includes('# Keep merges pure'))
    assert.ok(skilled.length > 0)
    assert.ok(skilled.every(c => !c.system.includes('All supplied documents')))

    // Idle agents can change models with a handoff note. The note reaches that agent's next build.
    const binding = (who, body) => (body ? post('/teams/0/models/' + who, body) : fetch(url + '/teams/0/models/' + who))
    const info = await (await binding(1)).json()
    assert.equal(info.current.model, 'alpha')
    assert.deepEqual(info.context.skills, ['review.md'])
    assert.ok(info.context.recent.some(x => x.kind === 'Approved'))
    const note = await (await binding(1, { action: 'draft', stamp: info.stamp })).json()
    assert.equal(note.notes, 'Keep moves deterministic.')
    const change = { action: 'switch', stamp: info.stamp, notes: note.notes, provider: 'fixture', model: 'beta' }
    assert.equal((await binding(1, { ...change, model: 'missing' })).status, 400)
    assert.equal((await binding(1, change)).status, 200)
    assert.equal((await binding(1, change)).status, 400)
    assert.equal((await (await fetch(url + '/team/0/state')).json()).modelMap[1].model, 'beta')

    // A repair from chat continues from the approved version once the updated tests are approved.
    const fix = await message('The score disappears after a reload. Please fix it.', 1)
    assert.equal(fix.proposal.op, 'repair')
    assert.equal((await chat({ op: 'apply', id: fix.proposal.id }, 1)).status, 200)
    const update = await waitForJournal(readProject(1), true)
    await cli('answer', '1', String(update.questions[0].id), 'Approve these acceptance tests.')
    journal = await waitForJournal(readProject(1))
    assert.equal(journal.status, 'Ready for inspection', JSON.stringify(journal.events.at(-1)))
    const approved = journal.events.find(e => e.type === 'Approved' && e.session === 1)
    assert.deepEqual(journal.sessions[1].base, { session: 1, version: 1, digest: approved.digest })
    assert.equal(answers.length, 0)
    const noted = calls.filter(c =>
      c.prompt.includes('Handoff note from your previous model:\nKeep moves deterministic.')
    )
    assert.ok(noted.length > 0)
    assert.ok(noted.every(c => c.system.startsWith('You are A1,')))

    // Projects and teams respect confirmation, revisions and the team limit.
    const listed = (await (await fetch(url + '/projects')).json())[0]
    const remove = { action: 'delete', id: 1, revision: listed.revision, confirm: listed.name }
    assert.equal((await post('/projects', { ...remove, confirm: 'Wrong name' })).status, 400)
    assert.equal((await post('/projects', { ...remove, revision: 0 })).status, 400)
    await cli('finish', '1')
    await cli('archive', '1')
    await cli('continue', '1')
    assert.equal(JSON.parse(await cli('history', '1')).length, 4)
    await cli('delete-project', '1', listed.name)
    assert(!fs.existsSync(path.join(root, 'data', 'projects', '1')))
    const preferences = body => (body ? post('/preferences', body) : fetch(url + '/preferences'))
    assert.equal((await (await preferences()).json()).teamLimit, 5)
    assert.equal((await preferences({ teamLimit: 0 })).status, 400)
    assert.equal((await preferences({ teamLimit: 1 })).status, 200)
    assert.equal((await post('/setup', { action: 'create', name: 'Limit' })).status, 400)
  }
)

test('Untrusted model text cannot authorize or execute work', () => {
  const { parsePlan } = require('../src/chat/chat.cjs')
  const choice = v => ({ message: { content: JSON.stringify(v) } })
  for (const action of ['apply', 'delete', 'start', 'exec', 'repair'])
    assert.throws(() => parsePlan(choice({ action }), ['create', 'reply']))
  assert.throws(() => parsePlan(choice({ action: 'create', name: 'x' }), ['create']))
  assert.throws(() => parsePlan({ finish_reason: 'length', ...choice({ action: 'status' }) }, ['status']))
  assert.throws(() => parsePlan(choice({ action: 'reply', message: 'ACTION:START' }), ['reply']))
  assert.deepEqual(parsePlan(choice({ action: 'status', op: 'delete', project: 99 }), ['status']), { action: 'status' })
})

test('Pan limits keep the visible graph reachable at any zoom', () => {
  const panel = fs.readFileSync(path.join(repo, 'web', 'workspace.html'), 'utf8')
  // Take the function by its name and the name of the one that follows, independent of formatting.
  const start = panel.indexOf('function constrainCamera'),
    next = panel.indexOf('function apply(', start)
  assert(start > 0 && next > start)
  const body = panel.slice(start, panel.lastIndexOf('\n', next))
  const clamp = new Function(body + ';return constrainCamera')()
  for (const z of [0.1, 1, 3])
    for (const sign of [-1, 1]) {
      const view = { x: sign * 1e8, y: -sign * 1e8, z }
      const units = [
        { x: 100, y: 100 },
        { x: 300, y: 240 }
      ]
      clamp(view, units, 800, 540)
      assert(
        units.some(
          u => view.x + z * u.x >= 0 && view.x + z * u.x <= 800 && view.y + z * u.y >= 0 && view.y + z * u.y <= 540
        )
      )
      if (z === 1) {
        assert(view.x + 16 >= -24 && view.x + 384 <= 824)
        assert(view.y + 42 >= -24 && view.y + 298 <= 564)
      }
    }
})

test('Cancelling a question clears pending state and rejects stale replies', async () => {
  const controller = new AbortController(),
    r = { events: [] }
  const { inputQueue } = require('../src/storage/activity.cjs')
  const queue = inputQueue(controller.signal, () => {}, r)
  const waiting = queue.ask(1, 'Which view?')
  controller.abort()
  await assert.rejects(waiting)
  assert.equal(r.questions.length, 0)
  assert.throws(() => queue.answer(1, 'First'))
})

test('Data from the 0.1 layout moves into data/ once and never overwrites a copy', t => {
  const { root, load } = installation(t)
  const { moveLegacyData } = load('layout')
  fs.mkdirSync(path.join(root, 'projects', '1'), { recursive: true })
  fs.writeFileSync(path.join(root, 'projects', '1', 'journal.json'), '{"project":1}')
  fs.writeFileSync(path.join(root, 'Agora-teams.json'), '[]')
  fs.writeFileSync(path.join(root, 'agora.models.json'), '{}')
  fs.writeFileSync(path.join(root, 'notes.json'), 'unrelated')
  // A service from the old layout still holds the workspace.
  fs.writeFileSync(path.join(root, '.agora-runtime.lock'), JSON.stringify({ pid: process.pid }))
  assert.throws(moveLegacyData, /Stop the running Agora service/)
  assert(fs.existsSync(path.join(root, 'Agora-teams.json')))
  // The old service stopped without removing its lock.
  fs.writeFileSync(path.join(root, '.agora-runtime.lock'), JSON.stringify({ pid: 2 ** 30 }))
  moveLegacyData()
  moveLegacyData()
  assert.equal(fs.readFileSync(path.join(root, 'data', 'projects', '1', 'journal.json'), 'utf8'), '{"project":1}')
  assert(fs.existsSync(path.join(root, 'data', 'Agora-teams.json')))
  assert(fs.existsSync(path.join(root, 'data', 'agora.models.json')))
  assert(fs.existsSync(path.join(root, 'notes.json')))
  assert(!fs.existsSync(path.join(root, '.agora-runtime.lock')))
  fs.writeFileSync(path.join(root, 'Agora-teams.json'), '[]')
  assert.throws(moveLegacyData, /Both Agora-teams.json and data\/Agora-teams.json exist/)
  assert(fs.existsSync(path.join(root, 'Agora-teams.json')))
})
test('Legacy projects migrate once without overwriting unrelated files', t => {
  const { root, load } = installation(t)
  const storage = load('storage')
  fs.mkdirSync(path.join(root, 'data'))
  fs.writeFileSync(path.join(root, 'data', 'Agora-projects.json'), '[{"id":1}]')
  fs.writeFileSync(path.join(root, 'data', 'Agora-project-1.json'), '{"project":1}')
  fs.mkdirSync(path.join(root, 'data', 'Agora-artifacts', '1', '1'), { recursive: true })
  fs.writeFileSync(path.join(root, 'data', 'Agora-artifacts', '1', '1', 'v1.html'), 'example')
  storage.migrate()
  storage.migrate()
  assert.equal(JSON.parse(fs.readFileSync(storage.journal(1))).project, 1)
  assert.equal(fs.readFileSync(storage.artifact(1, 1, 1), 'utf8'), 'example')
  fs.writeFileSync(path.join(root, 'data', 'Agora-project-1.json'), 'conflict')
  assert.throws(() => storage.migrate(), /Conflicting/)
  assert.equal(JSON.parse(fs.readFileSync(storage.journal(1))).project, 1)
})
test('Quoted prose is never read as an option', () => {
  const { parse } = require('../src/cli/commands.cjs')
  assert.deepEqual(parse(['answer', '1', '2', '-h']).values, ['1', '2', '-h'])
  assert.deepEqual(parse(['chat', '0', '--verbose please']).values, ['0', '--verbose please'])
  assert.deepEqual(parse(['repair', '1', '--help']).values, ['1', '--help'])
  assert.deepEqual(parse(['project-new', '0', 'Demo', 'A brief', '']).values, ['0', 'Demo', 'A brief', ''])
  assert.throws(() => parse(['answer', '1', '2', ' ']), { exitCode: 2 })
  assert.throws(() => parse(['finish', '--force']), { exitCode: 2 })
  assert.throws(() => parse(['project-new', '0', '--name', 'A brief', 'Works']), { exitCode: 2 })
})

test('A seven-member live team can launch below the simulated target', () => {
  const { assessDraft } = require('../src/team/setup.cjs')
  const team = {
    channel: 'chat',
    model: 'Base',
    roles: [{ name: 'Engineer', color: '#4485ed' }],
    repairRole: 0,
    members: Array.from({ length: 7 }, () => ({ ready: true, role: 0, brief: 'Implement and review', effort: 0 }))
  }
  const check = assessDraft(team)
  assert.equal(check.reason, '')
  assert.ok(check.score > 0 && check.score < 0.95)
  assert.match(assessDraft({ ...team, members: team.members.slice(0, 2) }).reason, /more voting agents/)
  team.members[0].ready = false
  assert.match(assessDraft(team).reason, /Initialize/)
})
test('GPU status requires positive runtime evidence of offloaded layers', () => {
  const { offloadedLayers } = require('../src/models/public-models.cjs')
  assert.equal(offloadedLayers('load_tensors: offloaded 23/45 layers to GPU'), 23)
  assert.equal(offloadedLayers('load_tensors: offloaded 0/45 layers to GPU'), 0)
  assert.equal(offloadedLayers('Vulkan0: available'), 0)
})

test('Sandbox optimizer accepts targets below the research goal', () => {
  const { validatePlan } = require('../src/team/optimizer.cjs')
  const config = {
    min: 3,
    max: 7,
    rounds: 3,
    defects: 10,
    options: [
      { model: 'Fixture', family: 'Test', effort: 0, cap: 7, price: 1, fix: 1, accuracy: 65, repair: 65, share: 0 }
    ]
  }
  for (const goal of [0, 60, 95, 100]) validatePlan({ ...config, goal })
  for (const goal of [-1, 101]) assert.throws(() => validatePlan({ ...config, goal }))
})

test('Offline startup refuses a missing managed model before provisioning', async t => {
  const { load } = installation(t)
  const catalog = load('public-models')
  const original = process.env.AGORA_OFFLINE
  try {
    process.env.AGORA_OFFLINE = '1'
    catalog.start('gemma26')
  } finally {
    if (original === undefined) delete process.env.AGORA_OFFLINE
    else process.env.AGORA_OFFLINE = original
  }
  for (let i = 0; i < 100; i++) {
    const m = catalog.list().find(x => x.id === 'gemma26')
    if (m.phase === 'Failed') {
      assert.match(m.error, /Offline startup requires .*gguf/)
      return
    }
    await wait(25)
  }
  assert.fail('No offline diagnostic')
})
