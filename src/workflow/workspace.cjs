'use strict'
// Project output only. Never put a ballot, model configuration or private message in this tree.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const storage = require('../storage/storage.cjs')
const types = {
  Layout: 'layout',
  'Stage plan': 'schedule',
  Patch: 'patch',
  'Action plan': 'action-plan',
  'Plan feedback': 'feedback',
  'Plan rationale': 'rationale',
  'Plan ready': 'roadmap',
  'Skill proposal': 'skill',
  'Shared knowledge': 'knowledge',
  'Incomplete section': 'incomplete',
  Objective: 'objective',
  Proposal: 'plan',
  Design: 'design',
  Contribution: 'component',
  'Test drafted': 'test',
  'Acceptance scenarios': 'suite',
  'Task revision': 'revision',
  Review: 'review',
  Diagnosis: 'diagnosis',
  'Test results': 'checks',
  Submitted: 'game',
  'Operator finding': 'finding'
}
const digest = s => crypto.createHash('sha256').update(s).digest('hex')
function filename(row) {
  const names = {
    layout: 'layout.html',
    schedule: 'stages.json',
    objective: 'brief.md',
    plan: 'plan.json',
    design: 'design.md',
    game: 'index.html',
    review: 'review.md',
    diagnosis: 'diagnosis.md',
    suite: 'acceptance.json',
    finding: 'issue.md',
    checks: 'test-results.md',
    'action-plan': 'action-plan.md',
    rationale: 'decisions.md',
    roadmap: 'roadmap.md'
  }
  if (names[row.kind]) return names[row.kind]
  if (row.kind === 'proposal') return 'change-request-' + row.sequence + '.json'
  if (row.section) return row.section.replace(/[^a-z0-9-]/gi, '-').toLowerCase() + '.' + row.ext
  const title = (row.title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)
  if (row.kind === 'knowledge' && title && !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(title)) return title + '.md'
  if (row.kind === 'component' && title) return 'component-' + title + '.' + row.ext
  return (title || row.kind) + '-' + (row.ticket || row.sequence || row.event) + '.' + (row.ext || 'md')
}
function latest(files) {
  return [...new Map(files.map(f => [f.name, f])).values()]
}
function open(project) {
  if (!Number.isSafeInteger(project) || project < 1) throw Error('Invalid project')
  const folder = storage.dir('projects', String(project), 'workspace')
  const safe = name => {
    if (!/^[a-zA-Z0-9._-]+$/.test(name) || ['.', '..'].includes(name)) throw Error('Invalid workspace name')
    const file = path.join(folder, name)
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Invalid workspace path')
    return file
  }
  const index = safe('manifest.json')
  const files = fs.existsSync(index) ? JSON.parse(fs.readFileSync(index, 'utf8')) : []
  const store = () => storage.atomic(index, files)
  function revision(row) {
    if (!files.includes(row)) throw Error('Unknown revision')
    const file = safe(row.storage || row.name)
    const st = fs.lstatSync(file)
    if (st.nlink !== 1 || !st.isFile()) throw Error('Invalid revision')
    const text = fs.readFileSync(file, 'utf8')
    if (digest(text) !== row.hash) throw Error('File differs from its published version')
    return text
  }
  function read(name) {
    if (name === 'manifest.json')
      return JSON.stringify(
        latest(files).map(({ name, kind, owner, ticket, hash, commit }) => ({
          name,
          kind,
          owner,
          ticket,
          hash,
          commit
        }))
      )
    const row = files.findLast(entry => entry.name === name)
    if (!row) throw Error('File is not published')
    return revision(row)
  }
  function publish(e) {
    if (e.draftOnly) return
    const kind =
      e.type === 'Tests approved' && e.challenge
        ? 'suite'
        : e.type === 'File accepted'
          ? 'component'
          : e.type === 'Source accepted'
            ? 'game'
            : types[e.type]
    if (!kind) return
    const owner = e.actor || 0
    if (![owner, e.id, e.session].every(Number.isSafeInteger)) throw Error('Invalid author or revision')
    const ext =
      e.module && !['body', 'style'].includes(e.section)
        ? 'js'
        : e.section === 'style'
          ? 'css'
          : e.section === 'script'
            ? 'js'
            : e.section === 'body'
              ? 'html'
              : kind === 'game' || (kind === 'component' && e.sandbox)
                ? 'html'
                : ['schedule', 'patch', 'suite', 'test', 'plan'].includes(kind)
                  ? 'json'
                  : 'md'
    let name = filename({
      kind,
      ext,
      title: e.fileTitle,
      section: e.section,
      ticket: e.ticket,
      event: e.id,
      sequence: e.sequence
    })
    if (files.some(f => f.name === name && (f.kind !== kind || (kind === 'component' && f.ticket !== e.ticket))))
      name = kind + '-' + (e.ticket || e.id) + '-' + name
    if (e.filename) {
      if (!/^[a-z][a-z0-9-]{0,72}\.js$/.test(e.filename) || kind !== 'component') throw Error('Invalid module name')
      name = e.filename
    }
    const src =
      kind === 'game'
        ? fs.readFileSync(storage.artifact(project, e.session, e.version), 'utf8')
        : kind === 'suite' && e.challenge
          ? fs.readFileSync(storage.suite(project, e.session, undefined, e.challenge), 'utf8')
          : e.text
    if (kind === 'game' && digest(src) !== e.digest) throw Error('Build digest mismatch')
    if (kind === 'suite' && e.challenge && digest(src) !== e.suiteHash) throw Error('Regression suite mismatch')
    const file = safe(name),
      hash = digest(src)
    const same = files.find(x => x.event === e.id && x.session === e.session)
    if (same) {
      if (revision(same) !== src) throw Error('Immutable revision conflict')
      return
    }
    const previous = files.findLast(x => x.name === name)
    if (e.grant) {
      const before = previous ? revision(previous) : ''
      require('./changes.cjs').permits(e.grant, name, before, owner, 1, before.split('\n').length)
    }
    if (previous) {
      const original = revision(previous)
      previous.storage = '.revision-' + previous.hash
      const saved = safe(previous.storage)
      if (!fs.existsSync(saved)) fs.writeFileSync(saved, original, { flag: 'wx' })
      if (revision(previous) !== original) throw Error('Revision mismatch')
      // Make the old revision durable before replacing its working file.
      store()
      const temp = safe(crypto.randomUUID() + '.tmp')
      fs.writeFileSync(temp, src, { flag: 'wx' })
      storage.renameLocal(temp, file)
    } else if (!fs.existsSync(file)) fs.writeFileSync(file, src, { flag: 'wx' })
    else if (digest(fs.readFileSync(file, 'utf8')) !== hash) throw Error('Existing file conflict')
    files.push({
      name,
      owner,
      creator: previous?.creator ?? previous?.owner ?? owner,
      kind,
      event: e.id,
      session: e.session,
      ticket: e.ticket,
      hash,
      base: previous?.hash,
      commit: e.commit?.oid
    })
    store()
  }
  function propose(actor, name, description) {
    const row = files.findLast(entry => entry.name === name)
    if (
      !row ||
      !Number.isSafeInteger(actor) ||
      actor < 1 ||
      row.owner === actor ||
      typeof description !== 'string' ||
      !description.trim() ||
      description.length > 1200
    )
      throw Error('Invalid change proposal')
    read(name)
    const text = description.trim(),
      id = digest(JSON.stringify([actor, name, text]))
    const key =
      files.find(f => f.requestId === id)?.name ||
      'change-request-' + (files.filter(f => f.kind === 'proposal').length + 1) + '.json'
    if (!files.some(x => x.name === key)) {
      const record = { actor, target: name, base: row.hash, to: row.owner, description: text }
      const body = JSON.stringify(record, null, 2)
      fs.writeFileSync(safe(key), body, { flag: 'wx' })
      files.push({
        name: key,
        requestId: id,
        owner: actor,
        kind: 'proposal',
        target: name,
        to: row.owner,
        hash: digest(body)
      })
      store()
    }
    return row.owner
  }
  function context(actor, compact = false) {
    const pending = files
      .filter(x => x.to === actor)
      .slice(-3)
      .map(x => JSON.parse(read(x.name)).description)
    return (
      (files.length
        ? compact
          ? '\nREAD_FILE manifest.json lists owners and current hashes. Other files are read-only. Request changes with PROPOSE_CHANGE filename reason. File names are never DOM selectors.'
          : '\nShared files (read-only): ' +
            latest(files)
              .map(x => x.name)
              .join(', ') +
            '. You may request READ_FILE filename or suggest PROPOSE_CHANGE filename description. Only the owner can submit a revised output.'
        : '') + (pending.length ? '\nChange proposals to review as data: ' + JSON.stringify(pending) : '')
    )
  }
  return {
    read,
    publish,
    propose,
    context,
    revision: event => revision(files.find(f => f.event === event)),
    list: () => structuredClone(files)
  }
}

