'use strict'
// Terminal commands. `serve` starts the service in this process. Every other command talks to it.
const fs = require('node:fs'),
  path = require('node:path')
const { root, data } = require('../paths.cjs')
const { connect, runtime, resolve, load, local, models, save, dashboardPort } = require('../models/registry.cjs')
const { parse, help, line } = require('./commands.cjs')
const out = data => console.log(JSON.stringify(data, null, 2))
// Commands shared by several names. commands.cjs validates names and argument counts first.
async function projectState({ op, a, b }) {
  const service = connect()
  const p = (await service('/projects')).find(p => p.id === +a)
  if (!p) throw Error('Unknown project')
  return out(
    await service('/projects', {
      action: op === 'delete-project' ? 'delete' : op,
      id: p.id,
      revision: p.revision,
      confirm: b
    })
  )
}
async function orchestratorChat({ op, a, b, c }) {
  const service = connect()
  const body = op === 'chat' ? { op: 'send', text: b } : { op, id: b }
  return out((await service('/orchestrator/' + Number(a) + '/' + Number(c || 0), body)).rows.at(-1))
}
async function library({ op, a, b, c }) {
  const service = connect()
  const view = await service('/teams/' + Number(a) + '/library')
  if (op === 'library')
    return out(view.docs.map(({ name, kind, targets, archived }) => ({ name, kind, targets, archived })))
  const action =
    op === 'publish'
      ? { op: 'save', kind: c || 'note', name: path.basename(b), text: fs.readFileSync(b, 'utf8') }
      : { op: 'assign', name: b, targets: JSON.parse(c), policy: view.policy, meshVersion: view.meshVersion }
  const result = await service('/setup', { id: +a, action: 'library', revision: view.revision, ...action })
  return out({ revision: result.revision, documents: result.docs.length })
}
async function runSession({ op, a, b, c, d }) {
  const service = connect()
  const interfaces = c === '--interfaces' ? JSON.parse(fs.readFileSync(d, 'utf8').replace(/^\uFEFF/, '')) : undefined
  return out(
    await service('/local', {
      op: op === 'run' ? 'start' : 'stop',
      registry: true,
      distributed: b === '--distributed',
      resume: c === '--resume',
      auditGrid: c === '--audit-grid' || (c === '--resume' && d === '--audit-grid'),
      interfaces,
      project: Number(a)
    })
  )
}
async function sessionControl({ op, a }) {
  const service = connect()
  const project = Number(a)
  const r = await service('/journal/' + project)
  if (op === 'recover' ? !r.workflow?.actions.includes('recover') : !r.running)
    throw Error('This session cannot ' + op + '.')
  return out(await service('/local', { op, project, registry: true, session: r.sessions.at(-1).id }))
}
async function monitorProject({ op, a, json }) {
  const service = connect()
  return monitor(service, op, Number(a), json)
}
const commands = {
  async doctor() {
    const absent = runtime.filter(file => !fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile())
    if (absent.length) throw Error('Incomplete installation. Missing ' + absent.join(', '))
    fs.accessSync(data, fs.constants.W_OK)
    const cfg = load()
    const port = dashboardPort()
    console.log('Dashboard files and writable workspace OK. Open http://127.0.0.1:' + port + '/ after starting Agora.')
    const found = require('../browser/checks.cjs').browser()
    console.log(
      found
        ? 'Browser detected for automated checks.'
        : 'Browser checks require Chrome, Chromium or Edge. Set AGORA_BROWSER to the executable path.'
    )
    if (process.env.AGORA_BROWSER && found !== process.env.AGORA_BROWSER)
      console.log('AGORA_BROWSER is set but is not an absolute path to an executable file. It is not in use.')
    console.log(
      cfg.providers.length +
        ' registered providers. ' +
        (cfg.providers.length
          ? 'Run node agora.cjs models to check connections.'
          : 'Open Models to connect your first model.')
    )
    return
  },
  async bridge({ a, b }) {
    return require('./bridge.cjs')(a, b)
  },
  async serve() {
    require('../server/server.cjs')
    return
  },
  async add({ a, b }) {
    const cfg = load()
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(a || '')) throw Error('Choose a short lowercase provider name.')
    const p = { name: a, url: local(b) },
      existing = cfg.providers.find(q => q.name === a)
    if (existing && existing.url !== p.url)
      throw Error('Use a new provider name or unbind and remove the existing one.')
    if (!existing) {
      cfg.providers.push(p)
      save(cfg)
    }
    return console.log('Registered', p.name, p.url, '· Run models to check availability.')
  },
  async models({ json }) {
    const cfg = load()
    const choices = cfg.providers.length
      ? cfg.providers
      : [
          { name: 'ollama', url: 'http://127.0.0.1:11434/v1' },
          { name: 'studio', url: 'http://127.0.0.1:1234/v1' }
        ]
    const result = await Promise.all(
      choices.map(async p => {
        const item = { name: p.name, url: p.url }
        try {
          const ids = await models(p)
          if (!ids.length) process.exitCode = 1
          return { ...item, models: ids }
        } catch (e) {
          process.exitCode = 1
          return { ...item, error: e.cause?.code || e.message }
        }
      })
    )
    if (json) return out(result)
    for (const item of result) {
      if (item.error) console.error(line(item.name), line(item.url), line(item.error))
      else console.log(line(item.name), line(item.url), JSON.stringify(item.models))
    }
    return
  },
  async unbind({ a, b }) {
    const cfg = load()
    const team = a || '*',
      target = b || '*'
    cfg.bindings = cfg.bindings.filter(x => x.team !== team || x.target !== target)
    save(cfg)
    return
  },
  async remove({ a }) {
    const cfg = load()
    if (cfg.bindings.some(x => x.provider === a)) throw Error('Remove this provider’s bindings first.')
    cfg.providers = cfg.providers.filter(x => x.name !== a)
    save(cfg)
    return
  },
  async bind({ a, b, c, d }) {
    const cfg = load()
    if (!cfg.providers.some(p => p.name === a) || !b || b.length > 140)
      throw Error('Register a provider and specify its model ID.')
    const team = c || '*',
      target = d || '*'
    if ((team !== '*' && !/^(0|[1-9]\d*)$/.test(team)) || target.length > 80 || (team === '*' && target !== '*'))
      throw Error('Choose a team ID for role or individual bindings.')
    cfg.bindings = cfg.bindings
      .filter(x => x.team !== team || x.target !== target)
      .concat({ team, target, provider: a, model: b })
    save(cfg)
    return console.log('Saved', team, target, a, b)
  },
  async teams({ table }) {
    const service = connect()
    return table(
      (await service('/teams')).map(({ id, name, status, state, overview }) => ({
        id,
        name,
        status,
        state,
        agents: overview.agents
      }))
    )
  },
  async projects({ table }) {
    const service = connect()
    return table(
      (await service('/projects')).map(({ id, name, status, team, workflow }) => ({
        id,
        name,
        status,
        state: workflow?.state ?? status,
        team: team ?? 'Unassigned'
      }))
    )
  },
  async agents({ a, table }) {
    const cfg = load()
    const service = connect()
    const state = await service('/team/' + Number(a) + '/state'),
      t = state.model.t
    return table(
      [null, ...t.agents.map(x => ({ id: x.id, role: t.roles[x.role] }))].map(x => {
        const item = { id: x?.id || 0, role: x?.role || 'Orchestrator' }
        try {
          return { ...item, ...resolve(a, x, cfg) }
        } catch {
          return { ...item, model: 'Unassigned' }
        }
      })
    )
  },
  async public({ a, b }) {
    const service = connect()
    if (!a) return out(await service('/public-models'))
    return out(await service('/public-models', { op: a === 'start-gpu' ? 'start' : a, id: b, gpu: a === 'start-gpu' }))
  },
  async smoke({ a, b, c, d }) {
    const service = connect()
    const route = '/teams/' + Number(a) + '/smoke'
    const state = await service(route)
    if (!b) return out(state)
    const request = { op: b, stamp: state.stamp }
    if (b === 'assign') {
      request.provider = c
      request.model = d
    }
    if (b === 'run' && d) {
      request.distributed = d === '--distributed'
    }
    if (b === 'run') request.cases = JSON.parse(fs.readFileSync(c, 'utf8').replace(/^\uFEFF/, ''))
    return out(await service(route, request))
  },
  async launch({ a, b }) {
    const service = connect()
    const t = await service('/teams/' + Number(a))
    const acknowledge = b === '--reviewed' ? (await service('/teams/' + Number(a) + '/smoke')).reviewKey : undefined
    await service('/setup', { action: 'launch', id: t.id, version: t.version, acknowledge })
    return out({ id: t.id, status: 'live' })
  },
  async 'team-new'({ a, b }) {
    const service = connect()
    const spec = JSON.parse(fs.readFileSync(a, 'utf8').replace(/^\uFEFF/, ''))
    if (!Array.isArray(spec.agents)) throw Error('Supply an agent list.')
    const init = file => {
      if (typeof file !== 'string' || path.basename(file) !== 'init.md') throw Error('Expected an init.md file.')
      const base = fs.realpathSync(path.dirname(a))
      const absolute = fs.realpathSync(path.resolve(base, file))
      const rel = path.relative(base, absolute)
      if (
        path.isAbsolute(rel) ||
        rel.split(path.sep)[0] === '..' ||
        path.basename(absolute) !== 'init.md' ||
        !fs.statSync(absolute).isFile() ||
        fs.statSync(absolute).size > 10004
      )
        throw Error('Keep profiles inside the team definition directory.')
      const body = fs
        .readFileSync(absolute, 'utf8')
        .replace(/^\uFEFF/, '')
        .trim()
      if (!body || body.length > 2500) throw Error('Use 1 to 2500 characters per init.md.')
      return body
    }
    if (spec.orchestratorInit) spec.managerBrief = init(spec.orchestratorInit)
    for (const member of spec.agents) if (member?.initFile) member.brief = init(member.initFile)
    if (!spec.agents.length || spec.agents.length > 101 || !spec.agents.every(x => x.role && x.brief))
      throw Error('Supply a roster with roles and briefs.')
    let t = await service('/setup', { action: 'create', name: spec.name })
    const change = async (action, args = {}) =>
      (t = await service('/setup', { action, id: t.id, version: t.version, ...args }))
    await change('brief', {
      model: spec.model || 'Local model',
      purpose: spec.purpose,
      managerBrief: spec.managerBrief,
      channel: 'chat'
    })
    await change('manual')
    const roles = [...new Set(spec.agents.map(x => x.role))]
    for (const name of roles) await change('role', { index: -1, name, color: spec.colors?.[name] || '#4485ed' })
    for (const [index, x] of spec.agents.entries()) {
      const role = roles.indexOf(x.role)
      await change('add', { role, count: 1 })
      await change('agent', { index, role, brief: x.brief, effort: x.effort ?? 0 })
    }
    await change('repair', { role: roles.indexOf(spec.repairRole || roles[0]) })
    if (t.gate.reason) throw Error('Draft ' + t.id + ' saved. ' + t.gate.reason)
    for (const g of spec.groups || []) {
      const prev = await service('/teams/' + t.id + '/groups')
      await service('/setup', {
        action: 'channels',
        id: t.id,
        revision: prev.revision,
        version: prev.mesh.version,
        op: 'roster',
        group: 0,
        name: g.name,
        ids: g.members
      })
      t = await service('/teams/' + t.id)
    }
    if (b !== '--draft') await change('launch')
    return out({ id: t.id, name: t.name, status: t.status })
  },
  async 'project-new'({ a, b, c, d }) {
    const service = connect()
    return out(await service('/projects', { action: 'create', team: +a, name: b, brief: c, criteria: d }))
  },
  async tests({ a, b, json }) {
    const storage = require('../storage/storage.cjs'),
      scenarios = require('../workflow/scenarios.cjs')
    if (b) {
      const service = connect()
      const p = (await service('/projects')).find(p => p.id === +a)
      if (!p) throw Error('Unknown project')
      const tests = b === '--clear' ? null : JSON.parse(fs.readFileSync(b, 'utf8').replace(/^\uFEFF/, ''))
      await service('/projects', { action: 'tests', id: p.id, revision: p.revision, tests })
      return console.log(
        tests
          ? 'Saved. The next session of project ' + p.id + ' uses these acceptance tests.'
          : 'Cleared. The next session drafts new acceptance tests for your approval.'
      )
    }
    const spec = storage.readJson(storage.safe('projects', String(+a), 'tests.json'), null)
    if (json) return out(spec)
    if (!spec) return console.log('No approved acceptance tests. The next session drafts them for your approval.')
    const rows = scenarios.validateSpec(spec).scenarios
    console.log(
      'Test interface\n' +
        scenarios.renderContract(spec.contract) +
        '\n\nScenarios\n' +
        rows.map(s => scenarios.render(s)).join('\n')
    )
  },
  archive: projectState,
  finish: projectState,
  continue: projectState,
  'delete-project': projectState,
  async export({ a, b, c }) {
    const service = connect()
    const bundle = await service('/activity/' + Number(a) + (c ? '/' + c : ''))
    fs.writeFileSync(b, JSON.stringify(bundle), { flag: 'wx', mode: 0o600 })
    return out({
      file: b,
      head: bundle.data.journal.chain.head,
      throughEvent: bundle.data.journal.events.at(-2)?.id,
      private: true
    })
  },
  async import({ a, c }) {
    const service = connect()
    const file = fs.statSync(a)
    if (!file.isFile() || file.size > 64 * 1024 * 1024) throw Error('Choose an activity file up to 64 MiB.')
    const contents = fs.readFileSync(a, 'utf8').replace(/^\uFEFF/, '')
    let bundle
    try {
      bundle = JSON.parse(contents)
    } catch {
      throw Error('Invalid activity JSON. Choose a file created by export.')
    }
    return out(await service('/activity', { bundle, name: c }))
  },
  async chain({ a }) {
    const service = connect()
    return out(await service('/chain/' + Number(a)))
  },
  async history({ a, b }) {
    const service = connect()
    return out(await service('/history/' + Number(a) + (b ? '/' + b : '')))
  },
  async answer({ a, b, c }) {
    const service = connect()
    return out(await service('/local', { op: 'input', project: +a, request: +b, text: c }))
  },
  chat: orchestratorChat,
  apply: orchestratorChat,
  reject: orchestratorChat,
  library: library,
  publish: library,
  'assign-skill': library,
  async repair({ a, b }) {
    const service = connect()
    return out(await service('/local', { op: 'repair', registry: true, project: Number(a), feedback: b }))
  },
  run: runSession,
  stop: runSession,
  async check({ a, b, c }) {
    const storage = require('../storage/storage.cjs'),
      checks = require('../browser/checks.cjs')
    const r = JSON.parse(fs.readFileSync(storage.journal(a), 'utf8'))
    const submission = r.events.findLast(
      e => e.type === 'Submitted' && (!b || e.session === Number(b)) && (!c || e.version === Number(c))
    )
    if (!submission) throw Error('Select a submitted version.')
    const { session, version, digest } = submission
    const approved = r.events.findLast(
      e => e.type === 'Tests approved' && e.session === session && e.milestone === submission.milestone
    )
    if (!approved) throw Error('This session has no approved executable tests.')
    const suite = fs.readFileSync(
        storage.suite(a, session, approved.final ? undefined : approved.milestone, approved.challenge),
        'utf8'
      ),
      html = fs.readFileSync(storage.artifact(a, session, version), 'utf8')
    if (checks.hash(suite) !== approved.suiteHash || checks.hash(html) !== digest)
      throw Error('Test suite or artifact mismatch.')
    const results = await checks.run(suite, html)
    console.log(JSON.stringify({ session, version, results }, null, 2))
    if (results.some(x => !x.passed)) process.exitCode = 1
    return
  },
  async audit({ a }) {
    return out(require('../storage/audit.cjs').audit(Number(a)))
  },
  async plugins({ a, b, c }) {
    const service = connect()
    const route = '/teams/' + Number(a) + '/plugins'
    if (!b) return out(await service(route))
    return out(
      await service(route, {
        id: b,
        enabled: c !== 'off',
        inbound: ['chat', 'answer', 'control'].includes(c),
        directions: c === 'answer' || c === 'control',
        control: c === 'control'
      })
    )
  },
  pause: sessionControl,
  resume: sessionControl,
  recover: sessionControl,
  suspend: sessionControl,
  status: monitorProject,
  watch: monitorProject,
  disputes: monitorProject
}
async function main(argv) {
  const command = parse(argv)
  if (!command) return
  require('../storage/layout.cjs').moveLegacyData()
  const {
    op,
    values: [a, b, c, d],
    json
  } = command
  const run = commands[op]
  if (!run) throw Error('Unimplemented command.')
  return run({ op, a, b, c, d, json, table: json ? out : rows => console.table(rows) })
}
function disputeReport(events, summary) {
  const results = new Map(events.filter(e => e.type === 'Dispute resolved').map(e => [e.sourceDecision, e]))
  const counts = summary.disputes
  return {
    opened: counts.opened,
    independent: counts.evidence + counts.checks,
    orchestrator: counts.team,
    user: counts.operator,
    pending: counts.pending,
    decisions: events
      .filter(e => e.type === 'Disputed')
      .map(e => {
        const result = results.get(e.sourceDecision)
        return {
          id: e.sourceDecision,
          question: e.text,
          source: result?.source ?? 'pending',
          action: result?.action ?? null,
          resolutionVote: result?.resolutionVote ?? null
        }
      })
  }
}
function totals(d) {
  return (
    'Disputes ' +
    d.opened +
    ' · independent ' +
    d.independent +
    ' · orchestrator ' +
    d.orchestrator +
    ' · user ' +
    d.user +
    ' · pending ' +
    d.pending
  )
}
async function monitor(service, op, project, json) {
  const activity = require('../storage/activity.cjs')
  let last
  while (true) {
    const r = await service('/journal/' + project)
    if (!r.events && !(await service('/projects')).some(p => p.id === project)) throw Error('Unknown project.')
    const events = r.events || []
    const discussion = require('../voting/voting.cjs').summary(events)
    const disputes = disputeReport(events, discussion)
    if (op === 'disputes') {
      if (json) return out(disputes)
      console.log(totals(disputes))
      for (const row of disputes.decisions)
        console.log(
          '#' + row.id + ' · ' + row.source + (row.action ? ' · ' + row.action : '') + ' · ' + line(row.question)
        )
      return
    }
    const chain = activity.chainHead(events, r.running)
    if (op === 'status' && (json || !process.stdout.isTTY)) {
      return out({
        status: r.paused ? 'Paused' : r.status || 'Idle',
        workflow: r.workflow ?? activity.workflow(r),
        utilization: r.sessions?.at(-1)?.utilization,
        discussion,
        activity: chain,
        scores: (r.actors || []).map(a => ({ actor: a.id, ...activity.voteScore(events, a.id) })),
        agents: r.states,
        requests: r.requests ?? [],
        savedSteps: r.savedSteps ?? [],
        questions: r.questions,
        latest: events.at(-1)
      })
    }
    const { decisions, ...counts } = disputes
    const frame = {
      project,
      state: r.workflow?.state ?? activity.workflow(r).state,
      head: chain.head,
      checkpoint: chain.checkpoints.length,
      working: r.paused ? null : chain.working,
      disputes: counts,
      requests: r.requests ?? [],
      lastDispute: decisions.at(-1),
      questions: r.questions || []
    }
    const update = JSON.stringify(frame)
    if (last?.update !== update) {
      if (json) console.log(update)
      else {
        const now = frame.working ? ' → [NOW · ' + frame.working + ']' : ''
        console.log(line(frame.state + ' · [HEAD #' + frame.checkpoint + ' · ' + frame.head + ']' + now))
        for (const state of ['Generating', 'In flight', 'Queued']) {
          const ids = frame.requests.filter(x => x.state === state).map(x => 'A' + String(x.actor).padStart(2, '0'))
          if (ids.length) console.log('  ' + state + ' (' + ids.length + ')  ' + ids.join(' '))
        }
        if (!last || last.disputes.opened !== counts.opened || last.disputes.pending !== counts.pending)
          console.log(totals(counts))
        for (const q of frame.questions) {
          if (last?.questions.some(old => old.id === q.id)) continue
          console.log('Request ' + q.id + ' · ' + line(q.text))
          for (const option of q.options || []) console.log('  ' + line(option))
          console.log('  node agora.cjs answer ' + project + ' ' + q.id + ' "Your reply"')
        }
      }
      last = { ...frame, update }
    }
    if (op === 'status' || !r.running) return
    await new Promise(done => setTimeout(done, 1200))
  }
}
module.exports = { main, help, disputeReport }
