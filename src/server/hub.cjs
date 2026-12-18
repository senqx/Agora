'use strict'
// Workspace state: teams, projects, development sessions and the services that act on them.
const fs = require('node:fs'),
  pathLib = require('node:path')
const { data, tideglass } = require('../paths.cjs')
const { requireThat, readBody } = require('./web.cjs')
const { newMesh, routeFor, trimMesh, changeMesh, methods, checkSwarm, valid } = require('../team/simulator.cjs')
const { planFor, conversation, answer, goodText, freeRole, buildRoster, assessDraft } = require('../team/setup.cjs')
const { createEngine } = require('../team/engine.cjs')
const { proposeRoster } = require('../team/roster.cjs')
const recovery = require('../storage/recovery.cjs')
const crypto = require('node:crypto')
const assignments = require('../team/assignments.cjs')
const activity = require('../storage/activity.cjs')
const storage = require('../storage/storage.cjs')
const handoff = require('../storage/handoff.cjs')
const registry = require('../models/registry.cjs')
const usage = require('../models/usage.cjs')
const publicModels = require('../models/public-models.cjs')
const smokeTests = require('../models/smoke.cjs')
const plugins = require('../chat/plugins.cjs')
const assistant = require('../chat/chat.cjs')
const voting = require('../voting/voting.cjs')
const disputes = require('../voting/disputes.cjs')
const planning = require('../workflow/plan.cjs')
const projectFiles = require('../workflow/workspace.cjs')
const checks = require('../browser/checks.cjs')
// Loaded on use so that a test can replace the development worker.
const developer = () => require('../workflow/develop.cjs')
function createHub({ host, instance, pages }) {
  storage.migrate()
  const indexFile = pathLib.join(data, 'Agora-teams.json'),
    legacy = pathLib.join(data, 'Agora-state.json')
  const engines = new Map(),
    teams = storage.readJson(indexFile, [])
  const control = id => ({ id: 'orchestrator', role: 'Orchestrator', team: id })
  const { atomic, renameLocal } = storage
  const settingsFile = pathLib.join(data, 'Agora-preferences.json')
  let teamLimit = storage.readJson(settingsFile, { teamLimit: 5 }).teamLimit
  function preferences(c) {
    if (c) {
      requireThat(Number.isSafeInteger(c.teamLimit) && c.teamLimit >= 1, 'Enter a positive whole number.')
      atomic(settingsFile, { teamLimit: c.teamLimit })
      teamLimit = c.teamLimit
    }
    return { teamLimit }
  }
  function teamState(id, status, stats) {
    const dev = developmentFor(id)
    if (status === 'draft') return 'Setup'
    if (dev?.running) return dev.workflow?.state || 'Working'
    if (smoke.active.has(id)) return 'Working'
    if (stats.paused) return 'Paused'
    if (stats.active) return 'Working'
    if (
      dev?.status === 'Active' &&
      ['Blocked', 'Interrupted', 'Stopped', 'Ready for inspection'].includes(dev.workflow?.state)
    )
      return dev.workflow.state
    if (projects.some(p => !p.deleted && p.team === id && p.status === 'Clarifying')) return 'Waiting'
    return engines.has(id) ? 'Idle' : 'Off'
  }
  function storeTeams() {
    atomic(indexFile, teams)
  }
  if (!fs.existsSync(indexFile) && fs.existsSync(legacy)) {
    teams.push({
      id: 1,
      name: 'My first team',
      purpose: 'Existing Agora simulation',
      channel: 'chat',
      status: 'live',
      legacy: true,
      version: 1,
      orchestrator: control(1)
    })
    storeTeams()
  }
  const teamFile = t => (t.legacy ? legacy : pathLib.join(data, 'Agora-team-' + t.id + '.json'))
  function bootstrap(t) {
    let file = teamFile(t)
    if (!fs.existsSync(file) && fs.existsSync(file + '.deleting')) renameLocal(file + '.deleting', file)
    requireThat(fs.existsSync(file), 'Missing team state')
    engines.set(
      t.id,
      createEngine(file, t, () => developmentFor(t.id), engineContext)
    )
  }
  // A team engine reads hub state through this narrow view.
  const engineContext = { host, pages, shelf, shared, projects: () => projects }
  for (let t of teams) if (t.status === 'live') bootstrap(t)
  function describe(t) {
    let e = engines.get(t.id)
    const { library, ...info } = t
    if (e) return { ...info, stats: e.summary() }
    return {
      ...info,
      interview: conversation(t),
      proposal: t.channel ? t.suggested?.roles || planFor(t).proposal : [],
      gate: assessDraft(t)
    }
  }
  function topology(t) {
    const engine = engines.get(t.id),
      mesh = engine?.channels() || t.mesh || newMesh()
    const colors = engine ? engine.roleColors() : t.roles.map(x => x.color)
    const roles = engine ? engine.roleNames() : t.roles.map(x => x.name)
    const nodes = teamPeople(t).map(({ id, role }) => {
      const color = colors[roles.indexOf(role)]
      return { id, role, color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#778699' }
    })
    return {
      nodes,
      groups: mesh.groups.map(({ id, lead, members }) => ({ id, lead, members })),
      links: mesh.links,
      direct: mesh.direct,
      full: mesh.full
    }
  }
  function list() {
    return teams
      .filter(t => t.status !== 'deleted')
      .map(t => {
        const { id, name, status, purpose, channel } = t
        let stats = engines.get(id)?.summary() || assessDraft(t)
        return {
          id,
          name,
          status,
          purpose,
          channel,
          stats,
          topology: topology(t),
          overview: assignments.overview(id, teamPeople(t)),
          state: teamState(id, status, stats),
          running: !!developmentFor(id)?.running
        }
      })
  }
  function teamPeople(t) {
    return (
      engines.get(t.id)?.people() ||
      t.members.map((a, i) => ({ id: i + 1, pet: a.pet, role: t.roles[a.role].name, brief: a.brief }))
    )
  }
  function shared(t) {
    return (t.library?.docs || [])
      .filter(x => !x.archived && x.versions.length)
      .map(x => ({
        name: x.name,
        kind: x.kind,
        version: x.versions.length,
        targets: x.targets,
        creator: { agent: x.versions[0].agent, pet: x.versions[0].pet }
      }))
  }
  function shelf(t) {
    const engine = engines.get(t.id),
      mesh = engine?.channels() || t.mesh || newMesh()
    const people = teamPeople(t),
      roles = engine ? engine.roleNames() : t.roles.map(r => r.name)
    return {
      id: t.id,
      name: t.name,
      status: t.status,
      managerBrief: t.managerBrief,
      people,
      roles,
      groups: mesh.groups,
      meshVersion: mesh.version,
      policy: engine ? engine.policyRevision() : t.version,
      ...(t.library || { revision: 0, docs: [] })
    }
  }
  for (const t of teams) if (t.status !== 'deleted') storage.publish(shelf(t))
  function libraryCommand(t, c) {
    let lib = structuredClone(t.library || { revision: 0, docs: [] })
    requireThat(c.revision === lib.revision, 'Library changed. Reopen the library to see the latest version.')
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    requireThat(
      /^[^<>:"/\\|?*\x00-\x1F]{1,110}\.md$/i.test(name),
      'Choose a Markdown filename without path separators.'
    )
    let doc = lib.docs.find(x => x.name.toLowerCase() === name.toLowerCase())
    if (!doc) {
      requireThat(['skill', 'note'].includes(c.kind) && ['save', 'propose'].includes(c.op), 'Unknown document.')
      doc = { name, kind: c.kind, versions: [] }
      lib.docs.push(doc)
    }
    const time = new Date().toISOString()
    if (c.op === 'assign') {
      requireThat(
        doc.kind === 'skill' && doc.versions.length && !doc.archived,
        'Only published skills can be assigned.'
      )
      const view = shelf(t)
      requireThat(
        c.meshVersion === view.meshVersion && c.policy === view.policy,
        'Team changed. Reopen the library before assigning skills.'
      )
      const valid = {
        agents: view.people.map(a => a.pet ?? a.id),
        groups: view.groups.map(g => g.id),
        roles: view.roles
      }
      const targets = {}
      for (const [key, allowed] of Object.entries(valid)) {
        const ids = c.targets?.[key]
        requireThat(
          Array.isArray(ids) && ids.length <= allowed.length && ids.every(id => allowed.includes(id)),
          'Choose valid targets from this team.'
        )
        targets[key] = [...new Set(ids)]
      }
      doc.targets = targets
    } else if (c.op === 'approve' || c.op === 'reject') {
      requireThat(doc.pending, 'No pending proposal.')
      if (c.op === 'approve') doc.versions.push({ ...doc.pending, approved: time })
      delete doc.pending
      if (!doc.versions.length) lib.docs.splice(lib.docs.indexOf(doc), 1)
    } else {
      requireThat(!doc.pending, 'Review the open proposal first.')
      if (c.op === 'archive' || c.op === 'unarchive') {
        doc.archived = c.op === 'archive'
      } else if (c.op === 'propose') {
        const a = teamPeople(t).find(x => x.id === c.agent)
        requireThat(a, 'Select a team member.')
        const author = idLabel(a.id) + ' · ' + a.role
        const text =
          c.text ||
          [
            '# ' + name.slice(0, -3),
            '',
            '## When to use',
            'Use during ' + a.role + ' work for ' + t.name + '.',
            '',
            '## Steps',
            '1. ' + (a.brief || 'Confirm the assignment and expected outcome.'),
            '2. Record a concrete example and the result you expect.',
            '3. Compare the actual result with the example. Report any difference.',
            '',
            '## Handoff',
            'Share the result and unresolved questions with the orchestrator.'
          ].join('\n')
        requireThat(goodText(text, 65536), 'Enter up to 65,536 characters.')
        doc.pending = { text, author, time, pet: a.pet || a.id, agent: a.id }
      } else if (c.op === 'save') {
        requireThat(goodText(c.text, 65536), 'Enter up to 65,536 characters.')
        doc.versions.push({ text: c.text, author: 'You', time })
      } else if (c.op === 'restore') {
        let old = doc.versions[c.version - 1]
        requireThat(Number.isInteger(c.version) && !!old, 'Unknown version.')
        doc.versions.push({ text: old.text, author: 'You · restored v' + c.version, time })
      } else throw Error('Unknown library action.')
    }
    lib.revision++
    const prev = t.library
    t.library = lib
    try {
      storage.publish(shelf(t))
      storeTeams()
    } catch (e) {
      t.library = prev
      storage.publish(shelf(t))
      throw e
    }
    return shelf(t)
  }
  const idLabel = i => 'A' + String(i).padStart(2, '0')
  function manageTeam(t, c) {
    requireThat(c.version === t.version, 'Team changed. Reopen settings.')
    if (c.action === 'preferences') {
      requireThat(
        goodText(c.name, 60) && !teams.some(x => x !== t && x.name?.toLowerCase() === c.name.trim().toLowerCase()),
        'Choose a unique team name.'
      )
      const change = { name: c.name.trim(), version: t.version + 1 }
      if (t.status === 'live') {
        requireThat(['inbox', 'chat'].includes(c.channel), 'Choose a channel.')
        change.channel = c.channel
      }
      const old = { ...t }
      Object.assign(t, change)
      try {
        storeTeams()
      } catch (e) {
        Object.assign(t, old)
        throw e
      }
      return describe(t)
    }
    requireThat(!(bench?.status === 'running' && bench.team === t.id), 'Finish the demo before deleting its team.')
    requireThat(
      !projects.some(p => p.team === t.id && liveRuns.has(p.id)),
      'Stop development before deleting the team.'
    )
    requireThat(c.confirm === t.name, 'Type the exact team name.')
    const engine = engines.get(t.id)
    const file = teamFile(t),
      staged = file + '.deleting'
    requireThat(!assistant.isBusy(t.id), 'Finish the conversation before deleting the team.')
    const models = registry.load()
    const folder = pathLib.join(data, 'library', 'team-' + t.id)
    const libraryBackup = fs.existsSync(folder) ? '.removed-' + crypto.randomUUID() : null
    if (
      libraryBackup &&
      (fs.lstatSync(pathLib.dirname(folder)).isSymbolicLink() || fs.lstatSync(folder).isSymbolicLink())
    )
      throw Error('Unsafe library path')
    const slot = teams.findIndex(row => row.id === t.id)
    const backup = libraryBackup && pathLib.join(data, 'library', libraryBackup)
    if (engine) renameLocal(file, staged)
    try {
      if (backup) renameLocal(folder, backup)
      registry.save({ ...models, bindings: models.bindings.filter(b => String(b.team) !== String(t.id)) })
      teams[slot] = { id: t.id, status: 'deleted' }
      storeTeams()
    } catch (e) {
      teams[slot] = t
      if (engine) renameLocal(staged, file)
      if (backup && fs.existsSync(backup)) renameLocal(backup, folder)
      registry.save(models)
      throw e
    }
    // The rollback above cannot restore these, so remove them only once the delete is committed.
    for (const remove of [channelsService.remove, smoke.remove]) {
      try {
        remove(t.id)
      } catch (e) {
        console.error('Could not clear data of deleted team ' + t.id + ':', e.message)
      }
    }
    for (const p of projects.filter(p => p.team === t.id)) {
      p.team = null
      p.status = 'Unassigned'
      p.revision++
      p.history.push({ time: new Date().toISOString(), text: 'Team deleted. Assign a new team to continue.' })
    }
    atomic(projectFile, projects)
    if (engine) {
      engine.close()
      engines.delete(t.id)
      fs.unlinkSync(staged)
      if (fs.existsSync(assistant.file(t.id))) fs.unlinkSync(assistant.file(t.id))
    }
    return { deleted: t.id, libraryBackup }
  }

  function groupInfo(t, c) {
    const engine = engines.get(t.id),
      people = teamPeople(t).map(({ id, pet, role }) => ({ id, pet, role }))
    let mesh = engine ? engine.channels(c) : t.mesh || newMesh()
    if (!engine && c) {
      requireThat(c.revision === t.version && c.version === mesh.version, 'Setup changed. Reload before moving agents.')
      const old = t.mesh
      mesh = t.mesh = changeMesh(mesh, people, c)
      t.version++
      try {
        storeTeams()
      } catch (e) {
        t.mesh = old
        t.version--
        throw e
      }
    }
    if (c && !engine) storage.publish(shelf(t))
    return {
      id: t.id,
      name: t.name,
      status: t.status,
      people,
      mesh,
      mapLog: engine?.mapLog(),
      revision: engine ? engine.policyRevision() : t.version
    }
  }

  // `roster` is the orchestrator proposal from setupCommand. The HTTP body never supplies it.
  function teamCommand(c, roster) {
    if (c.action === 'create') {
      requireThat(goodText(c.name, 60), 'Enter a team name.')
      requireThat(
        !teams.some(x => x.name?.toLowerCase() === c.name.trim().toLowerCase()),
        'A team already has this name.'
      )
      const used = new Set(teams.filter(t => t.status !== 'deleted').map(t => t.id))
      requireThat(used.size < teamLimit, 'Team limit reached. Change the limit in Hub settings.')
      let id = 0
      while (used.has(id)) id++
      let t = {
        id,
        name: c.name.trim(),
        status: 'draft',
        purpose: '',
        model: 'Local model',
        channel: '',
        roles: [],
        members: [],
        repairRole: 0,
        orchestrator: control(id),
        version: 1
      }
      const slot = teams.findIndex(v => v.id === id)
      if (slot < 0) teams.push(t)
      else teams[slot] = t
      storeTeams()
      return describe(t)
    }
    let prev = teams.find(t => t.id === c.id)
    requireThat(prev && prev.status !== 'deleted', 'Unknown team.')
    requireThat(!smoke.active.has(c.id), 'Wait for the smoke test or stop it first.')
    if (['preferences', 'delete'].includes(c.action)) return manageTeam(prev, c)
    if (c.action === 'channels') {
      requireThat(
        !projects.some(p => p.team === prev.id && liveRuns.has(p.id)),
        'Finish the running project before changing routes.'
      )
      requireThat(!interruptedFor(prev.id), 'Resume or discard the interrupted project before changing routes.')
      return groupInfo(prev, c)
    }
    if (c.action === 'library') return libraryCommand(prev, c)
    if (c.action === 'contact') {
      requireThat(prev.status === 'live' && goodText(c.text, 500), 'Enter a message.')
      return engines.get(prev.id).contact(c.text.trim(), c.priority)
    }
    requireThat(prev.status === 'draft' && c.version === prev.version, 'Setup changed. Reload the page to continue.')
    let t = structuredClone(prev)
    t.version++
    t.members.forEach((a, i) => (a.pet ??= i + 1))
    t.lastPet = Math.max(t.lastPet || 0, ...t.members.map(a => a.pet))
    if (c.action === 'answer') {
      answer(t, c)
      delete t.suggested
    } else if (c.action === 'brief') {
      requireThat(
        goodText(c.purpose, 1200) && goodText(c.model, 60) && ['chat', 'inbox'].includes(c.channel),
        'Describe the goal, choose a channel and enter a model label.'
      )
      if (t.purpose !== c.purpose.trim() || t.model !== c.model.trim()) t.members.forEach(a => (a.ready = false))
      if (c.managerBrief !== undefined) {
        requireThat(goodText(c.managerBrief, 2500), 'Invalid orchestrator profile.')
        t.managerBrief = c.managerBrief.trim()
      }
      if (t.purpose !== c.purpose.trim()) delete t.suggested
      t.purpose = c.purpose.trim()
      t.model = c.model.trim()
      t.channel = c.channel
    } else {
      requireThat(t.channel, 'Initialize the orchestrator first.')
      if (c.action === 'plan') {
        requireThat(roster, 'Ask the orchestrator for a suggestion.')
        t.suggested = roster
      } else if (c.action === 'suggest') {
        if (t.mesh) trimMesh(t.mesh, [])
        t.roles = structuredClone(t.suggested?.roles || planFor(t).proposal)
        t.members = []
        t.repairRole = 0
        t.manual = false
        let context = t.answers
          ? '\nGoal: ' + t.purpose + '\nFirst result: ' + t.answers.first + '\nPriority: ' + t.answers.focus
          : ''
        t.roles.forEach((r, role) => {
          for (let i = 0; i < r.count; i++)
            t.members.push({
              pet: ++t.lastPet,
              role,
              effort: 0,
              ready: false,
              brief:
                'Your responsibility is to ' + r.work + '. ' + methods[t.members.length % methods.length][1] + context
            })
        })
      } else if (c.action === 'manual') {
        if (t.mesh) trimMesh(t.mesh, [])
        t.roles = []
        t.members = []
        t.repairRole = 0
        t.manual = true
      } else if (c.action === 'role') {
        requireThat(
          freeRole(c.name) && /^#[a-f0-9]{6}$/i.test(c.color),
          'Choose a role other than Orchestrator and a color.'
        )
        requireThat(
          !t.roles.some((r, i) => i !== c.index && r.name.toLowerCase() === c.name.toLowerCase().trim()),
          'Role names must be distinct.'
        )
        let role = { name: c.name.trim(), color: c.color }
        if (c.index === -1) {
          requireThat(t.roles.length < 101, 'Role limit reached.')
          t.roles.push(role)
        } else {
          requireThat(Number.isInteger(c.index) && t.roles[c.index])
          if (t.roles[c.index].name !== role.name)
            t.members.filter(x => x.role === c.index).forEach(a => (a.ready = false))
          for (const doc of t.library?.docs || [])
            if (doc.targets)
              doc.targets.roles = doc.targets.roles.map(r => (r === t.roles[c.index].name ? role.name : r))
          t.roles[c.index] = role
        }
      } else if (c.action === 'add') {
        requireThat(
          Number.isInteger(c.role) &&
            t.roles[c.role] &&
            Number.isInteger(c.count) &&
            c.count >= 1 &&
            t.members.length + c.count <= 101,
          'Choose a role and stay within 101 voters.'
        )
        for (let i = 0; i < c.count; i++)
          t.members.push({ pet: ++t.lastPet, role: c.role, effort: 0, ready: false, brief: '' })
      } else if (c.action === 'repair') {
        requireThat(Number.isInteger(c.role) && t.roles[c.role])
        t.repairRole = c.role
      } else if (c.action === 'agent' || c.action === 'remove') {
        requireThat(Number.isInteger(c.index) && t.members[c.index], 'Select a voting agent.')
        if (c.action === 'remove') {
          t.members.splice(c.index, 1)
          if (t.mesh) trimMesh(t.mesh, teamPeople(t), c.index + 1)
        } else {
          requireThat(
            Number.isInteger(c.role) && t.roles[c.role] && goodText(c.brief, 2500) && [0, 1, 2, 3].includes(c.effort),
            'Enter individual responsibilities.'
          )
          t.members[c.index] = {
            pet: t.members[c.index].pet,
            role: c.role,
            brief: c.brief.trim(),
            effort: c.effort,
            ready: true
          }
        }
      } else if (c.action === 'launch') {
        const evaluation = smoke.view(t.id)
        if (
          evaluation.report &&
          (evaluation.stale || evaluation.report.status !== 'complete' || evaluation.report.review)
        )
          requireThat(
            c.acknowledge === evaluation.reviewKey,
            'Review the smoke results before choosing whether to launch.'
          )
        let check = assessDraft(t)
        requireThat(!check.reason, check.reason)
        let d = buildRoster(t)
        requireThat(valid(d.s))
        checkSwarm(d.s)
        d.mesh = t.mesh || newMesh()
        delete t.mesh
        t.status = 'live'
        atomic(teamFile(t), d)
        bootstrap(t)
      } else throw Error('Unknown setup action')
    }
    teams[teams.findIndex(row => row.id === t.id)] = t
    storeTeams()
    if (t.status === 'live' || t.library) storage.publish(shelf(t))
    return describe(t)
  }
  // Setup actions from the browser. A roster proposal waits for the orchestrator model, then
  // applies only if the draft is unchanged.
  async function setupCommand(c) {
    if (c?.action !== 'plan') return teamCommand(c)
    const t = teams.find(x => x.id === c.id)
    requireThat(
      t?.status === 'draft' && t.channel && c.version === t.version,
      'Setup changed. Reload the page to continue.'
    )
    return teamCommand(c, await proposeRoster(t))
  }
  const benchDir = tideglass,
    benchFile = pathLib.join(data, 'Agora-benchmark.json')
  let bench = storage.readJson(benchFile, null)
  if (bench?.status === 'running') {
    bench.status = 'interrupted'
    atomic(benchFile, bench)
    engines.get(bench.team)?.measured('failed', { error: 'Benchmark interrupted. Start a new run.' })
  }
  function runBenchmark(inject, paced) {
    requireThat(bench?.status !== 'running', 'A run is already in progress.')
    const run = require(pathLib.join(benchDir, 'run.cjs'))
    const key = new Date().toISOString().replace(/\D/g, '').slice(2, 14)
    const report = (bench = {
      key,
      paced,
      waiting: 0,
      status: 'running',
      started: new Date().toISOString(),
      inject,
      events: [],
      messages: [],
      rounds: [],
      chat: []
    })
    const update = () => atomic(benchFile, report)
    // Team IDs are reused after a delete. A build left by an earlier team with this ID
    // is replaced once. A second release in the same run is still an error.
    let released = false
    const release = html => {
      const file = pathLib.join(data, 'Tideglass-' + report.team + '.html')
      if (!released) fs.rmSync(file, { force: true })
      released = true
      fs.writeFileSync(file, html, { flag: 'wx' })
    }
    const command = c => (c.action === 'benchmarkRead' ? describe(teams.find(t => t.id === c.id)) : teamCommand(c))
    const hold = async seconds => {
      if (!report.paced) return
      let start = Date.now(),
        last = start,
        left = seconds * 1000
      report.hold = left
      while (left > 0 && report.paced && !report.next) {
        await new Promise(resolve => setTimeout(resolve, 150))
        const elapsed = Date.now() - last
        last = Date.now()
        if (!report.paused) left -= elapsed
        report.hold = Math.max(0, left)
        report.waiting += elapsed
      }
      report.next = false
      report.hold = 0
    }
    run({ command, route: routeFor, getEngine: id => engines.get(id), report, update, release, inject, hold })
      .then(
        () => (report.status = 'passed'),
        e => {
          report.status = 'failed'
          report.error = e.message
          console.error(e)
        }
      )
      .finally(() => {
        report.finished = new Date().toISOString()
        report.elapsed = Date.parse(report.finished) - Date.parse(report.started)
        update()
        // A run that failed before its team existed has nothing to file or import.
        if (report.team === undefined) return
        atomic(pathLib.join(data, 'Agora-run-' + report.team + '.json'), report)
        importRun(report)
      })
      .catch(e => {
        report.status = 'failed'
        report.error = 'Could not save the benchmark report.'
        console.error('Benchmark report not saved:', e.message)
      })
    return report
  }
  async function forwardChannel(req) {
    const token = process.env.AGORA_BRIDGE_TOKEN
    const digest = text => crypto.createHash('sha256').update(String(text)).digest()
    requireThat(
      !req.headers.origin &&
        token?.length >= 32 &&
        crypto.timingSafeEqual(digest(req.headers.authorization), digest('Bearer ' + token)),
      'Bridge disabled or unauthorized'
    )
    const c = await readBody(req)
    const channels = JSON.parse(process.env.AGORA_BRIDGE_BINDINGS || '[]')
    const endpoint = channels.find(x => x.provider === c.provider && x.address === c.address && x.team === c.team)
    requireThat(
      ['email', 'teams', 'slack', 'telegram'].includes(c.provider) &&
        endpoint &&
        typeof c.address === 'string' &&
        c.address.length,
      'Unbound channel'
    )
    const id = c.team,
      team = teams.find(x => x.id === id)
    requireThat(team?.status === 'live' && team.channel === 'chat', 'A live chat team is required')
    const result = teamCommand({ action: 'contact', id, text: c.text, priority: c.priority ?? 2 })
    return { team: id, provider: c.provider, address: c.address, reply: result.notes.at(-1)?.text }
  }

  const projectFile = storage.catalog()
  let projects = storage.readJson(projectFile, [])
  for (const p of projects) if (p.status === 'Unassigned') p.team = null
  function importRun(r) {
    if (r?.team == null || r.status !== 'passed' || projects.some(p => p.run === r.team)) return
    projects.push({
      id: projects.length + 1,
      name: 'Tideglass · ' + r.team,
      brief: r.goal,
      criteria: 'Reach 2048 and pass all release checks',
      team: r.team,
      run: r.team,
      status: 'Finished',
      revision: 1,
      history: [{ time: r.finished, text: 'Orchestrator accepted the game brief. Release verified.' }]
    })
    atomic(projectFile, projects)
  }
  for (const file of fs.readdirSync(data).filter(f => /^Agora-run-\d+\.json$/.test(f)))
    importRun(storage.readJson(pathLib.join(data, file)))
  function deleteProject(p, c, next) {
    requireThat(
      Number.isSafeInteger(p.id) && p.id > 0 && c.confirm === p.name,
      'Confirm the project name before deleting.'
    )
    requireThat(
      !liveRuns.has(p.id) && ![...engines.values()].some(e => e.projectWork(p.id)),
      'Stop development and finish outstanding tasks before deleting this project.'
    )
    requireThat(!assistant.isBusy(p.team), 'Wait for the current conversation to finish.')
    const files = [storage.project(p.id)]
    const chatFile = p.team == null ? null : assistant.file(p.team)
    const prior = p.team != null && fs.existsSync(chatFile) ? JSON.parse(fs.readFileSync(chatFile, 'utf8')) : null
    const moved = []
    let changed = false
    try {
      for (const src of files) {
        if (!fs.existsSync(src)) continue
        requireThat(!fs.lstatSync(src).isSymbolicLink(), 'Cannot delete a linked project file.')
        const tmp = src + '.deleting'
        requireThat(!fs.existsSync(tmp), 'A previous cleanup needs inspection.')
        renameLocal(src, tmp)
        moved.push([src, tmp])
      }
      if (prior) {
        const chats = structuredClone(prior)
        delete chats[p.id]
        for (const row of chats[0] || []) {
          if (row.link === p.id) delete row.link
          if (row.proposal?.projectId === p.id) {
            delete row.proposal.projectId
            row.proposal.result = 'Project deleted'
          }
        }
        atomic(chatFile, chats)
        changed = true
      }
      // Reserve the ID and any legacy import key permanently, without retaining the project contents.
      next[next.indexOf(p)] = { id: p.id, deleted: true, ...(p.run != null ? { run: p.run } : {}) }
      atomic(projectFile, next)
      projects = next
    } catch (error) {
      for (const [src, tmp] of moved.reverse()) renameLocal(tmp, src)
      if (changed) atomic(chatFile, prior)
      throw error
    }
    for (const [, tmp] of moved) {
      try {
        fs.rmSync(tmp, { recursive: true, maxRetries: 3 })
      } catch {
        return {
          deleted: true,
          warning:
            'Project removed. Some staged files could not be erased. Close open files and inspect the .deleting paths in the data folder.'
        }
      }
    }
    return { deleted: true }
  }

  function projectCommand(c) {
    const next = structuredClone(projects)
    const fresh = c.action === 'create'
    let p = fresh
      ? {
          id: next.length + 1,
          name: c.name,
          brief: c.brief,
          criteria: c.criteria || '',
          status: 'Unassigned',
          team: null,
          revision: 0,
          history: []
        }
      : next.find(x => x.id === c.id)
    requireThat(p && !p.deleted && (fresh || p.revision === c.revision), 'Project changed. Refresh the page.')
    if (c.action === 'delete') return deleteProject(p, c, next)
    function record(text) {
      p.history.push({ time: new Date().toISOString(), text })
    }
    function assign(id) {
      const team = teams.find(x => x.id === id && x.status === 'live')
      requireThat(team, 'Choose a launched team.')
      p.team = id
      record('Assigned to ' + team.name)
      const question =
        p.brief.trim().length < 15
          ? 'What specific result should we deliver?'
          : p.criteria.trim().length < 8
            ? 'How will we know the work is complete?'
            : ''
      p.status = question ? 'Clarifying' : 'Active'
      p.question = question
      record('Orchestrator · ' + (question || 'Accepted. The team can now propose tasks.'))
    }
    if (fresh) {
      requireThat(
        goodText(p.name, 70) && goodText(p.brief, 1200) && typeof p.criteria === 'string' && p.criteria.length <= 500,
        'Provide a name and a brief.'
      )
      storage.dir('projects', String(p.id))
      next.push(p)
      record('Project created')
      if (c.team != null) assign(c.team)
    } else if (c.action === 'assign' && p.status === 'Unassigned') assign(c.team)
    else if (c.action === 'answer' && p.status === 'Clarifying') {
      const brief = p.brief.trim().length < 15
      requireThat(goodText(c.answer, 500) && c.answer.trim().length >= (brief ? 15 : 8), 'Give a more specific answer.')
      record('You · ' + c.answer)
      if (brief) p.brief = c.answer
      else p.criteria = c.answer
      assign(p.team)
    } else if (c.action === 'continue' && ['Archived', 'Finished'].includes(p.status)) {
      assign(p.team)
      record('Project continued')
    } else if (
      (c.action === 'archive' && ['Active', 'Finished'].includes(p.status)) ||
      (c.action === 'finish' && p.status === 'Active')
    ) {
      requireThat(!liveRuns.has(p.id), 'Stop or finish development first.')
      requireThat(!engines.get(p.team)?.projectWork(p.id), 'Finish the outstanding project tasks first.')
      p.status = c.action === 'archive' ? 'Archived' : 'Finished'
      record(p.status)
    } else throw Error('That action is unavailable for this project.')
    p.revision++
    if (['archive', 'finish'].includes(c.action)) storage.snapshot(p, journal(p.id), c.action)
    atomic(projectFile, next)
    projects = next
    return p
  }

  function exportActivity(id, event) {
    const p = projects.find(p => p.id === id && !p.deleted)
    requireThat(p, 'Unknown project')
    if (event !== undefined) return event === 'latest' ? handoff.lastStep(p) : handoff.loadStep(p, event)
    const r = journal(id)
    if (!r?.recovery && ['Blocked', 'Stopped'].includes(r?.status)) return handoff.lastStep(p)
    return handoff.bundle(p, r)
  }
  function openActivity({ bundle, name }) {
    const { suggested, state, targets, preview } = handoff.inspect(bundle)
    if (name === undefined) return preview
    requireThat(
      goodText(name, 60) && !teams.some(t => t.name?.toLowerCase() === name.trim().toLowerCase()),
      'Choose a unique team name.'
    )
    const active = new Set(teams.filter(t => t.status !== 'deleted').map(t => t.id))
    requireThat(active.size < teamLimit, 'Team limit reached. Change the limit in Hub settings.')
    let id = 0
    while (active.has(id)) id++
    const t = { ...suggested, id, name: name.trim(), orchestrator: control(id) }
    const { project: original, journal: source } = bundle.data
    const p = {
      id: projects.length + 1,
      team: id,
      status: 'Active',
      revision: 1,
      name: original.name,
      brief: original.brief,
      criteria: original.criteria,
      history: [{ time: new Date().toISOString(), text: 'Restored activity from ' + preview.head + ' with ' + t.name }]
    }
    const context = source.recovery.context
    t.library = {
      revision: 1,
      docs: context.availableSkills.map(skill => ({
        kind: 'skill',
        name: skill.name,
        versions: [{ author: 'Restored activity', time: source.sessions.at(-1).start, text: skill.text }],
        targets: { agents: skill.agents.map(a => t.members[a - 1].pet), roles: [], groups: [] }
      }))
    }
    const config = registry.load()
    const bindings = config.bindings.filter(b => b.team !== String(id))
    const missing = []
    for (const target of targets) {
      const key = target.actor === 'Implementation' ? target.actor : 'A' + String(target.actor).padStart(2, '0')
      const provider = config.providers.find(x => x.name === target.provider)
      if (!provider) missing.push(key + ' · ' + target.model)
      else bindings.push({ team: String(id), target: key, provider: provider.name, model: target.model })
    }
    const dest = storage.project(p.id),
      dir = storage.safe('library', 'team-' + id)
    requireThat(
      !fs.existsSync(dest) && !fs.existsSync(teamFile(t)) && !fs.existsSync(dir),
      'Destination is already in use.'
    )
    const slot = teams.findIndex(row => row.id === id),
      old = teams[slot]
    const previous = teams.slice()
    try {
      const r = handoff.restoreProject(bundle.data, p)
      atomic(teamFile(t), state)
      if (old) teams[slot] = t
      else teams.push(t)
      bootstrap(t)
      storage.publish(shelf(t))
      registry.save({ ...config, bindings })
      storeTeams()
      atomic(projectFile, [...projects, p])
      projects.push(p)
      remember(r)
      return { team: id, project: p.id, session: r.sessions.at(-1).id, missing }
    } catch (e) {
      engines.get(id)?.close()
      engines.delete(id)
      teams.splice(0, teams.length, ...previous)
      storeTeams()
      registry.save(config)
      // Keep any partial data out of future project and team slots.
      for (const item of [dest, teamFile(t), dir])
        if (fs.existsSync(item)) renameLocal(item, item + '.incomplete-' + crypto.randomUUID())
      throw e
    }
  }
  const journalFile = storage.journal
  const liveRuns = new Map(),
    lastActivity = new Map()
  function remember(r) {
    const e = r.events.at(-1)
    const workflow = activity.workflow(r)
    if (['Stopped', 'Blocked'].includes(r.status) && handoff.savedSteps(r.project).length)
      workflow.actions.push('save-activity')
    if (e)
      lastActivity.set(r.project, {
        workflow,
        paused: !!r.paused,
        voting: workflow.state === 'Voting',
        waiting: workflow.state === 'Waiting',
        stage: e.type,
        time: e.time,
        events: r.events.length
      })
  }
  function developmentFor(team) {
    const recent = projects.filter(p => p.team === team && !p.deleted && lastActivity.has(p.id))
    const p =
      recent.find(p => liveRuns.has(p.id)) ||
      recent.sort((a, b) => Date.parse(lastActivity.get(b.id).time) - Date.parse(lastActivity.get(a.id).time))[0]
    return p
      ? {
          id: p.id,
          name: p.name,
          status: p.status,
          team,
          running: liveRuns.has(p.id),
          ...lastActivity.get(p.id),
          interrupted: interruptedFor(team)
        }
      : null
  }
  // Recovery needs the exact roster and routes the session was saved with. An edit
  // to the team would make every saved interruption of its projects unrecoverable.
  function interruptedFor(team) {
    return projects.some(
      p => p.team === team && !p.deleted && lastActivity.get(p.id)?.workflow.actions.includes('recover')
    )
  }
  function journal(id) {
    const f = journalFile(id)
    return storage.readJson(f, null)
  }
  function projectRuntime(c) {
    const p = projects.find(x => x.id === c.project)
    requireThat(p && p.status === 'Active', 'Choose an active project.')
    const team = engines.get(p.team)
    requireThat(team, 'Assign a launched team first.')
    storage.dir('projects', String(p.id))
    const file = journalFile(p.id)
    // A live session must stay controllable even if its team no longer passes
    // admission. Only a new start depends on the gate.
    if (liveRuns.get(p.id)?.restoring) throw Error('Restoring the saved activity. Wait for verification.')
    const live = liveRuns.get(p.id)
    if (live && ['pause', 'resume', 'suspend', 'input', 'stop'].includes(c.op)) {
      requireThat(!live.signal.aborted, 'The session is closing.')
      const allowed = lastActivity.get(p.id)?.workflow.actions || []
      requireThat(allowed.includes(c.op), 'That action is unavailable in the current state.')
    }
    if (!['pause', 'resume', 'input', 'stop', 'suspend'].includes(c.op))
      requireThat(team.admitted(), 'Team does not pass the modeled admission test.')
    if (c.op === 'pause' || c.op === 'resume') {
      const run = liveRuns.get(p.id)
      requireThat(run && !run.signal.aborted, 'No running job')
      return run.setPaused(c.op === 'pause', c.session)
    }
    if (c.op === 'input') {
      requireThat(liveRuns.has(p.id), 'No live session')
      return liveRuns.get(p.id).answers.answer(c.request, c.text)
    }
    // A saved interruption that can no longer be replayed must not hold the project.
    // Stopping it discards the resume point. Saved checkpoints stay on disk.
    if (c.op === 'stop' && !liveRuns.has(p.id)) {
      const r = readJournal(p.id)
      if (r.recovery && r.status === 'Interrupted') {
        const session = r.sessions.at(-1)
        // A stop sent for an earlier session must not discard a later interruption.
        requireThat(c.session == null || c.session === session?.id, 'The active session changed.')
        delete r.recovery
        delete r.recoveryHash
        r.questions = []
        for (const t of r.tickets) if (t.session === session?.id && !t.done) t.status = 'Blocked'
        const event = {
          id: r.events.length + 1,
          session: session?.id,
          time: new Date().toISOString(),
          type: 'Stopped',
          text: 'Stopped by operator. The saved interruption was discarded.'
        }
        activity.transition(r, event)
        r.events.push(event)
        r.status = 'Stopped'
        storage.ledger(p, r, false)
        r.workflow = activity.workflow(r)
        atomic(file, r)
        remember(r)
        return { ok: true }
      }
    }
    if (c.op === 'stop' || c.op === 'suspend') {
      requireThat(liveRuns.has(p.id), 'No running job')
      if (c.op === 'suspend') {
        requireThat(c.session === journal(p.id)?.sessions.at(-1)?.id, 'The active session changed.')
        liveRuns.get(p.id).suspend = true
      }
      liveRuns.get(p.id).abort()
      return c.op === 'suspend' ? live.finished.then(() => ({ ok: true })) : { ok: true }
    }
    requireThat(!liveRuns.has(p.id), 'Already running')
    requireThat(
      !projects.some(x => x.team === p.team && liveRuns.has(x.id)),
      'This team already has a running session.'
    )
    if (c.direction != null) requireThat(c.op === 'start' && goodText(c.direction, 1100), 'Invalid session request.')
    requireThat(!smoke.active.has(p.team), 'Wait for the smoke test to finish.')
    const actors = team.people(),
      controller = new AbortController()
    let base
    try {
      base = new URL(c.url || 'http://127.0.0.1:11434/v1')
    } catch {
      throw Error('Enter http://127.0.0.1:PORT/v1')
    }
    requireThat(
      base.protocol === 'http:' &&
        base.hostname === '127.0.0.1' &&
        base.port &&
        Number(base.port) >= 1024 &&
        base.pathname.replace(/\/$/, '') === '/v1' &&
        !base.username &&
        !base.password &&
        !base.search &&
        !base.hash,
      'Enter http://127.0.0.1:PORT/v1'
    )
    const old = readJournal(p.id)
    if (!old.events) old.events = undefined
    const r = old.events
      ? old
      : { project: p.id, team: p.team, actors, mesh: team.channels(), events: [], tickets: [], sessions: [] }
    const restoring = c.op === 'recover'
    if (restoring) {
      requireThat(
        r.status === 'Interrupted' && r.recovery && r.sessions.at(-1)?.id === c.session,
        'Select the latest interrupted session.'
      )
      recovery.validate(p, r)
      requireThat(r.team === p.team, 'Restore the original roster through Open activity.')
    } else if (r.recovery && r.status === 'Interrupted') {
      throw Error('Recover the interrupted activity, or stop it to discard it, before starting another session.')
    }
    requireThat(
      r.team === p.team && JSON.stringify(actors) === JSON.stringify(r.actors),
      'Roster changed. Start a new project for this roster.'
    )
    requireThat(actors.length % 2 === 1 && actors.length >= 3, 'An odd roster of at least three is required.')
    requireThat(c.registry || goodText(c.model, 140), 'Specify the local model ID.')
    if (!restoring) r.mesh = structuredClone(team.channels())
    const view = shelf(teams.find(t => t.id === p.team))
    const handoffs = assignments.forRun(view, actors, old, registry.load())
    let session = {
      id: r.sessions.length + 1,
      start: new Date().toISOString(),
      model: c.model,
      endpoint: base.origin + '/v1'
    }
    const config = registry.load()
    const implementation = config.bindings.find(x => x.team === String(p.team) && x.target === 'Implementation')
    if (c.registry && implementation) {
      const provider = config.providers.find(x => x.name === implementation.provider)
      requireThat(provider, 'Implementation endpoint unavailable')
      session.implementation = {
        provider: provider.name,
        endpoint: registry.local(provider.url),
        model: implementation.model
      }
    }
    session.votingProtocol = voting.protocol
    session.blockerPolicy = 'owner-v1'
    session.orchestrated = true
    session.votingPolicy = process.env.AGORA_VOTING_POLICY || 'consensus'
    session.disputePolicy = session.votingPolicy === 'consensus' ? voting.consensusPolicy : disputes.policy
    if (session.votingPolicy === 'consensus') session.evidencePolicy = 'executable-v1'
    requireThat(
      ['consensus', 'adaptive', 'full'].includes(session.votingPolicy),
      'AGORA_VOTING_POLICY must be consensus, adaptive or full.'
    )
    session.implementationThinking = process.env.AGORA_IMPLEMENTATION_THINKING === '1'
    session.auditGrid = c.auditGrid === true
    session.resume = c.resume === true
    if (session.resume)
      requireThat(
        r.sessions.length && !r.sessions.at(-1).staged,
        'Start a new staged session. Legacy integration resume cannot restore a staged run.'
      )
    session.distributed =
      c.distributed === true ||
      (c.distributed === undefined &&
        c.registry === true &&
        config.providers.some(x => x.managed && x.name === registry.resolve(p.team, null, config).provider))
    session.staged = session.distributed && !session.auditGrid && !session.resume && c.op !== 'repair'
    if (!session.resume && !session.auditGrid && c.op !== 'repair') session.planPolicy = 'collective-v1'
    if (c.interfaces !== undefined) {
      requireThat(
        session.staged && session.implementation,
        'A component contract requires distributed mode and an implementation model.'
      )
      const engineers = actors.filter(a => /engineer|develop|programmer/i.test(a.role))
      session.interfaces = planning.interfaces(c.interfaces, engineers.slice(1))
    }
    session.assignments = [null, ...actors].map(a => ({
      actor: a?.id || 0,
      ...(c.registry
        ? registry.resolve(p.team, a, config)
        : { model: c.model, endpoint: session.endpoint, provider: 'local' })
    }))
    if (c.direction) session.direction = c.direction
    session.model = session.assignments[0].model
    session.endpoint = session.assignments[0].endpoint
    let prior = null
    if (c.op === 'repair') {
      requireThat(goodText(c.feedback, 1800), 'Describe the observed error in 1800 characters or less.')
      const submission = developer().repairSource(r.events)
      requireThat(submission, 'No previous submission.')
      const src = fs.readFileSync(storage.artifact(p.id, submission.session, submission.version), 'utf8')
      requireThat(
        crypto.createHash('sha256').update(src).digest('hex') === submission.digest,
        'Previous version hash mismatch'
      )
      prior = {
        src,
        feedback: c.feedback.trim(),
        session: submission.session,
        version: submission.version,
        digest: submission.digest
      }
      const sourceSession = r.sessions.find(s => s.id === submission.session)
      requireThat(
        !sourceSession?.staged ||
          r.events.some(e => e.session === submission.session && e.type === 'Tests approved' && e.final),
        'This staged build has not reached final verification. Restart the staged run to complete it.'
      )
      const approved = r.events.findLast(e => e.session === submission.session && e.type === 'Tests approved')
      if (approved) {
        prior.suite = fs.readFileSync(storage.suite(p.id, submission.session, undefined, approved.challenge), 'utf8')
        requireThat(checks.hash(prior.suite) === approved.suiteHash, 'Test suite mismatch')
        prior.testAuthor = approved.actor
      }
      session.parent = { session: prior.session, version: prior.version, digest: prior.digest }
    }
    session.mesh = structuredClone(r.mesh)
    if (restoring) {
      recovery.verifyTeam(r, actors, team.channels(), session)
      const saved = r.sessions.at(-1)
      session = {
        ...structuredClone(r.recovery.seed),
        assignments: session.assignments,
        implementation: session.implementation,
        endpoint: session.endpoint,
        inference: saved.inference || [],
        utilization: saved.utilization
      }
      r.sessions[r.sessions.length - 1] = session
    } else r.sessions.push(session)
    r.running = true
    r.paused = false
    r.status = 'Connecting'
    storage.ledger(p, r)
    let recording
    const save = (checkpoint = false) => {
      if (recording?.replaying) return
      storage.ledger(p, r, false)
      r.workflow = activity.workflow(r)
      if (r.running) session.utilization = meter.summary()
      recovery.seal(r)
      atomic(file, r)
      remember(r)
      // The journal is the record. A checkpoint is an extra copy, so a failed
      // write is reported and must not end a healthy session.
      if (checkpoint)
        try {
          handoff.saveStep(p, r)
        } catch (error) {
          console.error('Checkpoint for project %d event %d failed. %s', p.id, r.events.length, error.message)
        }
    }
    // Work that outlives its session must not append to the journal or replace
    // the state of a later session.
    let ended = false
    const emit = (type, text, data = {}) => {
      if (ended) return { ...data, id: 0, session: session.id, type, text, draftOnly: true }
      const existing = recording?.consume(type, text, data)
      if (existing) return existing
      // Details may carry parsed model output. They must never rename or renumber the event.
      const e = { session: session.id, time: new Date().toISOString(), text, ...data, id: r.events.length + 1, type }
      if (data.actor != null) e.model = develop.eventModel(session, e)
      if (type === 'Considering') e.via = activity.route(session.mesh, 0, e.actor)
      else if (['Ballot', 'Initial ballot', 'Assessment'].includes(type))
        e.via = activity.route(session.mesh, e.actor, 0)
      else if (e.actor != null && e.to != null) e.via = activity.route(session.mesh, e.actor, e.to)
      if (type === 'Voting' || type === 'Decision' || type === 'Disputed') team.setVoting(type === 'Voting')
      activity.transition(r, e)
      r.events.push(e)
      r.status = r.questions?.length && type === 'Dependencies' && !e.agents?.length ? 'Waiting for input' : type
      save(true)
      if (['Ready for inspection', 'Blocked', 'Stopped', 'Waiting for input'].includes(type)) {
        const summary =
          e.kind === 'direction'
            ? 'The team is waiting for your direction. Reply in built-in chat.'
            : type === 'Waiting for input'
              ? 'I need your input. Open the question in built-in chat.'
              : type === 'Ready for inspection'
                ? 'The team approved the result. Open built-in chat to review it.'
                : 'Work stopped. Open built-in chat to review the issue.'
        try {
          channelsService.notify(p.team, p.name + ' · ' + summary, type === 'Waiting for input')
        } catch {
          console.error('Could not queue an optional channel notification.')
        }
      }
      return e
    }
    const meter = activity.utilization([0, ...actors.map(a => a.id)], undefined, session.utilization)
    controller.restoring = restoring
    const gate = activity.pauseGate(controller.signal)
    controller.setPaused = (paused, id) => {
      requireThat(id === session.id, 'The active session changed. Refresh the project.')
      if (paused !== gate.paused) {
        if (paused) gate.pause()
        else gate.resume()
        meter.pause(paused)
        r.paused = paused
        save()
      }
      return { ok: true, paused }
    }
    controller.answers = activity.inputQueue(controller.signal, emit, r)
    const remoteQuestions = new WeakMap()
    controller.questions = () =>
      controller.restoring || controller.signal.aborted
        ? []
        : r.questions.map(q => {
            if (!remoteQuestions.has(q))
              remoteQuestions.set(q, {
                id: q.id,
                text: q.text,
                options: q.options,
                projectName: p.name,
                answer: value => projectRuntime({ op: 'input', project: p.id, request: q.id, text: value })
              })
            return remoteQuestions.get(q)
          })
    const localChat = assistant.file(p.team)
    async function postToProject(...messages) {
      // A chat turn holds its own copy of this file across a model call. One can
      // start while the session is paused, so check again after the pause ends.
      do {
        while (assistant.isBusy(p.team) && !controller.signal.aborted)
          await new Promise(resolve => setTimeout(resolve, 150))
        await gate.wait()
      } while (assistant.isBusy(p.team) && !controller.signal.aborted)
      const db = fs.existsSync(localChat) ? JSON.parse(fs.readFileSync(localChat, 'utf8')) : {}
      const rows = (db[p.id] ??= [])
      if (messages.at(-1)?.receipt && rows.some(row => row.receipt === messages.at(-1).receipt)) return
      rows.push(...messages)
      rows.splice(0, Math.max(0, rows.length - 100))
      atomic(localChat, db)
    }
    async function askUser(actor, text, details) {
      const request = r.events.length + 1
      const answer = await controller.answers.ask(actor, text, details)
      if (details?.kind === 'direction') {
        await postToProject(
          { role: 'assistant', text },
          { role: 'user', text: answer },
          {
            role: 'assistant',
            receipt: session.id + '-direction-' + request,
            text:
              'I’ll send your direction to the team and resume ' +
              details.stage +
              '. The team will review the work against it.'
          }
        )
      }
      return answer
    }
    const transcript = fs.existsSync(localChat) ? JSON.parse(fs.readFileSync(localChat, 'utf8'))[0] || [] : []
    const originIndex = transcript.findIndex(
      row => row.proposal?.projectId === p.id && row.proposal?.op === 'create' && row.proposal?.brief === p.brief
    )
    const originalRequest =
      originIndex > 0 && transcript[originIndex - 1].role === 'user' ? transcript[originIndex - 1].text : ''
    if (!restoring) {
      const meta = teams.find(t => t.id === p.team)
      const roles = team.roleNames().map((name, i) => ({ name, color: team.roleColors?.()[i] || '#4485ed' }))
      const profile = {
        objective: [p.name, p.brief, p.criteria],
        teamName: meta.name,
        purpose: meta.purpose,
        roles,
        members: actors.map((a, i) => ({
          role: roles.findIndex(x => x.name === a.role),
          pet: a.pet ?? a.id,
          brief: a.brief,
          effort: meta.members?.[i]?.effort || 0,
          ready: true
        })),
        repairRole: meta.repairRole || 0,
        model: meta.model || 'Local model'
      }
      recovery.checkpoint(
        r,
        session,
        {
          originalRequest,
          managerBrief: view.managerBrief,
          availableSkills: assignments.teamSkills(view),
          prior,
          handoffs
        },
        profile
      )
    }
    const saved = r.recovery.context
    const output = name => pathLib.join(storage.dir('projects', String(p.id), 'artifacts', String(session.id)), name)
    const write = (name, body) => {
      controller.signal.throwIfAborted()
      if (restoring && fs.existsSync(output(name))) {
        if (fs.readFileSync(output(name), 'utf8') !== body) throw recovery.mismatch('Artifact changed: ' + name)
        return
      }
      if (recording?.replaying) throw recovery.mismatch('Missing artifact: ' + name)
      fs.mkdirSync(pathLib.dirname(output(name)), { recursive: true })
      fs.writeFileSync(output(name), body, { flag: 'wx' })
    }
    const workspace = projectFiles.open(p.id)
    const develop = developer()
    recording = recovery.recorder(r, restoring, controller.signal)
    emit('Connecting', 'Checking ' + session.model + ' on ' + r.recovery.seed.endpoint)
    controller.requests = new Set()
    liveRuns.set(p.id, controller)
    const replayReady = () =>
      recording.start({
        answer: controller.answers.answer,
        ready() {
          controller.restoring = false
          const pending = activity.workflow(r)
          team.setVoting(pending.state === 'Voting')
          emit('Resumed', 'Continuing the interrupted session.', { actor: 0, previousState: pending.state })
        }
      })
    const work = develop({
      meter,
      gate,
      recording,
      requests: controller.requests,
      replayReady,
      originalRequest: saved.originalRequest,
      managerBrief: saved.managerBrief,
      availableSkills: saved.availableSkills,
      workspace,
      p: session.direction
        ? { ...structuredClone(p), brief: p.brief + '\nAdditional request for this session: ' + session.direction }
        : structuredClone(p),
      r,
      actors,
      session,
      emit,
      write,
      prior: saved.prior,
      handoffs: saved.handoffs,
      askUser,
      signal: controller.signal,
      auth: registry.auth
    })
    const job = restoring ? Promise.all([work, recording.done]) : work
    controller.finished = job
      .then(async () => {
        const approved = r.events.findLast(e => e.session === session.id && e.type === 'Approved')
        if (!approved) throw Error('Missing approved build')
        const file = 'v' + approved.version + '.html'
        const folder = 'data/projects/' + p.id + '/artifacts/' + session.id + '/'
        const launch = 'Open ' + file + ' in a modern browser. No installation or server is required.'
        write(
          'README.md',
          [
            '# ' + p.name,
            '## Launch',
            launch,
            '## Goal',
            p.brief,
            '## Acceptance criteria',
            p.criteria,
            '## Verification',
            'From the Agora directory run `node agora.cjs check ' +
              p.id +
              ' ' +
              session.id +
              ' ' +
              approved.version +
              '`.',
            'SHA-256 ' + approved.digest
          ].join('\n\n') + '\n'
        )
        const text =
          'Ready for inspection in ' + folder + ' relative to Agora. ' + launch + ' See README.md in the same folder.'
        await postToProject({ role: 'assistant', text, receipt: session.id + '-ready' })
        emit('Ready for inspection', text)
      })
      .catch(e => {
        if (recording.replaying) {
          recording.fail(e)
          return
        }
        if (controller.suspend) return
        if (!controller.signal.aborted && r.recovery && (e.invalidReview || e.failedModelEffect)) {
          // Replay the valid ballots and retry only the failed request on recovery.
          if (e.invalidReview) (r.recovery.retryReviews ??= []).push(e.invalidReview)
          // Requests that failed after this one were cut short by it. Retry them as well.
          if (e.failedModelEffect) {
            const at = r.recovery.effects.findIndex(item => item.key === e.failedModelEffect)
            r.recovery.effects = r.recovery.effects.filter((item, i) => at < 0 || i < at || !item.failure)
          }
          session.usage = usage.report(session.inference)
          session.interruption = e.message.slice(0, 500)
          controller.suspend = true
          save()
          return
        }
        for (const t of r.tickets) if (t.session === session.id && !t.done) t.status = 'Blocked'
        emit(
          !controller.signal.aborted && e.code === 'REVIEW_BLOCKED' ? 'Blocked' : 'Stopped',
          controller.signal.aborted ? 'Stopped by operator.' : e.message.slice(0, 500),
          e.blocker ? { blocker: e.blocker, ticket: e.blocker.ticket, to: e.blocker.responsible } : {}
        )
      })
      .finally(() => {
        // One failed request ends the session. Cancel the requests still in flight
        // so they stop using models and cannot record events after the final one.
        ended = true
        controller.abort()
        team.setVoting(false)
        if (recording.replaying || controller.suspend) {
          liveRuns.delete(p.id)
          const interrupted = readJournal(p.id)
          remember(interrupted)
          return
        }
        delete r.recovery
        delete r.recoveryHash
        r.questions = []
        r.running = false
        r.paused = false
        session.utilization = meter.summary()
        session.usage = usage.report(session.inference)
        session.end = new Date().toISOString()
        try {
          save()
          storage.snapshot(p, r, 'session')
        } catch (error) {
          console.error('Checkpoint failed', error.message)
          r.archiveError = 'Checkpoint failed. Check storage.'
          save()
        } finally {
          liveRuns.delete(p.id)
        }
      })
      .catch(error => console.error('Could not persist session', error.message))
    return restoring ? recording.done.then(() => ({ ok: true, session: session.id })) : { ok: true }
  }
  function readJournal(id) {
    const r = journal(id)
    if (r?.running && !liveRuns.has(id)) {
      const p = projects.find(x => x.id === id && !x.deleted)
      requireThat(p, 'Project unavailable')
      recovery.interrupt(p, r)
      atomic(journalFile(id), r)
      try {
        handoff.saveStep(p, r)
      } catch (error) {
        console.error('Checkpoint for project %d failed. %s', id, error.message)
      }
    }
    return r || {}
  }

  // Never let a damaged live tail erase a committed step. Restore only on
  // startup, before any team can issue calls. Keep the suspect bytes for audit.
  function restart(p) {
    const file = journalFile(p.id)
    const latest = handoff.savedSteps(p.id)[0]
    if (!fs.existsSync(file) && !latest) return
    try {
      const r = journal(p.id)
      requireThat(r?.project === p.id && Array.isArray(r.events), 'Invalid project journal.')
      if (r.recovery) recovery.validate(p, r)
      else {
        if (latest && (r.running || r.status === 'Interrupted' || !r.chain)) throw Error('Incomplete activity journal.')
        storage.ledger(p, r)
      }
      if (latest && latest > r.events.length) throw Error('A newer checkpoint exists.')
      remember(readJournal(p.id))
    } catch (error) {
      if (!latest || (error.code && error.code !== 'RECOVERY_MISMATCH')) throw error
      const previous = storage
        .history(p.id)
        .filter(k => k.startsWith('session-'))
        .sort((a, b) => Number(b.slice(8)) - Number(a.slice(8)))[0]
      const archived = previous && storage.history(p.id, previous).journal
      const r = archived?.events.length >= latest ? archived : handoff.lastStep(p).data.journal
      requireThat(r.team === p.team, 'Restore the original team before recovering this project.')
      if (fs.existsSync(file))
        fs.copyFileSync(file, file + '.' + crypto.randomUUID() + '.damaged', fs.constants.COPYFILE_EXCL)
      const through = r.recovery ? r.events.at(-2).id : r.events.length
      console.warn('Project %d restored through event %d. Original journal preserved.', p.id, through)
      if (r.recovery) {
        r.events.at(-1).text =
          'Live journal damaged. Restored through event ' + through + '. Resume activity to continue.'
        delete r.chain
        storage.ledger(p, r)
        recovery.seal(r)
      }
      atomic(file, r)
      remember(r)
    }
  }
  // One unreadable project must not keep every other team offline. Its files are
  // left untouched, and its own commands report the fault when used.
  for (const p of projects)
    if (!p.deleted && p.team != null)
      try {
        restart(p)
      } catch (error) {
        console.error('Project %d could not be checked at startup. %s', p.id, error.message)
      }
  async function catalog() {
    const cfg = registry.load()
    const providers = await Promise.all(
      cfg.providers.map(async p => {
        try {
          return { ...p, ids: await registry.models(p) }
        } catch (e) {
          return { ...p, ids: [], error: e.cause?.code || e.message }
        }
      })
    )
    return {
      providers,
      bindings: cfg.bindings.map(({ handoff, ...b }) => b),
      teams: teams
        .filter(t => t.status === 'live')
        .map(t => ({
          id: t.id,
          name: t.name,
          people: [
            { id: 0, role: 'Orchestrator' },
            ...engines
              .get(t.id)
              .people()
              .map(a => ({ id: a.id, role: a.role }))
          ]
        }))
    }
  }
  function changeCatalog(c) {
    const cfg = registry.load()
    if (c.action === 'add') {
      requireThat(
        typeof c.name === 'string' &&
          /^[a-z][a-z0-9_]{0,31}$/.test(c.name) &&
          !cfg.providers.some(p => p.name === c.name) &&
          !registry.auth(c.name),
        'Use a new lowercase name. Providers with tokens must be configured from the terminal.'
      )
      cfg.providers.push({ name: c.name, url: registry.local(c.url) })
    } else if (c.action === 'remove') {
      requireThat(!cfg.bindings.some(b => b.provider === c.name), 'Clear the assignments for this provider first.')
      cfg.providers = cfg.providers.filter(p => p.name !== c.name)
    } else throw Error('Change models from the team workspace.')
    registry.save(cfg)
    return { ok: true }
  }

  const smoke = smokeTests.create({
    atomic,
    complete: assistant.complete,
    inspect(id) {
      const team = teams.find(t => t.id === id && t.status !== 'deleted')
      requireThat(team, 'Unknown team')
      const engine = engines.get(id)
      return {
        team,
        live: !!engine,
        agents: teamPeople(team),
        mesh: engine?.channels() || team.mesh || newMesh(),
        library: shared(team),
        busy: !!developmentFor(id)?.running,
        ready: !!engine || !assessDraft(team).reason
      }
    }
  })
  publicModels.resume().catch(() => console.error('Public models did not resume. Check Models.'))
  function teamOrchestratorChat(id, project, body) {
    return assistant.chat({
      id,
      project,
      body,
      handoff: engines.has(id) ? assignments.memory(shelf(teams.find(t => t.id === id)), null) : null,
      team: teams.find(t => t.id === id),
      engine: engines.get(id),
      currentEngine: () => engines.get(id),
      getProject: key => projects.find(p => p.id === key),
      journal,
      start: projectRuntime,
      create: projectCommand,
      proposeDocument: c => teamCommand({ action: 'library', id, ...c }),
      busy: () => projects.find(p => p.team === id && liveRuns.has(p.id)),
      atomic
    })
  }
  const channelsService = plugins.create({
    active: id => teams.some(t => t.id === id && t.status === 'live') && engines.has(id),
    atomic,
    questions: id => projects.filter(p => p.team === id).flatMap(p => liveRuns.get(p.id)?.questions?.() || []),
    async reply(id, text, control, followup) {
      const selected = !followup && control && /^project (\d+):\s*(.+)$/is.exec(text)
      const project = followup
        ? followup.project
        : selected
          ? Number(selected[1])
          : projects.find(p => p.team === id && liveRuns.has(p.id))?.id || 0
      const chat = body => teamOrchestratorChat(id, project, body)
      const latest = await chat(null)
      const pending = latest.rows.at(-1)?.proposal
      const data =
        pending && !pending.result
          ? latest
          : await chat({ op: 'send', text: selected ? selected[2] : text, clarification: followup?.clarification })
      const answer = data.rows.at(-1)
      const a = answer.proposal
      if (answer.clarification)
        return { project, clarification: answer.clarification, text: answer.text, options: answer.options }
      if (!a) return answer.text
      if (!control || a.op === 'library') return answer.text + ' Review the proposal in built-in chat.'
      const action = {
        create: 'Create project and start development',
        start: 'Start a fresh session',
        repair: 'Request a repair review'
      }[a.op]
      requireThat(action, 'Unknown proposal.')
      return {
        text: [
          action + ' · ' + a.project,
          a.brief,
          'Acceptance criteria: ' + a.criteria,
          a.direction && 'Direction: ' + a.direction,
          a.feedback && 'Feedback: ' + a.feedback
        ]
          .filter(Boolean)
          .join('\n\n'),
        async decide(op, authorized) {
          try {
            const result = await chat({ op, id: a.id, authorized })
            const proposal = result.rows.at(-1).proposal
            return a.project + (proposal.projectId ? ' (#' + proposal.projectId + ')' : '') + ' · ' + proposal.result
          } catch {
            const last = (await chat(null)).rows.at(-1)?.proposal
            if (last?.id === a.id && last.result) return a.project + ' · ' + last.result
            return 'Could not confirm this proposal. Check team status and request a current preview.'
          }
        }
      }
    }
  })
  setInterval(() => channelsService.tick().catch(() => {}), 15000).unref()
  // Telegram clients wait for an acknowledgement after a tap.
  setInterval(() => channelsService.tick(true).catch(() => {}), 2000).unref()
  // The HTTP router is the only consumer. Reassigned state is exposed through functions.
  return {
    host,
    instance,
    pages,
    data,
    benchDir,
    teams,
    engines,
    liveRuns,
    assistant,
    smoke,
    publicModels,
    channelsService,
    journal,
    readJournal,
    exportActivity,
    openActivity,
    projectFlow: id => lastActivity.get(id)?.workflow,
    shelf,
    catalog,
    changeCatalog,
    projectRuntime,
    projectCommand,
    teamOrchestratorChat,
    runBenchmark,
    forwardChannel,
    list,
    describe,
    groupInfo,
    preferences,
    teamCommand,
    setupCommand,
    projects: () => projects,
    bench: () => bench
  }
}
module.exports = { createHub }
