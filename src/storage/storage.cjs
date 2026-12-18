'use strict'
const zlib = require('node:zlib')
const fs = require('node:fs'),
  path = require('node:path')
const { data } = require('../paths.cjs')
function safe(...parts) {
  let here = data
  for (const part of parts) {
    if (!/^[\w.-]+$/.test(part) || part === '.' || part === '..') throw Error('Invalid storage path')
    here = path.join(here, part)
    if (fs.lstatSync(here, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error('Linked storage paths are not supported.')
  }
  return here
}
function dir(...parts) {
  const folder = safe(...parts)
  fs.mkdirSync(folder, { recursive: true })
  return folder
}
const number = id => {
  if (!Number.isSafeInteger(+id) || +id < 1) throw Error('Invalid identifier')
  return String(+id)
}
const project = id => safe('projects', number(id))
const journal = id => safe('projects', number(id), 'journal.json')
const artifact = (id, session, version) =>
  safe('projects', number(id), 'artifacts', number(session), 'v' + number(version) + '.html')
const catalog = () => safe('projects', 'index.json')
function migrate() {
  dir('projects')
  dir('library')
  function move(src, dst) {
    if (!fs.existsSync(src)) return
    if (fs.existsSync(dst)) throw Error('Conflicting legacy and current storage. Resolve duplicate data first.')
    fs.renameSync(src, dst)
  }
  const legacy = safe('Agora-projects.json')
  if (fs.existsSync(legacy) && fs.existsSync(catalog())) throw Error('Duplicate project index')
  const entries = fs.existsSync(legacy) ? legacy : catalog()
  if (!fs.existsSync(entries)) return
  for (const p of JSON.parse(fs.readFileSync(entries, 'utf8'))) {
    if (p.deleted) continue
    const id = number(p.id),
      staged = safe('projects', id + '.deleting')
    if (!fs.existsSync(project(id)) && fs.existsSync(staged)) move(staged, project(id))
    dir('projects', id)
    move(safe('Agora-project-' + id + '.json'), journal(id))
    move(safe('Agora-artifacts', id), safe('projects', id, 'artifacts'))
  }
  move(legacy, catalog())
}
function assigned(doc, a, groups) {
  const t = doc.targets
  return (
    doc.kind === 'skill' &&
    t &&
    (t.agents.includes(a.pet ?? a.id) ||
      t.roles.includes(a.role) ||
      groups.some(g => t.groups.includes(g.id) && g.members.includes(a.id)))
  )
}
// Derived local Markdown and assignment manifests. Only remove files listed in our previous manifest.
function publish(view) {
  const team = 'team-' + (view.id === 0 ? '0' : number(view.id)),
    files = {}
  dir('library', team, 'shared')
  const index = safe('library', team, 'manifest.json')
  const docs = (view.docs || []).filter(d => !d.archived && d.versions.length)
  const names = docs.map(
    d =>
      Buffer.from(d.name).toString('base64url').slice(0, 60) +
      '-' +
      require('node:crypto').createHash('sha256').update(d.name).digest('hex').slice(0, 12) +
      '.md'
  )
  docs.forEach((d, i) => (files['shared/' + names[i]] = d.versions.at(-1).text))
  for (const a of view.people) {
    const agent = 'A' + String(a.id).padStart(2, '0')
    dir('library', team, 'agents', agent)
    files['agents/' + agent + '/skills.json'] = JSON.stringify(
      docs.flatMap((d, i) => (assigned(d, a, view.groups) ? [{ name: d.name, path: '../../shared/' + names[i] }] : [])),
      null,
      2
    )
  }
  const before = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : { files: [] }
  // Store profile snapshots alongside skills. Preserve operator-created and edited files.
  const profiles = {}
  for (const a of [
    { id: 0, brief: view.managerBrief || 'Coordinate work and keep all ballots private. Do not vote.' },
    ...view.people
  ]) {
    if (!a.brief?.trim()) continue
    const agent = 'A' + String(a.id).padStart(2, '0'),
      key = 'agents/' + agent + '/init.md'
    dir('library', team, 'agents', agent)
    const dest = safe('library', team, 'agents', agent, 'init.md')
    const hash = s => require('node:crypto').createHash('sha256').update(s).digest('hex')
    const body = a.brief.trim() + '\n'
    if (fs.existsSync(dest) && hash(fs.readFileSync(dest, 'utf8')) !== before.profiles?.[key]) continue
    files[key] = body
    profiles[key] = hash(body)
  }
  function write(file, body) {
    if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === body) return
    const tmp = file + '.' + require('node:crypto').randomUUID() + '.tmp'
    fs.writeFileSync(tmp, body, { flag: 'wx' })
    fs.renameSync(tmp, file)
  }
  for (const [key, body] of Object.entries(files)) write(safe('library', team, ...key.split('/')), body)
  for (const key of before.files)
    if (!Object.hasOwn(files, key) && /^(shared\/[\w-]+\.md|agents\/A\d+\/skills\.json)$/.test(key)) {
      const old = safe('library', team, ...key.split('/'))
      if (fs.existsSync(old)) fs.unlinkSync(old)
    }
  write(
    index,
    JSON.stringify(
      {
        revision: view.revision,
        files: Object.keys(files),
        profiles,
        documents: docs.map((d, i) => ({ name: d.name, path: 'shared/' + names[i], author: d.versions.at(-1).author }))
      },
      null,
      2
    )
  )
}

// A snapshot contains the complete chain up to the checkpoint, including older sessions.
function snapshot(p, r, kind) {
  const folder = dir('projects', number(p.id), 'history')
  const key = kind + '-' + number(kind === 'session' ? r.sessions.at(-1).id : p.revision)
  const dest = safe('projects', number(p.id), 'history', key + '.json.gz')
  const tmp = path.join(folder, require('node:crypto').randomUUID() + '.tmp')
  const singleRounds = new Set(r.events.filter(e => e.type === 'Decision' && e.singleRound).map(e => e.decision))
  const performance = (r?.actors || []).map(a => {
    const byAgent = r.events.filter(e => e.actor === a.id)
    return {
      id: a.id,
      role: a.role,
      estimatedAccuracy: require('./activity.cjs').voteScore(r.events, a.id),
      ballots: byAgent.filter(e => e.type === 'Ballot' || (e.type === 'Initial ballot' && singleRounds.has(e.decision)))
        .length,
      submissions: byAgent.filter(e => e.type === 'Submitted').length,
      reviews: byAgent.filter(e => e.type === 'Review').length,
      approvedTasks: r.tickets.filter(t => t.owner === a.id && t.done).length
    }
  })
  const created = new Date().toISOString()
  const chain = structuredClone(ledger(p, r))
  if (kind !== 'session')
    appendBlock(chain, {
      type: kind === 'finish' ? 'Finished' : 'Archived',
      time: created,
      revision: p.revision,
      project: p.id
    })
  const payload = JSON.stringify({ schema: 2, created, project: p, journal: r, performance, chain })
  fs.writeFileSync(tmp, zlib.gzipSync(payload), { flag: 'wx', flush: true })
  try {
    // An archive or finish snapshot is taken before the project index is saved. If that
    // save failed, the retry reuses this revision, so replace the unreferenced copy.
    // A session snapshot is final and is never replaced.
    if (kind !== 'session') fs.rmSync(dest, { force: true })
    fs.copyFileSync(tmp, dest, fs.constants.COPYFILE_EXCL)
  } finally {
    fs.unlinkSync(tmp)
  }
}
function history(id, key) {
  const folder = safe('projects', number(id), 'history')
  const keys = fs.existsSync(folder)
    ? fs
        .readdirSync(folder)
        .filter(name => /^(session|finish|archive)-\d+\.json\.gz$/.test(name))
        .map(name => name.slice(0, -8))
    : []
  if (!key) return keys
  if (!keys.includes(key)) throw Error('Unknown checkpoint')
  const data = JSON.parse(zlib.gunzipSync(fs.readFileSync(safe('projects', number(id), 'history', key + '.json.gz'))))
  if (data.schema === 1) {
    data.chain = ledger(data.project, data.journal)
    data.reconstructed = true
  }
  if (data.schema === 2) {
    verify(data.chain)
    const journalHead = ledger(data.project, data.journal).head
    if (data.chain.blocks[data.journal ? data.journal.chain.blocks.length - 1 : 0].hash !== journalHead)
      throw Error('Archive and journal disagree')
  }
  return data
}

const suite = (id, session, stage, challenge) =>
  safe(
    'projects',
    number(id),
    'artifacts',
    number(session),
    challenge
      ? 'regression-' + number(challenge) + '.json'
      : stage
        ? 'stage-' + number(stage) + '.json'
        : 'acceptance.json'
  )

// Operator history only. Model prompts never consume the ledger or archive.
const sha = value => require('node:crypto').createHash('sha256').update(JSON.stringify(value)).digest('hex')
function appendBlock(chain, details) {
  const block = { index: chain.blocks.length, previous: chain.head, details }
  const hash = sha(block)
  chain.blocks.push({ ...block, hash })
  chain.head = hash
}
function verify(chain, expected) {
  if (chain?.schema !== 1 || !Array.isArray(chain.blocks) || !chain.blocks.length) throw Error('Invalid activity chain')
  let previous = null
  for (const [index, b] of chain.blocks.entries()) {
    if (b.index !== index || b.previous !== previous || sha({ index, previous, details: b.details }) !== b.hash)
      throw Error('Invalid activity block ' + index)
    previous = b.hash
  }
  if (chain.head !== previous || (expected && expected !== previous)) throw Error('Activity head mismatch')
  return previous
}
function milestone(e) {
  const titles = {
    Disputed: 'Decision disputed',
    'Dispute investigation': 'Independent check',
    'Team blocker': 'Blocker sent to orchestrator',
    'Blocker routed': 'Blocker assigned',
    'Blocker cleared': 'Blocker cleared',
    'Resolution proposed': 'Resolution proposed',
    'Resolution unavailable': 'Resolution vote incomplete',
    'Dispute resolved': 'Dispute resolved',
    Resumed: 'Session resumed',
    'Direction applied': 'Your direction applied',
    'Test verification': e.setupBlocked
      ? 'Setup blocked'
      : e.proof?.eligible
        ? 'Tests verified'
        : 'Tests returned to QA',
    Layout: 'Layout ready',
    'Stage plan': 'Development plan',
    'Stage started': 'Stage started',
    'Stage approved': 'Stage approved',
    Exploration: 'Agent exploration',
    'Action plan': 'Action plan',
    Consultation: 'Team feedback',
    'Plan ready': 'Plan ready',
    'Scope review': 'Component reviews',
    'Scope cleared': 'Scope cleared',
    'Skill proposal': 'Project skill',
    'Plan rationale': 'Plan revised',
    'Pilot failed': 'Pilot failed',
    'Repair comparison': 'Repair comparison',
    'Baseline checks': 'Baseline checks',
    'Candidate checks': 'Candidate checks',
    Voting: 'Proposed',
    Decision: e.yes ? 'Accepted' : 'Rejected',
    Assigned: 'Assigned',
    'Task completed': 'Task completed',
    'Tests approved': 'Tests approved',
    'Challenge validated': 'Regression confirmed',
    'Challenge dismissed': 'Challenge dismissed',
    'Test results': 'Test results',
    Submitted: 'Implementation submitted',
    Approved: 'Approved',
    Blocked: 'Blocked',
    Stopped: 'Stopped',
    Interrupted: 'Interrupted',
    'Ready for inspection': 'Ready for inspection',
    'Waiting for input': 'Input requested',
    'Input received': 'Input received',
    'Operator finding': 'Issue reported'
  }
  const type = titles[e.type]
  if (!type) return null
  const text =
    e.type === 'Submitted'
      ? 'Version ' + e.version + ' submitted for review'
      : e.type === 'Test results' && Array.isArray(e.results)
        ? (e.passedCount ?? e.results.filter(x => x.passed).length) + ' of ' + e.results.length + ' checks passed'
        : e.type === 'Tests approved'
          ? e.text.split(' · ')[0]
          : e.question || e.text || type
  const detail = {
    type,
    event: e.id,
    time: e.time,
    session: e.session,
    agent: e.maker ?? e.actor ?? 0,
    ticket: e.ticket,
    assignedTo: e.to,
    version: e.version,
    summary: text.slice(0, 400)
  }
  if (e.blocker) detail.blocker = e.blocker
  if (e.type === 'Voting' && e.proposal?.summary) {
    const summary = e.proposal.summary.trim()
    if (!/[{}<>]|^\x60\x60\x60/.test(summary)) detail.purpose = summary.split('\n')[0].slice(0, 220)
  }
  if (e.type === 'Decision') {
    detail.proposalEvent = e.decision
    detail.outcome = e.text
  }
  return detail
}
function ledger(p, r, validate = true) {
  const events = r?.events || [],
    saved = r?.chain
  if (saved && validate) verify(saved)
  const chain = !validate && saved ? saved : { schema: 1, algorithm: 'SHA-256', head: null, blocks: [] }
  if (!chain.blocks.length) {
    const old = saved?.blocks[0].details
    if (old && old.project !== p.id) throw Error('Wrong project')
    appendBlock(
      chain,
      old || {
        type: 'Instructions',
        agent: 0,
        project: p.id,
        team: p.team,
        name: p.name,
        brief: p.brief,
        criteria: p.criteria,
        time: p.history?.[0]?.time || events[0]?.time || null
      }
    )
  }
  const start = chain.blocks.at(-1).details.event || 0
  for (let i = start; i < events.length; i++) {
    const detail = milestone(events[i])
    if (detail) appendBlock(chain, detail)
  }
  if (saved && validate && saved.head !== chain.head) throw Error('Activity and journal disagree')
  if (r) r.chain = chain
  return chain
}

const profiles = view => {
  const result = {}
  for (const id of [0, ...view.people.map(a => a.id)]) {
    const file = safe('library', 'team-' + view.id, 'agents', 'A' + String(id).padStart(2, '0'), 'init.md')
    const stat = fs.lstatSync(file, { throwIfNoEntry: false })
    if (stat?.isFile() && stat.nlink === 1 && stat.size <= 256000) result[id] = fs.readFileSync(file, 'utf8')
  }
  return result
}

// The journal and its chain must advance together, including on restart.
function interrupt(p, r, time = new Date().toISOString()) {
  if (!r.running) return false
  if (r.recovery) require('./recovery.cjs').validate(p, r)
  ledger(p, r)
  const session = r.sessions.at(-1)
  r.running = false
  r.paused = false
  if (!r.recovery) r.questions = []
  if (r.recovery && ['Ready for inspection', 'Stopped', 'Blocked'].includes(r.events.at(-1)?.type)) {
    delete r.recovery
    delete r.recoveryHash
    session.end = time
    r.questions = []
    r.status = r.events.at(-1).type
    r.workflow = require('./activity.cjs').workflow(r)
    return true
  }
  r.status = 'Interrupted'
  if (session) session.end = time
  if (!r.recovery) for (const task of r.tickets) if (task.session === session?.id && !task.done) task.status = 'Blocked'
  const event = {
    id: r.events.length + 1,
    session: session?.id,
    time,
    type: 'Interrupted',
    text: r.recovery
      ? (session?.interruption ? session.interruption + ' ' : '') +
        'Session saved. Resume activity to continue from this checkpoint.'
      : 'The service restarted. No vote was inferred.'
  }
  require('./activity.cjs').transition(r, event)
  r.events.push(event)
  ledger(p, r, false)
  if (r.recovery) {
    r.workflow = require('./activity.cjs').workflow(r)
    require('./recovery.cjs').seal(r)
  }
  return true
}
function renameLocal(from, to) {
  for (let i = 0; ; i++) {
    try {
      return fs.renameSync(from, to)
    } catch (e) {
      if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** i)
    }
  }
}
// Name the damaged file. A bare parse error at startup gives the operator nothing to act on.
function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e
    throw Error('Cannot read ' + path.basename(file) + '. It is not valid JSON. Restore it from a backup.')
  }
}
function atomic(file, data) {
  atomicBytes(file, JSON.stringify(data))
}
function atomicBytes(file, bytes) {
  const temp = file + '.' + require('node:crypto').randomUUID() + '.tmp'
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', flush: true, mode: 0o600 })
    renameLocal(temp, file)
  } finally {
    fs.rmSync(temp, { force: true })
  }
}
module.exports = {
  safe,
  readJson,
  migrate,
  catalog,
  project,
  journal,
  artifact,
  dir,
  publish,
  assigned,
  snapshot,
  history,
  ledger,
  verify,
  milestone,
  interrupt,
  atomic,
  atomicBytes,
  renameLocal,
  suite,
  profiles
}
