'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const sha = x => require('node:crypto').createHash('sha256').update(x).digest('hex')
// The installation root holds agora.cjs. Runs are complete copies of it under runs/NAME.
const root = path.resolve(__dirname, '../..')
const read = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const save = (f, x) => fs.writeFileSync(f, JSON.stringify(x, null, 2) + '\n')
const seed = read(path.join(__dirname, 'Estuary.json'))
const base = read(path.join(__dirname, 'Historical.json'))
const { runtime } = require('../../src/models/registry.cjs')
function folder(name) {
  assert(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(name || ''), 'Choose a short run name using letters, digits, _ and -')
  return path.join(root, 'runs', name)
}
function create(name) {
  const d = folder(name)
  fs.mkdirSync(path.dirname(d), { recursive: true })
  assert(!fs.existsSync(d), 'Run already exists. Choose a new name.')
  fs.mkdirSync(d)
  const copy = relative => {
    fs.mkdirSync(path.dirname(path.join(d, relative)), { recursive: true })
    fs.copyFileSync(path.join(root, relative), path.join(d, relative))
  }
  // Fixture sources and their handoff notes. Generated output and releases stay behind.
  for (const fixture of ['benchmarks/tideglass', 'benchmarks/tideglass/fixtures'])
    for (const entry of fs.readdirSync(path.join(root, fixture), { withFileTypes: true }))
      if (entry.isFile() && /\.(?:js|cjs|html|md|txt|json)$/.test(entry.name)) copy(fixture + '/' + entry.name)
  fs.mkdirSync(path.join(d, 'data'))
  for (const f of [...runtime, 'benchmarks/estuary/Estuary.json', 'benchmarks/estuary/preflight.cjs']) copy(f)
  save(path.join(d, 'data', 'Agora-teams.json'), [seed.team])
  save(path.join(d, 'data', 'Agora-team-1.json'), seed.state)
  seed.project.history = [{ time: new Date().toISOString(), text: 'Estuary benchmark initialized from v0.1.0' }]
  save(path.join(d, 'data', 'Agora-projects.json'), [seed.project])
  save(path.join(d, 'checks.json'), {
    notes: '',
    checks: base.checks.map(c => ({ test: c.test, passed: null, seen: '' }))
  })
  console.log('Created', d, '\ncd runs/' + name + '\nnode agora.cjs serve')
}
function report(name) {
  const d = folder(name),
    file = f => path.join(d, f)
  assert(fs.existsSync(file('data/projects/1/journal.json')), 'Start project 1 in ' + name + ' first')
  const journal = read(file('data/projects/1/journal.json'))
  assert(!journal.running, 'Wait for the run to stop before reporting')
  const audit = JSON.parse(
    execFileSync(process.execPath, [file('src/storage/audit.cjs'), '1'], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true
    })
  )
  const observations = read(file('checks.json'))
  assert.deepEqual(
    observations.checks.map(c => c.test),
    base.checks.map(c => c.test),
    'Preserve check names and order'
  )
  for (const c of observations.checks) {
    assert([null, true, false].includes(c.passed), 'Use true, false or null for passed')
    if (c.passed !== null) assert(typeof c.seen === 'string' && c.seen.trim(), 'Record evidence for ' + c.test)
  }
  const digest = audit.files.at(-1)?.sha256
  const tested = observations.checks.some(c => c.passed !== null)
  if (tested)
    assert(
      digest && observations.sha256 === digest,
      'Missing or changed artifact. Use the latest SHA-256 and retest before reporting.'
    )
  if (!tested && digest) {
    observations.sha256 = digest
    save(file('checks.json'), observations)
  }
  const actors = seed.state.s.agents.map(a => ({ id: a.id, role: seed.state.s.roles[a.role], brief: a.brief }))
  const project = read(file('data/projects/index.json')).find(p => p.id === 1)
  const inputMatches =
    project?.brief === seed.project.brief &&
    project?.criteria === seed.project.criteria &&
    JSON.stringify(journal.actors.map(({ id, role, brief }) => ({ id, role, brief }))) === JSON.stringify(actors)
  const code = runtime.map(f => [f, sha(fs.readFileSync(file(f), 'utf8').replace(/\r\n/g, '\n'))])
  const sessions = journal.sessions.map(s =>
    s.assignments.map(({ actor, model, provider }) => ({ actor, model, provider }))
  )
  const result = {
    name,
    version: '0.1.0',
    inputMatches,
    codeHash: sha(JSON.stringify(code)),
    sessions,
    audit,
    observations
  }
  save(file('report.json'), result)
  const phase = k => Math.round(audit.sessions.reduce((t, s) => t + s.phaseMilliseconds[k], 0) / 1000)
  const files = audit.files
  const measured = observations.checks.filter(c => c.passed !== null)
  const status = audit.sessions.at(-1)?.last
  return {
    run: name,
    sessions: sessions.length,
    seconds: Math.round(
      audit.sessions.reduce((t, s) => t + Object.values(s.phaseMilliseconds).reduce((a, b) => a + b, 0), 0) / 1000
    ),
    voteSec: phase('voting'),
    writeSec: phase('writing'),
    rounds: audit.completed,
    partial: audit.incomplete.length,
    files: files.length,
    passed: measured.filter(c => c.passed).length,
    checked: measured.length,
    status,
    samePreset: inputMatches && sessions.length === 1,
    code: result.codeHash.slice(0, 10)
  }
}
function main([op, ...names]) {
  if (op === 'new' && names.length === 1) return create(names[0])
  if (op === 'compare' && names.length) {
    const rows = names.map(report)
    console.table(rows)
    console.log('Check the latest artifact independently. Unchecked tests are unknown.')
    if (rows.some(r => !r.samePreset) || new Set(rows.map(r => r.code)).size > 1)
      console.warn('Check input, session count and code differences before comparing runs.')
    return
  }
  throw Error(
    'Use node benchmarks/estuary/benchmark.cjs new NAME or node benchmarks/estuary/benchmark.cjs compare NAME [NAME ...]'
  )
}
try {
  main(process.argv.slice(2))
} catch (e) {
  console.error(e.message)
  process.exitCode = 1
}
