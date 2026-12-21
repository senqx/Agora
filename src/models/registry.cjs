'use strict'
// Model providers, bindings and the client used by the terminal commands.
const fs = require('node:fs'),
  path = require('node:path')
const { data } = require('../paths.cjs')
const config = path.join(data, 'agora.models.json')
function load() {
  return fs.existsSync(config)
    ? JSON.parse(fs.readFileSync(config, 'utf8').replace(/^\uFEFF/, ''))
    : { providers: [], bindings: [] }
}
function save(c) {
  require('../storage/storage.cjs').atomic(config, c)
}
function local(url) {
  let u
  try {
    u = new URL(url)
  } catch {
    throw Error('Use http://127.0.0.1:PORT/v1')
  }
  if (
    u.protocol !== 'http:' ||
    !['localhost', '127.0.0.1'].includes(u.hostname) ||
    !u.port ||
    Number(u.port) < 1024 ||
    u.pathname.replace(/\/$/, '') !== '/v1' ||
    u.username ||
    u.password ||
    u.hash ||
    u.search
  )
    throw Error('Use http://127.0.0.1:PORT/v1')
  return 'http://127.0.0.1:' + u.port + '/v1'
}
function resolve(team, actor, c = load()) {
  const candidates = ['A' + String(actor?.id ?? 0).padStart(2, '0'), actor?.role || 'Orchestrator', '*']
  for (const scope of [String(team), '*'])
    for (const target of candidates) {
      const b = c.bindings.find(b => b.team === scope && b.target === target)
      if (b) {
        const p = c.providers.find(p => p.name === b.provider)
        if (!p) throw Error('Missing provider ' + b.provider)
        return { provider: p.name, endpoint: local(p.url), model: b.model }
      }
    }
  throw Error('No model assigned for ' + candidates[0] + '. Set a default binding first.')
}
function auth(provider) {
  return process.env['AGORA_TOKEN_' + provider.toUpperCase()] || ''
}
async function models(p) {
  const key = auth(p.name)
  const res = await fetch(local(p.url) + '/models', {
    headers: key ? { Authorization: 'Bearer ' + key } : {},
    redirect: 'error',
    signal: AbortSignal.timeout(8000)
  })
  if (!res.ok) throw Error('HTTP ' + res.status)
  const list = (await res.json()).data
  if (!Array.isArray(list)) throw Error('Missing models list')
  return list.map(x => x.id)
}
// Every file a portable copy of the installation needs, relative to the installation root.
const runtime = [
  'agora.cjs',
  'package.json',
  'src/browser/challenges.cjs',
  'src/browser/checks.cjs',
  'src/browser/evidence.cjs',
  'src/browser/injected/grid.cjs',
  'src/browser/injected/harness.cjs',
  'src/browser/review.cjs',
  'src/chat/chat.cjs',
  'src/chat/plugins.cjs',
  'src/cli/bridge.cjs',
  'src/cli/cli.cjs',
  'src/cli/commands.cjs',
  'src/models/client.cjs',
  'src/models/public-models.cjs',
  'src/models/registry.cjs',
  'src/models/smoke.cjs',
  'src/models/usage.cjs',
  'src/paths.cjs',
  'src/server/hub.cjs',
  'src/server/lock.cjs',
  'src/server/pages.cjs',
  'src/server/routes.cjs',
  'src/server/server.cjs',
  'src/server/web.cjs',
  'src/storage/activity.cjs',
  'src/storage/audit.cjs',
  'src/storage/handoff.cjs',
  'src/storage/layout.cjs',
  'src/storage/recovery.cjs',
  'src/storage/storage.cjs',
  'src/team/assignments.cjs',
  'src/team/engine.cjs',
  'src/team/library.cjs',
  'src/team/optimizer.cjs',
  'src/team/roster.cjs',
  'src/team/setup.cjs',
  'src/team/simulator.cjs',
  'src/voting/disputes.cjs',
  'src/voting/investigation.cjs',
  'src/voting/prompts.cjs',
  'src/voting/voting.cjs',
  'src/workflow/ballots.cjs',
  'src/workflow/changes.cjs',
  'src/workflow/develop.cjs',
  'src/workflow/criteria.cjs',
  'src/workflow/plan.cjs',
  'src/workflow/prompts.cjs',
  'src/workflow/runtime.cjs',
  'src/workflow/scenarios.cjs',
  'src/workflow/submissions.cjs',
  'src/workflow/tasks.cjs',
  'src/workflow/workspace.cjs',
  ...['sizing', 'team-hub', 'team-lab', 'workspace'].map(name => 'web/' + name + '.html'),
  ...['brand', 'orchestrator', 'shared', 'smoke'].map(name => 'web/fragments/' + name + '.html'),
  ...['Iris-17-dark', 'Iris-17-light', 'Loading-dark', 'Loading-light'].map(
    name => 'web/assets/Agora-' + name + '.svg'
  ),
  ...[
    'fixtures/bench-engine.js',
    'fixtures/bench-game.html',
    'fixtures/bench-qa.cjs',
    'fixtures/browser-check.js',
    'index.html',
    'run.cjs',
    'fixtures/win.json',
    'worker.cjs'
  ].map(name => 'benchmarks/tideglass/' + name),
  'examples/cli-adapter.cjs',
  'examples/ollama-adapter.cjs'
]
function dashboardPort() {
  const port = Number(process.env.AGORA_PORT || 4317)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('AGORA_PORT must be between 1024 and 65535.')
  return port
}
function workspaceInstance(port) {
  const file = path.join(data, '.agora-runtime.lock')
  if (!fs.existsSync(file)) throw Error('Start this workspace first with node agora.cjs serve.')
  let lock
  try {
    lock = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    // An unreadable lock is reported below.
  }
  if (!lock?.instance || lock.port !== port)
    throw Error('Check the workspace folder and AGORA_PORT. Use the same installation in both terminals.')
  return lock.instance
}
function connect() {
  const port = dashboardPort(),
    url = 'http://127.0.0.1:' + port
  let instance
  return async function service(route, body) {
    instance ??= workspaceInstance(port)
    const headers = { 'X-Agora-Instance': instance }
    if (body) Object.assign(headers, { origin: url, 'Content-Type': 'application/json' })
    let r
    try {
      r = await fetch(url + route, {
        method: body ? 'POST' : 'GET',
        headers,
        redirect: 'error',
        body: body ? JSON.stringify(body) : undefined
      })
    } catch (e) {
      if (e.cause?.code === 'ECONNREFUSED')
        throw Error('No Agora server at ' + url + '. Start this workspace with node agora.cjs serve.')
      throw e
    }
    if (!r.headers.get('content-type')?.includes('application/json'))
      throw Error('Unexpected response. Check the Agora address and AGORA_PORT.')
    const result = await r.json()
    if (!r.ok) throw Error(result.error || 'Agora returned HTTP ' + r.status)
    return result
  }
}
module.exports = { connect, runtime, resolve, load, auth, local, models, save, dashboardPort }
