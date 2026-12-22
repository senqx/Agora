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
test('Optional public catalog and Orbit use current model IDs', () => {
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
  for (const [, provider, name] of require('../benchmarks/orbit/team.json').models)
    assert.ok(models.some(m => provider === 'agora_' + m.id && name === m.name))
})

test('Clean Orbit setup, workspace isolation and safe CLI defaults', { timeout: 120000 }, async t => {
  const root = fs.mkdtempSync(path.join(repo, 'agora-test-'))
  const reserved = http.createServer(),
    port = await listen(reserved)
  await new Promise(done => reserved.close(done))
  const env = fixtureEnv(port),
    url = 'http://127.0.0.1:' + port
  let server
  t.after(async () => {
    if (server && server.exitCode === null && server.signalCode === null)
      await new Promise(done => {
        server.once('exit', done)
        server.kill()
      })
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
  })
  for (const f of [...require('../src/models/registry.cjs').runtime, 'benchmarks/orbit', 'benchmarks/tideglass'])
    fs.cpSync(path.join(repo, f), path.join(root, f), {
      recursive: true,
      filter: src => !['output', 'releases'].includes(path.basename(src))
    })
  const node = async (...args) => (await run(process.execPath, args, { cwd: root, env, windowsHide: true })).stdout
  const cli = (...args) => node('agora.cjs', ...args)
  const orbit = (...args) => node('benchmarks/orbit/fresh.cjs', ...args)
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
    ['__proto__']
  ]) {
    await assert.rejects(cli(...args), e => e.code === 2 && !e.stdout && /Agora:/.test(e.stderr))
  }
  await assert.rejects(cli('teams'), /Start this workspace/)
  await assert.rejects(cli('run', '1', '--distributd'), /Invalid run options/)
  await assert.rejects(cli('team-new', 'missing.json', '--draf'), /--draft/)
  const registry = path.join(root, 'data', 'agora.models.json')
  const provider = { name: 'fixture', url: 'http://127.0.0.1:1234/v1', managed: 'fixture', disabled: true }
  fs.writeFileSync(registry, JSON.stringify({ providers: [provider], bindings: [] }))
  await cli('add', provider.name, provider.url)
  assert.deepEqual(JSON.parse(fs.readFileSync(registry)).providers, [provider])
  server = spawn(process.execPath, ['agora.cjs', 'serve'], {
    cwd: root,
    env,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let errors = ''
  server.stderr.on('data', chunk => (errors += chunk))
  for (let i = 0; i < 200; i++) {
    if (server.exitCode !== null) throw Error(errors)
    if (
      await fetch(url + '/runtime')
        .then(r => r.ok)
        .catch(() => false)
    )
      break
    await wait(100)
  }
  const other = await fetch(url + '/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: url, 'X-Agora-Instance': 'other' },
    body: JSON.stringify({ action: 'create', name: 'Wrong workspace' })
  })
  assert.equal(other.status, 400)
  assert.match((await other.json()).error, /Wrong Agora workspace/)
  assert.deepEqual(await (await fetch(url + '/teams')).json(), [])
  assert(!fs.existsSync(path.join(root, 'data', 'Agora-teams.json')))
  await orbit('setup')
  const teams = async () => await (await fetch(url + '/teams')).json()
  const [team] = await teams()
  assert.equal(team.id, 0)
  assert.equal(team.overview.agents, 15)
  const roster = await cli('teams')
  assert.match(roster, /agents/)
  assert.equal(JSON.parse(await cli('teams', '--json'))[0].agents, 15)
  assert.equal(JSON.parse(await cli('agents', '0', '--json')).length, 16)
  assert.equal(JSON.parse(await cli('projects', '--json'))[0].name, 'Orbit Lab')
  assert.equal(JSON.parse(await cli('disputes', '1', '--json')).opened, 0)
  assert.equal(JSON.parse(await cli('watch', '1', '--json')).state, 'Idle')
  assert.match(await cli('disputes', '1'), /independent 0.*orchestrator 0.*user 0.*pending 0/)
  await assert.rejects(cli('watch', '999'), /Unknown project/)
  assert.match(roster, /\b15\b/)
  assert.doesNotMatch(roster, /undefined/)
  const projects = await cli('projects')
  assert.match(projects, /team/)
  assert.doesNotMatch(projects, /undefined|Unassigned/)
  assert.equal((await (await fetch(url + '/projects')).json()).length, 1)
  await assert.rejects(orbit('reset', 'unexpected'), /explicitly/)
  assert.equal((await teams()).length, 1)
  await orbit('reset')
  assert.deepEqual(await teams(), [])
  const seven = JSON.parse(await cli('team-new', path.join(repo, 'examples/seven.json')))
  assert.equal(seven.status, 'live')
  assert.equal((await teams())[0].overview.agents, 7)
  const propose = async id => {
    const response = await fetch(url + '/team/' + id + '/command', {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'proposeTask', revision: 0, priority: 1, title: 'Review a sandbox feature' })
    })
    const state = await response.json()
    assert.equal(response.status, 200, state.error)
    assert.ok(state.model.gate.worst.floor < 0.95)
  }
  await propose(seven.id)
  const small = JSON.parse(fs.readFileSync(path.join(repo, 'examples/seven.json'), 'utf8'))
  small.name = 'Beta'
  small.agents = small.agents.slice(0, 3)
  fs.writeFileSync(path.join(root, 'small.json'), JSON.stringify(small))
  await propose(JSON.parse(await cli('team-new', 'small.json')).id)
  assert.deepEqual(await (await fetch(url + '/projects')).json(), [])
})
test('Fresh portable instance with two fixture models, all ballots and comparison', { timeout: 360000 }, async t => {
  // The run ends with real browser checks. Without a browser the project blocks by design.
  if (!require('../src/browser/checks.cjs').browser()) return t.skip('Install a supported browser')
  const root = fs.mkdtempSync(path.join(repo, 'agora-test-'))
  const dir = path.join(root, 'runs', 'trial')
  const hits = new Map(),
    turns = []
  const start = { action: 'start', direction: '' }
  const draft = {
    action: 'create',
    name: 'Puzzle',
    brief: 'Create an original numeric puzzle for the browser.',
    criteria: 'Show a playable board and restart control.'
  }
  const clock = {
    action: 'create',
    name: 'Clock',
    brief: 'Build a clock website for a classroom.',
    criteria: 'Display the time in large type with seconds.'
  }
  const answers = [
    start,
    { action: 'check' },
    draft,
    draft,
    { action: 'reply', message: 'The team reviews the plan.' },
    start,
    { action: 'clarify', message: 'What would you like the class to see?' },
    clock,
    { action: 'check' },
    clock
  ]
  const details = ['2048 game', '2048 game', 'clock website', 'website']
  let needInput = false,
    disputed = false
  const calls = []
  const fixture = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') return res.end(JSON.stringify({ data: [{ id: 'alpha' }, { id: 'beta' }] }))
    let body = ''
    for await (const part of req) body += part
    const { messages, model } = JSON.parse(body)
    calls.push({ model, prompt: messages.map(m => m.content).join(' ') })
    hits.set(model, (hits.get(model) || 0) + 1)
    if (messages.some(m => m.content.includes('Use the approved single panel'))) disputed = false
    const needsRevision = disputed
    const content =
      needsRevision && messages.at(-1).content.includes('As Planner')
        ? JSON.stringify({
            plan: 'Output must be 2.',
            tasks: [{ title: 'Widget', owner: 1, work: 'Make a widget', after: [] }]
          })
        : needsRevision &&
            messages[0].content.includes('All supplied documents') &&
            !messages[0].content.includes('Assess the assigned')
          ? JSON.stringify({ vote: 'UNCERTAIN', evidence: 'E2', reason: 'Please clarify which output is required.' })
          : messages[0].content.includes('Confirm the assignment')
            ? JSON.stringify({
                plan: 'Complete the assigned task.',
                answer: messages[1].content.includes('Proposal') ? 'task plan' : 'integrated build'
              })
            : messages[0].content.includes('All supplied documents')
              ? JSON.stringify(
                  messages[0].content.includes('Assess the assigned')
                    ? { reason: 'The widget is visible.', evidence: 'E2' }
                    : {
                        vote: 'YES',
                        kind: 'approve',
                        reason: 'The widget satisfies its scope.',
                        evidence: 'E2',
                        correction: ''
                      }
                )
              : messages.at(-1).content.startsWith('Review one proposed scope')
                ? JSON.stringify({ concern: false, quote: '', reason: 'One widget, one owner.' })
                : messages.at(-1).content.startsWith('Suggest project skills')
                  ? JSON.stringify({ skills: [{ name: 'Validation', guide: 'Inspect results', agents: [1] }] })
                  : messages.at(-1).content.startsWith('Read the user brief')
                    ? JSON.stringify({ accept: true, suggestion: '' })
                    : messages.at(-1).content.startsWith('Create the initial action plan')
                      ? JSON.stringify({
                          plan: 'Build widget',
                          tasks: [{ owner: 1, title: 'Build', work: 'Create widget', after: [] }]
                        })
                      : needInput && messages.at(-1).content.includes('As Planner')
                        ? ((needInput = false), 'WAIT_FOR_INPUT Which layout?')
                        : messages[0].content.startsWith('You are Agora')
                          ? (turns.push(messages), JSON.stringify(answers.shift()))
                          : messages[0].content.startsWith('Review whether')
                            ? JSON.stringify({ feature: details.shift() })
                            : messages.at(-1).content.includes('As Planner')
                              ? JSON.stringify({
                                  plan: 'Deliver widget',
                                  tasks: [{ title: 'Widget', owner: 1, work: 'Make a widget', after: [] }]
                                })
                              : messages.at(-1).content.includes('Write executable browser tests') &&
                                  !messages.at(-1).content.includes('Binary question:')
                                ? '[{"name":"Load","steps":[["text","body","Fixture"]]}]'
                                : messages.at(-1).content.includes('Return only a complete standalone')
                                  ? '<!doctype html><html><body>Fixture</body></html>'
                                  : 'YES. Contract test only.'
    res.end(
      JSON.stringify({
        usage: { prompt_tokens: 10, completion_tokens: 2 },
        choices: [{ message: { content }, finish_reason: 'stop' }]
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
  const env = fixtureEnv(port)
  for (const f of [...require('../src/models/registry.cjs').runtime, 'benchmarks/estuary', 'benchmarks/tideglass'])
    fs.cpSync(path.join(repo, f), path.join(root, f), { recursive: true })
  const node = async (cwd, ...args) => (await run(process.execPath, args, { cwd, env, windowsHide: true })).stdout
  const privateDir = path.join(root, 'benchmarks', 'tideglass', 'output')
  fs.mkdirSync(privateDir, { recursive: true })
  fs.writeFileSync(path.join(privateDir, 'history.json'), '[]')
  await node(root, 'benchmarks/estuary/benchmark.cjs', 'new', 'trial')
  assert(fs.existsSync(path.join(dir, 'src', 'browser', 'firefox.cjs')))
  assert(!fs.existsSync(path.join(dir, 'benchmarks', 'tideglass', 'output')))
  await assert.rejects(node(root, 'benchmarks/estuary/benchmark.cjs', 'new', 'trial'), /already exists/)
  const cli = (...args) => node(dir, 'agora.cjs', ...args)
  await cli('add', 'fixture', base)
  await cli('bind', 'fixture', 'alpha', '1')
  await cli('bind', 'fixture', 'beta', '1', 'Tester')
  await cli('bind', 'fixture', 'alpha', '1', 'A08')
  assert.match(await node(dir, 'benchmarks/estuary/preflight.cjs', '--chat'), /Ready for 21/)
  server = spawn(process.execPath, ['agora.cjs', 'serve'], {
    cwd: dir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe']
  })
  let errors = ''
  server.stderr.on('data', chunk => {
    errors += chunk
    process.stderr.write(chunk)
  })
  const url = 'http://127.0.0.1:' + port
  for (let i = 0; i < 300; i++) {
    if (server.exitCode !== null) throw Error(errors)
    if (
      await fetch(url + '/teams')
        .then(r => r.ok)
        .catch(() => false)
    )
      break
    await wait(100)
  }
  assert.match(await cli('teams'), /Estuary Lab/)
  assert.match(await cli('doctor'), /Dashboard files/)
  const runtime = await (await fetch(url + '/runtime')).json()
  assert.match(runtime.instance, /^[0-9a-f-]{36}$/)
  await assert.rejects(cli('serve'), /in use/)
  assert.deepEqual(await (await fetch(url + '/runtime')).json(), runtime)
  assert.deepEqual(
    JSON.parse(await cli('public')).map(m => m.id),
    ['qwen38', 'gemma26', 'gemma31', 'r1qa7', 'r1qa32']
  )
  assert.equal(JSON.parse(await cli('smoke', '1')).unassigned, 0)
  const plugins = JSON.parse(await cli('plugins', '1'))
  assert(plugins.length >= 3 && plugins.every(p => !p.enabled))
  assert.match(await cli('projects'), /Estuary/)
  assert.match(await cli('agents', '1'), /beta/)
  assert.equal((await fetch(url + '/team/1/?project=1')).status, 200)
  const chat = (data, p = 1) =>
    fetch(
      url + '/orchestrator/1/' + p,
      data
        ? { method: 'POST', headers: { origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify(data) }
        : {}
    )
  const ask = {
    op: 'send',
    text: 'Start the project',
    attachment: { name: 'brief.md', text: 'Only the model should receive this text.' }
  }
  assert.equal((await chat(ask, 2)).status, 400)
  assert.equal((await chat({ ...ask, attachment: { name: 'test.md', text: 'x'.repeat(8193) } })).status, 400)
  const first = await (await chat(ask)).json()
  assert.equal(first.rows.at(-1).proposal.op, 'start')
  assert(!JSON.stringify(first).includes(ask.attachment.text))
  const action = { op: 'reject', id: first.rows.at(-1).proposal.id }
  assert.equal((await chat(action)).status, 200)
  assert.equal((await chat({ ...action, op: 'apply' })).status, 400)
  assert(!fs.existsSync(path.join(dir, 'data', 'projects', '1', 'journal.json')))
  assert.equal((await (await chat(null, 0)).json()).rows.length, 0)
  const message = async text => (await (await chat({ op: 'send', text }, 0)).json()).rows.at(-1)
  const health = await message('Do a quick check to each agent. Are they available?')
  assert.equal(health.checks.length, 22)
  assert(health.checks.every(a => !a.issue))
  assert(!health.proposal)
  assert(!health.text.includes('ACTION:'))
  const goal = await message('Develop a 2048 game')
  assert.equal(goal.proposal.op, 'create')
  const follow = await message('Use the team to develop it')
  assert.equal(follow.proposal.brief, goal.proposal.brief)
  assert(!follow.text.includes('ACTION:'))
  assert.equal((await chat({ op: 'apply', id: goal.proposal.id }, 0)).status, 400)
  assert.equal((await chat({ op: 'reject', id: follow.proposal.id }, 0)).status, 200)
  const talk = await message('Explain the workflow')
  assert(!talk.proposal && !talk.text.includes('ACTION:'))
  const second = await (await chat(ask)).json()
  const approve = { op: 'apply', id: second.rows.at(-1).proposal.id }
  assert.equal((await chat(approve)).status, 200)
  assert.equal((await chat(approve)).status, 400)
  const readProject = id => async signal => {
    const response = await fetch(url + '/journal/' + id, { signal })
    assert.equal(response.status, 200)
    return response.json()
  }
  let journal = await waitForJournal(readProject(1))
  assert.equal(
    journal.events.at(-1).type,
    'Ready for inspection',
    JSON.stringify(journal.events.filter(e => ['Stopped', 'Blocked', 'Pilot failed', 'Test results'].includes(e.type)))
  )
  assert.equal(journal.events.filter(e => e.type === 'Ballot').length, 0)
  assert.equal(journal.events.filter(e => e.type === 'Plan feedback').length, 0)
  assert.equal(journal.events.filter(e => e.type === 'Consultation').length, 0)
  assert.equal(journal.events.find(e => e.type === 'Dependency graph').actor, 0)
  assert.match(await cli('check', '1'), /"passed": true/)
  assert.match(await cli('watch', '1'), /HEAD/)
  assert(hits.get('beta') >= 5)
  await node(root, 'benchmarks/estuary/benchmark.cjs', 'compare', 'trial')
  const report = JSON.parse(fs.readFileSync(path.join(dir, 'report.json')))
  assert(report.inputMatches)
  assert.equal(report.audit.completed, 5)
  const usage = report.audit.sessions[0].usage
  assert.equal(usage.total, usage.calls * 12)
  assert.equal(usage.activities.Voting.calls, 105)
  assert.equal(usage.missing, 0)
  const voter = path.join(dir, 'src', 'voting', 'voting.cjs'),
    source = fs.readFileSync(voter, 'utf8')
  fs.appendFileSync(voter, '\n// Different runtime\n')
  await node(root, 'benchmarks/estuary/benchmark.cjs', 'compare', 'trial')
  assert.notEqual(JSON.parse(fs.readFileSync(path.join(dir, 'report.json'))).codeHash, report.codeHash)
  fs.writeFileSync(voter, source)
  assert.equal(report.audit.sessions[0].discussion.decisions, 5)
  const proof = journal.events.find(e => e.type === 'Test verification')
  const vote = journal.events.find(e => e.type === 'Voting' && e.check?.kind === 'suite')
  const authority = journal.events.find(e => e.type === 'Tests approved')
  assert.ok(proof.proof.eligible && proof.proof.cases[0].control.detected)
  assert.ok(proof.id < vote.id && vote.id < authority.id)
  assert.equal(vote.check.verification, proof.id)
  assert.equal(authority.authority.question, vote.id)
  assert.equal(authority.suiteHash, proof.proof.suiteHash)
  // Exercise the auditor against a separate copy, leaving the running service intact.
  const copy = path.join(root, 'data', 'projects', '1')
  fs.cpSync(path.join(dir, 'data', 'projects', '1'), copy, { recursive: true })
  const broken = JSON.parse(fs.readFileSync(path.join(copy, 'journal.json'), 'utf8'))
  delete broken.events[authority.id - 1].authority
  fs.writeFileSync(path.join(copy, 'journal.json'), JSON.stringify(broken))
  await assert.rejects(node(root, 'src/storage/audit.cjs', '1'), /Missing test approval record/)
  assert.equal(journal.events.filter(e => e.type === 'Assessment').length, 0)
  assert.equal(journal.events.filter(e => e.type === 'Initial ballot').length, 105)
  for (const d of report.audit.sessions[0].decisions) {
    assert.equal(d.explicitApprovals, d.yes)
    assert.equal(d.defaultApprovals, 0)
  }
  const clarify = await message('I have an idea for the classroom.')
  assert.equal(clarify.action, 'clarify')
  assert(!clarify.proposal)
  const build = await message('Maybe just a clock website, big enough to read from the back.')
  assert(turns.at(-1).some(m => m.content === clarify.text))
  assert.equal(build.proposal.criteria, clock.criteria)
  assert.equal(build.proposal.op, 'create')
  const apply = { op: 'apply', id: build.proposal.id }
  const result = await (await chat(apply, 0)).json()
  const live = (await (await fetch(url + '/team/1/state')).json()).development
  assert.equal(live.id, 2)
  assert(live.events > 0)
  assert.equal(result.rows.at(-1).proposal.projectId, 2)
  assert.equal((await chat(apply, 0)).status, 400)
  const projects = await (await fetch(url + '/projects')).json()
  assert.equal(projects.length, 2)
  assert.equal(projects[1].team, 1)
  assert.match(projects[1].brief, /clock website/)
  journal = await waitForJournal(readProject(2))
  assert.equal(journal.events.filter(e => e.type === 'Ballot').length, 0)
  assert.equal(journal.events.filter(e => e.type === 'Plan feedback').length, 0)
  assert.equal(journal.events.filter(e => e.type === 'Consultation').length, 0)
  assert.equal(journal.events.find(e => e.type === 'Dependency graph').actor, 0)
  const done = (await (await fetch(url + '/team/1/state')).json()).development
  assert.equal(done.id, 2)
  assert.equal(done.running, false)
  assert.equal(done.stage, 'Ready for inspection')
  await cli('bind', 'fixture', 'absent', '1', 'A08')
  const failed = await message('Are all agents available?')
  assert.deepEqual(
    failed.checks.filter(c => c.issue).map(c => c.id),
    ['A08']
  )
  assert(!failed.proposal)
  assert(!(await message('Build a website')).proposal)
  assert.equal(report.sessions[0][8].model, 'alpha')
  assert.equal(answers.length, 0)
  const change = payload =>
    fetch(url + '/projects', {
      method: 'POST',
      headers: { origin: url, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
  const remove = { action: 'delete', id: 2, revision: projects[1].revision, confirm: projects[1].name }
  assert.equal((await change({ ...remove, confirm: 'Wrong name' })).status, 400)
  assert.equal((await change({ ...remove, revision: 0 })).status, 400)
  assert.equal((await change(remove)).status, 200)
  assert.equal((await (await fetch(url + '/team/1/state')).json()).development.id, 1)
  assert.equal((await change(remove)).status, 400)
  assert.equal((await (await fetch(url + '/projects')).json()).length, 1)
  assert(!fs.existsSync(path.join(dir, 'data', 'projects', '2', 'journal.json')))
  assert(!fs.existsSync(path.join(dir, 'data', 'projects', '2')))
  assert(fs.existsSync(path.join(dir, 'data', 'projects', '1', 'artifacts')))
  const extra = await (await change({ action: 'create', name: 'Second', brief: 'Separate example' })).json()
  assert.equal(extra.id, 3)
  assert.equal((await change({ action: 'delete', id: 3, revision: extra.revision, confirm: 'Second' })).status, 200)
  assert.equal((await (await fetch(url + '/teams')).json()).length, 1)
  const setup = {
    name: 'Parallel lab',
    purpose: 'Build standalone HTML projects',
    agents: Array.from({ length: 21 }, (_, i) => ({
      role: ['Engineer', 'Tester', 'Designer', 'Planner'][Math.min(i, 3)],
      brief: 'Responsibility ' + i
    })),
    groups: [{ name: 'Delivery', members: [1, 2, 3] }]
  }
  fs.writeFileSync(path.join(dir, 'setup.json'), JSON.stringify(setup))
  const created = JSON.parse(await cli('team-new', 'setup.json'))
  assert.equal(created.status, 'live')
  const preferences = body =>
    fetch(
      url + '/preferences',
      body
        ? { method: 'POST', headers: { origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}
    )
  const createDraft = body =>
    fetch(url + '/setup', {
      method: 'POST',
      headers: { origin: url, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
  assert.equal(created.id, 0)
  assert.equal((await (await preferences()).json()).teamLimit, 5)
  assert.equal((await preferences({ teamLimit: 0 })).status, 400)
  assert.equal((await preferences({ teamLimit: 2 })).status, 200)
  assert.equal((await createDraft({ action: 'create', name: 'Limit' })).status, 400)
  assert.equal((await preferences({ teamLimit: 3 })).status, 200)
  const tmp = await (await createDraft({ action: 'create', name: 'Temporary' })).json()
  assert.equal(tmp.id, 2)
  assert.equal(
    (await createDraft({ action: 'delete', id: tmp.id, version: tmp.version, confirm: 'Temporary' })).status,
    200
  )
  assert.equal((await (await createDraft({ action: 'create', name: 'Reused' })).json()).id, 2)

  await cli('bind', 'fixture', 'alpha', '0')
  fs.writeFileSync(path.join(dir, 'review.md'), '# Example')
  await cli('publish', '0', 'review.md', 'skill')
  await cli('assign-skill', '0', 'review.md', JSON.stringify({ agents: [1], groups: [], roles: [] }))
  const files = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'library', 'team-0', 'agents', 'A01', 'skills.json')))
  assert.equal(files[0].name, 'review.md')
  const binding = (who, body) =>
    fetch(
      url + '/teams/0/models/' + who,
      body
        ? { method: 'POST', headers: { origin: url, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}
    )
  const info = await (await binding(1)).json()
  assert.equal(info.current.model, 'alpha')
  assert.deepEqual(info.context.skills, ['review.md'])
  assert(!JSON.stringify(info).includes('# Example'))
  const draftNote = await (await binding(1, { action: 'draft', stamp: info.stamp })).json()
  assert(draftNote.notes)
  assert(!calls.at(-1).prompt.includes('# Example'))
  const switchRequest = {
    action: 'switch',
    stamp: info.stamp,
    notes: 'Remember the notebook conventions.',
    provider: 'fixture',
    model: 'beta'
  }
  assert.equal((await binding(1, { ...switchRequest, model: 'missing' })).status, 400)
  assert.equal((await binding(1, switchRequest)).status, 200)
  assert.equal((await binding(1, switchRequest)).status, 400)
  const modelState = await (await fetch(url + '/team/0/state')).json()
  assert.equal(modelState.modelMap[1].model, 'beta')
  assert.equal(modelState.modelMap[2].model, 'alpha')
  const summary = (await (await fetch(url + '/teams')).json()).find(t => t.id === 0).overview
  assert.equal(summary.agents, 21)
  assert.equal(summary.orchestrator.model, 'alpha')
  assert.equal(summary.models.find(x => x.model === 'alpha').count, 20)
  assert.equal(summary.models.find(x => x.model === 'beta').count, 1)
  assert(!(await (await fetch(url + '/models')).text()).includes('notebook conventions'))
  const project = JSON.parse(
    await cli('project-new', '0', 'Notes', 'Create a browser notebook', 'Text field and counter')
  )
  needInput = true
  await cli('run', String(project.id))
  const readLive = readProject(project.id)
  const waiting = await waitForJournal(readLive, true)
  assert.equal(waiting.status, 'Waiting for input')
  assert.equal(waiting.states[4].status, 'Waiting for input')
  assert.deepEqual(waiting.states[1].waitingFor, [0])
  const busy = await (await binding(1)).json()
  assert(busy.busy)
  assert.equal((await binding(1, { ...switchRequest, model: 'alpha', stamp: busy.stamp })).status, 400)
  const answer = () => cli('answer', String(project.id), String(waiting.questions[0].id), 'Single column')
  const control = op =>
    fetch(url + '/local', {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ op, project: project.id, session: waiting.sessions.at(-1).id, registry: true })
    })
  assert.equal((await control('pause')).status, 200)
  assert.equal((await readLive()).paused, true)
  await answer()
  await assert.rejects(answer())
  const held = await readLive()
  await wait(250)
  assert.equal((await readLive()).events.length, held.events.length)
  assert.equal((await control('resume')).status, 200)
  await waitForJournal(readLive)
  const linked = await fetch(url + '/?team=0&project=' + project.id)
  assert.equal(linked.status, 200)
  assert.match(await linked.text(), /Agent profiles/)
  const library = await (await fetch(url + '/teams/0/library')).json()
  assert.ok(library.profiles[0])
  assert.equal(library.profiles[1].trim(), library.people[0].brief.trim())
  const latest = await readLive()
  assert.equal(latest.status, 'Ready for inspection')
  assert.equal(latest.sessions.length, waiting.sessions.length)
  assert.ok(latest.sessions.at(-1).utilization.pausedMs >= 200)
  assert.ok(latest.sessions.at(-1).utilization.activeMs > 0)
  const delivery = path.join(dir, 'data', 'projects', String(project.id), 'artifacts', '1')
  const readme = fs.readFileSync(path.join(delivery, 'README.md'), 'utf8')
  assert.match(readme, /Open v[0-9]+\.html in a modern browser/)
  const chatLog = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'Agora-chat-0.json'), 'utf8'))
  assert.ok(chatLog[project.id].at(-1).text.includes('projects/' + project.id + '/artifacts/1/'))
  assert.match(chatLog[project.id].at(-1).text, /README\.md/)
  assert.equal(chatLog[project.id].at(-1).role, 'assistant')
  const carried = calls.filter(c => c.prompt.includes('notebook conventions'))
  assert.equal(carried.length, 2)
  assert(
    carried.every(c => c.model === 'beta' && !c.prompt.includes('Binary question:') && !c.prompt.includes('# Example'))
  )
  assert.equal(carried[0].model, 'beta')
  assert(carried[0].prompt.includes('review.md'))
  assert(!carried[0].prompt.includes('# Example'))
  assert(!carried[0].prompt.includes('Binary question:'))
  assert.equal(latest.questions.length, 0)
  assert(latest.events.some(e => e.type === 'Input received'))
  const saved = JSON.parse(await cli('history', String(project.id), 'session-1'))
  assert.deepEqual(saved.journal.events, latest.events)
  assert.equal(saved.chain.head, JSON.parse(await cli('chain', String(project.id))).head)
  assert.equal(latest.events.filter(e => e.type === 'Voting' && e.proposal?.collective).length, 1)
  const inspections = latest.events.filter(e => e.type === 'Scope review')
  assert.equal(inspections.length, 1)
  assert.ok(inspections[0].reports.length > 0)
  assert.ok(inspections[0].reports.every(r => r.reviewer !== 1 && !r.invalid && !r.hold))
  assert.ok(!latest.events.some(e => e.type === 'Voting' && e.question.startsWith('Is the scope of')))
  assert.equal(
    saved.performance.reduce((sum, a) => sum + a.ballots, 0),
    105
  )
  await cli('finish', String(project.id))
  await cli('archive', String(project.id))
  await cli('continue', String(project.id))
  assert.equal(JSON.parse(await cli('history', String(project.id))).length, 3)
  await cli('delete-project', String(project.id), 'Notes')
  assert(!fs.existsSync(path.join(dir, 'data', 'projects', String(project.id))))
  // A rejected plan cannot cancel the goal or force a fresh project.
  disputed = true
  const stalled = JSON.parse(await cli('project-new', '0', 'Direction', 'Output must be 1.', 'Use a single panel'))
  const projectId = String(stalled.id)
  await cli('run', projectId)
  const journalFor = readProject(projectId)
  const pending = await waitForJournal(journalFor, true)
  assert.equal(
    pending.status,
    'Waiting for input',
    JSON.stringify(pending.events.slice(-2).map(x => x.text.slice(0, 130)))
  )
  const question = pending.questions[0]
  assert.equal(question.actor, 0)
  assert.equal(question.kind, 'direction')
  const { proceed, revise } = require('../src/voting/disputes.cjs')
  assert.deepEqual(question.options, [proceed, revise])
  assert.ok(Object.values(pending.states).every(x => x.waitingFor.includes('user')))
  assert.equal(pending.events.filter(e => e.type === 'Disputed').length, 1)
  assert.equal(pending.events.filter(e => e.type === 'Team blocker').length, 1)
  assert.equal((await (await fetch(url + '/teams')).json()).find(t => t.id === 0).state, 'Waiting')
  const direction = 'Use the approved single panel'
  const reply = () =>
    fetch(url + '/local', {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'input', project: stalled.id, request: question.id, text: direction })
    })
  assert.equal((await reply()).status, 200)
  assert.equal((await reply()).status, 400)
  const completed = await waitForJournal(journalFor)
  assert.equal(completed.status, 'Ready for inspection', completed.events.at(-1).text)
  assert.equal(completed.sessions.length, 1)
  assert.equal(
    completed.events.filter(e => e.type === 'Direction applied' && e.request === question.id && e.text === direction)
      .length,
    1
  )
  const after = completed.events.slice(completed.events.find(e => e.type === 'Direction applied').id)
  assert.ok(after.some(e => e.type === 'Delegated'))
  assert.ok(after.some(e => e.type === 'Dispute resolved' && e.reason === direction))
  assert.ok(!after.some(e => e.type === 'Voting' && e.cards.E1.includes(direction)))
  assert.ok(!after.some(e => e.type === 'Voting' && e.question.includes(direction)))
  assert.ok(after.some(e => e.type === 'Test results'))
  const thread = JSON.parse(fs.readFileSync(path.join(dir, 'data', 'Agora-chat-0.json')))[projectId]
  assert.ok(thread.some(x => x.role === 'user' && x.text === direction))
  assert.ok(thread.some(x => x.role === 'assistant' && x.text === question.text))
  const audited = JSON.parse(await node(dir, 'src/storage/audit.cjs', projectId))
  assert.equal(audited.incomplete.length, 0)
  assert.equal(audited.completed, completed.events.filter(e => e.type === 'Voting').length)
  const checklist = path.join(dir, 'checks.json')
  const data = JSON.parse(fs.readFileSync(checklist))
  assert.equal(data.sha256, report.audit.files[0].sha256)
  data.checks[0] = { ...data.checks[0], passed: false, seen: 'Fixture has no game' }
  fs.writeFileSync(checklist, JSON.stringify(data))
  await node(root, 'benchmarks/estuary/benchmark.cjs', 'compare', 'trial')
  data.sha256 = 'stale'
  fs.writeFileSync(checklist, JSON.stringify(data))
  await assert.rejects(node(root, 'benchmarks/estuary/benchmark.cjs', 'compare', 'trial'), /changed artifact/)
})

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