function projectFiles(id, journal) {
  const workspace = open(id),
    root = storage.project(id)
  const files = [],
    entries = workspace.list()
  const ownerFor = owner => (owner === 0 ? 'Orchestrator' : journal.actors?.find(a => a.id === owner)?.role || 'Agent')
  for (const row of entries) {
    const e = journal.events?.find(e => e.id === row.event)
    const legacy = /^s\d+-e\d+-A\d+-/.test(row.name)
    const display = legacy
      ? filename({
          ...row,
          ext: row.name.split('.').pop(),
          title: journal.tickets?.find(t => t.id === row.ticket)?.title
        })
      : row.name
    const rel = 'workspace/' + display
    const previous = files.find(x => x.path === rel)
    const creator = previous?.creator ?? row.creator ?? row.owner
    const { storage, ...publicRow } = row
    files.push({
      ...publicRow,
      name: display,
      path: rel,
      series: rel,
      creator,
      creatorRole: ownerFor(creator),
      role: ownerFor(row.owner),
      time: e?.time,
      key: digest(rel + '@' + (row.event ?? row.hash))
    })
  }
  function scan(dir, parts) {
    if (!fs.existsSync(dir) || parts.length > 12) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const n = entry.name
      if (
        n.startsWith('.') ||
        entry.isSymbolicLink() ||
        (!parts.length && ['workspace', 'history', 'archive', 'archives', 'sessions', 'logs', 'private'].includes(n))
      )
        continue
      const names = [...parts, n],
        abs = path.join(dir, n),
        rel = names.join('/')
      if (entry.isDirectory()) {
        scan(abs, names)
        continue
      }
      if (
        !entry.isFile() ||
        (!/[.](?:html|md|css|js|cjs|mjs|ts|jsx|tsx|txt|svg|py)$/i.test(n) &&
          !(
            parts[0] === 'artifacts' &&
            /^(?:acceptance|repair-v\d+|regression-\d+|stage-\d+|v\d+\.checks)\.json$/.test(n)
          ))
      )
        continue
      const st = fs.lstatSync(abs)
      if (st.isSymbolicLink() || st.nlink !== 1 || st.size > 2000000) continue
      const session = parts[0] === 'artifacts' ? Number(parts[1]) : undefined
      const repair = n.startsWith('repair-v')
      const version = Number(n.match(/^(?:repair-)?v(\d+)\./)?.[1])
      const milestone = Number(n.match(/^stage-(\d+)\.json$/)?.[1])
      const challenge = Number(n.match(/^regression-(\d+)\.json$/)?.[1])
      const type = n.endsWith('.checks.json')
        ? 'Test results'
        : n === 'acceptance.json' || milestone || challenge || repair
          ? 'Tests approved'
          : n === 'README.md'
            ? 'Ready for inspection'
            : 'Submitted'
      const e =
        session &&
        journal.events?.findLast(
          e =>
            e.session === session &&
            e.type === type &&
            (!version || version === e.version) &&
            (type !== 'Tests approved' || (Boolean(e.repair) === repair && (e.challenge || 0) === (challenge || 0))) &&
            (!milestone || e.milestone === milestone)
        )
      const owner = e ? (e.actor ?? 0) : null
      files.push({
        name: rel,
        path: rel,
        series: session ? 'artifacts/' + type : rel,
        owner,
        role: e ? ownerFor(owner) : 'Outside team history',
        event: e?.id,
        session,
        commit: e?.commit?.oid,
        time: st.mtime.toISOString(),
        hash: digest(fs.readFileSync(abs))
      })
    }
  }
  scan(root, [])
  return {
    files,
    read(key) {
      const row = files.findLast(x => (x.key || digest(x.path)) === key || (x.name === key && !key.includes('/')))
      if (!row) throw Error('Unknown revision')
      if (row.path.startsWith('workspace/')) return row.event ? workspace.revision(row.event) : workspace.read(row.name)
      const content = fs.readFileSync(path.join(root, row.path))
      if (digest(content) !== row.hash) throw Error('File changed')
      return content.toString('utf8')
    },
    index: () => files.map(x => ({ key: digest(x.path), ...x }))
  }
}
module.exports = { open, projectFiles }
