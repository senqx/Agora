'use strict'
// Terminal commands. `serve` starts the service in this process. Every other command talks to it.
const fs = require('node:fs'),
  path = require('node:path')
const { root } = require('./paths.cjs')
const { connect, runtime, resolve, load, local, models, save, dashboardPort } = require('./registry.cjs')
async function main(args) {
  const [op, a, b, c, d] = args
  if (!op || ['help', '-h', '--help'].includes(op)) return help()
  if (op === 'doctor') {
    const absent = runtime.filter(file => !fs.statSync(path.join(root, file), { throwIfNoEntry: false })?.isFile())
    if (absent.length) throw Error('Incomplete installation. Missing ' + absent.join(', '))
    fs.accessSync(root, fs.constants.W_OK)
    const cfg = load()
    const port = dashboardPort()
    console.log('Dashboard files and writable workspace OK. Open http://127.0.0.1:' + port + '/ after starting Agora.')
    const found = require('./checks.cjs').browser()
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
  }
  if (op === 'bridge') return require('./bridge.cjs')(a, b)
  if (op === 'serve') {
    require('./server.cjs')
    return
  }
  const cfg = load()
  const service = connect()
  if (op === 'add') {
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
  }
  if (op === 'models') {
    const choices = cfg.providers.length
      ? cfg.providers
      : [
          { name: 'ollama', url: 'http://127.0.0.1:11434/v1' },
          { name: 'studio', url: 'http://127.0.0.1:1234/v1' }
        ]
    await Promise.all(
      choices.map(async p => {
        try {
          const ids = await models(p)
          console.log(p.name, p.url, JSON.stringify(ids))
          if (!ids.length) process.exitCode = 1
        } catch (e) {
          console.error(p.name, p.url, e.cause?.code || e.message)
          process.exitCode = 1
        }
      })
    )
    return
  }
  if (op === 'unbind') {
    const team = a || '*',
      target = b || '*'
    cfg.bindings = cfg.bindings.filter(x => x.team !== team || x.target !== target)
    save(cfg)
    return
  }
  if (op === 'remove') {
    if (cfg.bindings.some(x => x.provider === a)) throw Error('Remove this provider’s bindings first.')
    cfg.providers = cfg.providers.filter(x => x.name !== a)
    save(cfg)
    return
  }
  if (op === 'bind') {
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
  }
  if (op === 'teams')
    return console.table(
      (await service('/teams')).map(({ id, name, status, state, overview }) => ({
        id,
        name,
        status,
        state,
        agents: overview.agents
      }))
    )
  if (op === 'projects')
    return console.table(
      (await service('/projects')).map(({ id, name, status, team }) => ({
        id,
        name,
        status,
        team: team ?? 'Unassigned'
      }))
    )
  if (op === 'agents') {
    const state = await service('/team/' + Number(a) + '/state'),
      t = state.model.t
    return console.table(
      [null, ...t.agents.map(x => ({ id: x.id, role: t.roles[x.role] }))].map(x => {
        const item = { id: x?.id || 0, role: x?.role || 'Orchestrator' }
        try {
          return { ...item, ...resolve(a, x, cfg) }
        } catch {
          return { ...item, model: 'Unassigned' }
        }
      })
    )
  }
  const out = data => console.log(JSON.stringify(data, null, 2))
  if (op === 'public') {
    if (!a) return out(await service('/public-models'))
    if (!['start', 'stop'].includes(a) || !b) throw Error('Use public start MODEL or public stop MODEL.')
    return out(await service('/public-models', { op: a, id: b }))
  }
  if (op === 'smoke') {
    const route = '/teams/' + Number(a) + '/smoke'
    const state = await service(route)
    if (!b) return out(state)
    const request = { op: b, stamp: state.stamp }
    if (b === 'assign') {
      request.provider = c
      request.model = d
    }
    if (b === 'run' && d) {
      if (!['--distributed', '--individual'].includes(d)) throw Error('Use --distributed or --individual.')
      request.distributed = d === '--distributed'
    }
    if (b === 'run') request.cases = JSON.parse(fs.readFileSync(c, 'utf8').replace(/^\uFEFF/, ''))
    return out(await service(route, request))
  }
  if (op === 'launch') {
    const t = await service('/teams/' + Number(a))
    const acknowledge = b === '--reviewed' ? (await service('/teams/' + Number(a) + '/smoke')).reviewKey : undefined
    await service('/setup', { action: 'launch', id: t.id, version: t.version, acknowledge })
    return out({ id: t.id, status: 'live' })
  }
  if (op === 'team-new') {
    if (!a || args.length > 3 || (b && b !== '--draft')) throw Error('Use team-new FILE.json [--draft].')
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
    if (
      !spec.agents.length ||
      spec.agents.length % 2 !== 1 ||
      spec.agents.length > 101 ||
      !spec.agents.every(x => x.role && x.brief)
    )
      throw Error('Supply an odd roster with roles and briefs.')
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
  }
  if (op === 'project-new')
    return out(await service('/projects', { action: 'create', team: +a, name: b, brief: c, criteria: d }))
  if (['archive', 'finish', 'continue', 'delete-project'].includes(op)) {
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
  if (op === 'save-activity') {
    if (!b || args.length !== 3) throw Error('Use save-activity PROJECT FILE.agora.json')
    const bundle = await service('/activity/' + Number(a))
    fs.writeFileSync(b, JSON.stringify(bundle), { flag: 'wx', mode: 0o600 })
    return out({ file: b, head: bundle.data.journal.chain.head, private: true })
  }
  if (op === 'open-activity') {
    if (!a || (args.length !== 2 && (args.length !== 4 || b !== '--team' || !c)))
      throw Error('Use open-activity FILE.agora.json [--team NAME]')
    const bundle = JSON.parse(fs.readFileSync(a, 'utf8').replace(/^\uFEFF/, ''))
    return out(await service('/activity', { bundle, name: c }))
  }
  if (op === 'chain') return out(await service('/chain/' + Number(a)))
  if (op === 'history') return out(await service('/history/' + Number(a) + (b ? '/' + b : '')))
  if (op === 'answer') return out(await service('/local', { op: 'input', project: +a, request: +b, text: c }))
  if (op === 'chat' || op === 'apply' || op === 'reject') {
    const body = op === 'chat' ? { op: 'send', text: b } : { op, id: b }
    return out((await service('/orchestrator/' + Number(a) + '/' + Number(c || 0), body)).rows.at(-1))
  }
  if (op === 'library' || op === 'publish' || op === 'assign-skill') {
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
  if (op === 'repair') {
    if (!b?.trim()) throw Error('Supply one quoted bug report.')
    return console.log(await service('/local', { op: 'repair', registry: true, project: Number(a), feedback: b }))
  }
  if (op === 'run' || op === 'stop') {
    if (!Number.isSafeInteger(+a) || +a < 1) throw Error('Specify a project ID.')
    const options = args.slice(2)
    if (options.length) {
      const allowed =
        b === '--distributed' &&
        (options.length === 1 ||
          (options.length === 2 && ['--resume', '--audit-grid'].includes(c)) ||
          (options.length === 3 && ((c === '--interfaces' && !!d) || (c === '--resume' && d === '--audit-grid'))))
      if (op === 'stop' || !allowed) throw Error('Invalid ' + op + ' options. Run node agora.cjs help for usage.')
    }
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
  if (op === 'check') {
    const storage = require('./storage.cjs'),
      checks = require('./checks.cjs')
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
    const suite = fs.readFileSync(storage.suite(a, session, approved.final ? undefined : approved.milestone), 'utf8'),
      html = fs.readFileSync(storage.artifact(a, session, version), 'utf8')
    if (checks.hash(suite) !== approved.suiteHash || checks.hash(html) !== digest)
      throw Error('Test suite or artifact mismatch.')
    const results = await checks.run(suite, html)
    console.log(JSON.stringify({ session, version, results }, null, 2))
    if (results.some(x => !x.passed)) process.exitCode = 1
    return
  }
  if (op === 'audit') return out(require('./audit.cjs').audit(Number(a)))
  if (op === 'plugins') {
    const route = '/teams/' + Number(a) + '/plugins'
    if (!b) return out(await service(route))
    if (!['off', 'notify', 'chat'].includes(c)) throw Error('Choose off, notify or chat.')
    return out(await service(route, { id: b, enabled: c !== 'off', inbound: c === 'chat' }))
  }
  if (['pause', 'resume', 'recover', 'suspend'].includes(op)) {
    const project = Number(a)
    if (!Number.isSafeInteger(project) || project < 1) throw Error('Specify a project ID.')
    const r = await service('/journal/' + project)
    if (op === 'recover' ? !r.workflow?.actions.includes('recover') : !r.running)
      throw Error('This session cannot ' + op + '.')
    return out(await service('/local', { op, project, registry: true, session: r.sessions.at(-1).id }))
  }
  if (op === 'watch') {
    const { chainHead } = require('./activity.cjs')
    let last = ''
    while (true) {
      const r = await service('/journal/' + Number(a))
      const chain = chainHead(r.events || [], r.running)
      const line = r.paused
        ? 'Paused · ' + chain.head
        : chain.checkpoints
            .slice(-4, -1)
            .map(c => c.title + ' → ')
            .join('') +
          '[HEAD · ' +
          chain.head +
          ']' +
          (chain.working ? ' → [NOW · ' + chain.working + ']' : ' · ' + r.status)
      if (line !== last) console.log(line.replace(/[\x00-\x1f\x7f-\x9f]/g, ' '))
      last = line
      if (!r.running) return
      await new Promise(done => setTimeout(done, 1200))
    }
  }
  if (op === 'status') {
    const r = await service('/journal/' + Number(a))
    console.log(
      JSON.stringify(
        {
          status: r.paused ? 'Paused' : r.status,
          workflow: r.workflow,
          utilization: r.sessions?.at(-1)?.utilization,
          discussion: require('./voting.cjs').summary(r.events || []),
          activity: require('./activity.cjs').chainHead(r.events || [], r.running),
          scores: (r.actors || []).map(a => ({ actor: a.id, ...require('./activity.cjs').voteScore(r.events, a.id) })),
          agents: r.states,
          questions: r.questions,
          latest: r.events?.at(-1)
        },
        null,
        2
      )
    )
    return
  }
  throw Error('Unknown command. Run node agora.cjs help for usage.')
}
function help() {
  console.log(`Agora  ·  node agora.cjs COMMAND

Start here
  doctor                         Check this installation
  serve                          Start Team Hub and the local API
  models                         Discover models on local providers
  add NAME URL                   Register a loopback /v1 endpoint
  bind NAME MODEL [TEAM [ROLE_OR_A01]]
  unbind [TEAM [TARGET]]         Remove a model assignment
  remove NAME                    Remove an unused provider
  bridge ADAPTER [PORT]          Run a trusted local adapter

With the server running in this workspace
  public [start|stop ID]         Manage built-in models
  teams                          List teams
  agents TEAM                    Show roles and model assignments
  team-new FILE.json [--draft]   Import roles and agent instructions
  smoke TEAM [suggest|run CASES.json [--distributed|--individual]|assign PROVIDER MODEL|stop]
  launch TEAM [--reviewed]
  projects                       List projects and team IDs
  project-new TEAM NAME BRIEF CRITERIA
  chat TEAM TEXT [PROJECT]
  apply TEAM TOKEN [PROJECT]     Approve a proposed action
  reject TEAM TOKEN [PROJECT]    Decline a proposed action
  answer PROJECT REQUEST TEXT

Development
  run PROJECT [--distributed]
  run PROJECT --distributed --interfaces FILE.json
  run PROJECT --distributed [--resume] [--audit-grid]
  status PROJECT                 Show a snapshot
  watch PROJECT                  Follow the activity chain
  pause PROJECT | resume PROJECT | stop PROJECT
  suspend PROJECT | recover PROJECT   Save and restore an interrupted session
  save-activity PROJECT FILE.agora.json   Private restart data, including ballots
  open-activity FILE.agora.json [--team NAME]   Preview or restore with a new team
  repair PROJECT "BUG REPORT"
  chain PROJECT | history PROJECT [KEY]
  finish PROJECT | archive PROJECT | continue PROJECT
  delete-project PROJECT NAME
  check PROJECT [SESSION [VERSION]]   Rerun approved tests locally
  audit PROJECT                  Verify ballots, decisions and file hashes

Team resources
  library TEAM
  publish TEAM FILE [skill]
  assign-skill TEAM NAME TARGETS_JSON
  plugins TEAM [ID off|notify|chat]

Use the same installation and AGORA_PORT in both terminals.
See README.md for setup and docs/operator-guide.md for examples.`)
}
module.exports = { main, help }
