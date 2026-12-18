'use strict'
// One engine per launched team: its policy, simulated task board, group map and panel routes.
const { Worker } = require('node:worker_threads')
const storage = require('../storage/storage.cjs'),
  assignments = require('./assignments.cjs'),
  activity = require('../storage/activity.cjs')
const { atomic } = storage
const { requireThat, reject, pageHeaders } = require('../server/web.cjs')
const {
  make,
  exact,
  random,
  sampler,
  minimum,
  migrate,
  newMesh,
  trimMesh,
  changeMesh,
  exchange,
  methods,
  effortLevels,
  diversify,
  checkSwarm,
  diagnostics,
  initialize,
  skill,
  rotation,
  path,
  fullGate,
  valid
} = require('./simulator.cjs')
const { validatePlan, buildTeam, workerFile } = require('./optimizer.cjs')
const { goodText, freeRole, minSize } = require('./setup.cjs')
function createEngine(file, meta, latestRun, hub) {
  const { host, shelf, shared } = hub,
    { panel, sizing, lab, conversationPanel } = hub.pages
  const initial = () => ({
    s: initialize(make()),
    floor: true,
    role: 0,
    limit: 4,
    repair: 75,
    paused: false,
    jobs: [],
    messages: [],
    seq: 0,
    revision: 0
  })
  let db = storage.readJson(file) ?? initial()
  diversify(db.s)
  db.mesh ??= newMesh()
  function recordMap(before, c) {
    const group = id => before.groups.find(x => x.id === id)?.name || 'Independent'
    const current = db.mesh.groups.find(x => x.id === c.group)
    const created = c.op === 'create' || (c.op === 'roster' && !c.group)
    let entry
    if (created) entry = ['Group created', db.mesh.groups.at(-1).name]
    else if (c.op === 'roster') entry = [current.name, current.members.length + ' members']
    else if (c.op === 'move') entry = [idName(c.agent) + ' moved', group(c.group)]
    else if (c.op === 'lead') entry = ['Lead changed', group(c.group) + ' · ' + idName(c.agent)]
    else if (c.op === 'remove') entry = ['Group removed', group(c.group)]
    else if (c.op === 'rename') entry = ['Group renamed', current.name]
    else if (c.op === 'full') entry = ['Full graph', c.enabled ? 'Enabled' : 'Disabled']
    else {
      const label = c.op === 'links' ? group : idName
      entry = [c.enabled ? 'Connected' : 'Disconnected', label(c.a) + ' ↔ ' + label(c.b)]
    }
    db.mapLog = [...(db.mapLog || []), { time: now(), title: entry[0], sub: entry[1] }].slice(-40)
  }

  const undoMeshes = [],
    redoMeshes = []
  let meshRevision = db.revision
  function channels(c) {
    if (!c) return db.mesh
    requireThat(
      !closed && c.version === db.mesh.version && c.revision === db.revision,
      'Groups or roster changed. Reload to continue.'
    )
    const prior = db.mesh,
      oldLog = db.mapLog
    if (meshRevision !== db.revision) {
      undoMeshes.length = redoMeshes.length = 0
      meshRevision = db.revision
    }
    const undo = c.op === 'undo',
      redo = c.op === 'redo'
    const source = undo ? undoMeshes : redoMeshes,
      target = undo ? redoMeshes : undoMeshes
    if (undo || redo) {
      requireThat(source.length > 0, 'No workspace edit to restore.')
      const snapshot = source.at(-1)
      db.mesh = { ...snapshot, version: prior.version + 1, next: Math.max(prior.next, snapshot.next) }
    } else db.mesh = changeMesh(prior, db.s.agents, c)
    try {
      if (undo || redo)
        db.mapLog = [...(db.mapLog || []), { time: now(), title: undo ? 'Undo' : 'Redo', sub: 'Workspace edit' }].slice(
          -40
        )
      else recordMap(prior, c)
      storage.publish({ ...shelf(meta), groups: db.mesh.groups })
      save()
    } catch (e) {
      db.mesh = prior
      db.mapLog = oldLog
      throw e
    }
    if (undo || redo) source.pop()
    else redoMeshes.length = 0
    target.push(prior)
    if (target.length > 50) target.shift()
    return db.mesh
  }
  function save() {
    if (previewing) return
    atomic(file, db)
    notifyPanel()
  }

  function check(d) {
    diversify(d.s)
    checkSwarm(d.s)
    requireThat(d.s.roles.every(freeRole), 'Orchestrator is a reserved role.')
    requireThat(
      valid(d.s) &&
        Number.isInteger(d.limit) &&
        d.limit >= 1 &&
        d.limit <= 10 &&
        Number.isInteger(d.role) &&
        d.s.roles[d.role] &&
        typeof d.floor === 'boolean' &&
        Number.isFinite(d.repair) &&
        d.repair >= 0 &&
        d.repair <= 100
    )
  }
  function scenario(d) {
    let s = structuredClone(d.s)
    if (d.floor) {
      s.rule = 0
      for (let a of s.agents) {
        a.p.fill(75)
        a.repair.fill(d.repair)
      }
    }
    return s
  }
  function assess(d) {
    check(d)
    let t = scenario(d),
      gate = fullGate(t, d),
      r = gate.rows[t.task]
    const independent = structuredClone(t)
    independent.global = 0
    independent.methodRisk = 0
    independent.groups.fill(0)
    const n = t.agents.length,
      f = t.agents.filter(a => a.bad).length,
      k = (n + 1) / 2
    const worst = Math.max(0, 1 - (f + (n - f) * 0.25) / k)
    return {
      t,
      gate,
      diversity: diagnostics(t, d, gate),
      comparison: { independent: exact(independent).acc, grouped: exact(t).acc, worst },
      curve: path(t, r, d.role, 10, 0)
    }
  }
  let model = assess(db)
  const now = () => new Date().toISOString(),
    idName = i => 'A' + String(i).padStart(2, '0')
  function post(channel, from, text, job = 0, to = null) {
    db.messages.unshift({ time: now(), channel, from, text, job, to, revision: db.revision })
    db.messages.length = Math.min(300, db.messages.length)
  }
  function peerTeam(t, excluded, proposal) {
    const agents = t.agents.filter(a => a.id !== excluded)
    if (!(agents.length % 2)) agents.splice((proposal - 1) % agents.length, 1)
    requireThat(agents.length >= 3, 'At least three independent voters are required.')
    return { ...t, agents, rule: 0 }
  }
  function policyVote(panel, truth, seed) {
    const rounds = []
    for (let i = 0; i < 3; i++) {
      const yes = sampler(panel, (seed + Math.imul(0x9e3779b9, i)) >>> 0)().ballots.map(b => b === truth)
      rounds.push({ yes, passed: yes.filter(Boolean).length > yes.length / 2 })
      if (i === 1 && rounds[0].passed === rounds[1].passed) break
    }
    return { ids: panel.agents.map(a => a.id), rounds, passed: rounds.filter(x => x.passed).length >= 2 }
  }
  function taskFloor(t, creator, worker, proposal, repeat = false) {
    const idea = exact(peerTeam(t, creator, proposal)).acc
    const policy = idea * idea * (3 - 2 * idea)
    const peer = peerTeam(t, worker.id, proposal)
    const x = exact(peer),
      oneValid = x.acc - ((x.acc - x.hist.at(-1)) * t.fp) / 100,
      oneDefective = x.acc + ((1 - x.acc - x.hist[0]) * t.detect) / 100
    const boost = x => (repeat ? x * x * (3 - 2 * x) : x)
    const valid = boost(oneValid),
      defective = boost(oneDefective)
    const p = skill(worker, t.task),
      good = p * valid,
      bad = (1 - p) * (1 - defective),
      retry = Math.max(0, 1 - good - bad)
    let success = 0
    for (let n = 0; n < Math.min(3, db.limit + 1); n++) success += good * retry ** n
    return Math.min(policy, valid, defective, policy * success)
  }
  function taskLog(title, sub) {
    db.mapLog = [...(db.mapLog || []), { time: now(), title, sub }].slice(-40)
  }
  function noteTask(j, by, text) {
    j.comments ??= []
    j.comments.push({ time: now(), by, text })
  }
  function proposeTask(c) {
    requireThat(model.gate.pass, '95% admission failed')
    requireThat(c.revision === db.revision, 'Policy changed. Reload the board.')
    requireThat(goodText(c.title, 120) && [0, 1, 2, 3].includes(c.priority), 'Enter a title and priority.')
    const t = model.t,
      creator = c.creator ?? 0,
      kind = c.kind ?? 'Task',
      description = c.description ?? ''
    requireThat(
      ['Task', 'Feature', 'Bug', 'Improvement'].includes(kind) &&
        typeof description === 'string' &&
        description.length <= 4000,
      'Choose a type and use up to 4,000 characters.'
    )
    requireThat(creator === 0 || t.agents.some(a => a.id === creator), 'Choose a creator on this team.')
    const worker =
      c.assignee == null
        ? rotation(t, t.task, db.role).find(a => a.id !== creator) || t.agents.find(a => a.id !== creator)
        : t.agents.find(a => a.id === c.assignee)
    requireThat(worker, 'Choose an assignee on this team.')
    requireThat(db.jobs.filter(unfinished).length < 100, 'Queue full')
    const proposal = (db.proposalSeq || 0) + 1
    let floor = taskFloor(t, creator, worker, proposal)
    const repeat = floor < minimum
    if (repeat) floor = taskFloor(t, creator, worker, proposal, true)
    requireThat(
      floor >= minimum,
      'This assignment models ' +
        (100 * floor).toFixed(2) +
        '% reliability, below 95%. Choose a stronger assignee or revise the team policy.'
    )
    const seed = (t.seed + Math.imul(proposal, 0x6d2b79f5)) >>> 0
    const merit = random(seed ^ 0x27d4eb2d)() < 0.75
    const vote = policyVote(peerTeam(t, creator, proposal), merit, seed)
    const project =
      c.projectId && hub.projects().find(p => p.id === c.projectId && p.status === 'Active' && p.team === meta.id)
    requireThat(!c.projectId || project, 'Select an active project assigned to this team.')
    const idea = {
      projectId: project?.id || 0,
      proposal,
      title: c.title.trim(),
      kind,
      description: description.trim(),
      priority: c.priority,
      creator,
      assignee: worker.id,
      created: now(),
      vote,
      floor,
      people: people().map(({ id, pet, role }) => ({ id, pet, role }))
    }
    db.proposalSeq = proposal
    if (!vote.passed) {
      db.declined ??= []
      db.declined.unshift(idea)
      taskLog('Idea declined', 'P-' + proposal + ' · ' + idea.title)
      return
    }
    const id = ++db.seq
    const j = {
      ...idea,
      id,
      repeat,
      voters: peerTeam(t, worker.id, proposal).agents.map(a => a.id),
      mesh: structuredClone(db.mesh),
      library: shared(meta),
      seed: (seed ^ 0x41c64e6d) >>> 0,
      task: t.task,
      taskName: t.tasks[t.task],
      revision: db.revision,
      status: 'Queued',
      reviews: [],
      ids: t.agents.map(a => a.id),
      comments: [],
      version: 0,
      withdrawals: []
    }
    db.jobs.unshift(j)
    frame(j, t)
    post('Operator', creator ? idName(creator) : 'You', 'Proposal approved · ' + j.title, id)
  }
  function taskStep(j, t) {
    const worker = t.agents.find(a => a.id === j.assignee)
    if (j.status === 'Queued') {
      j.status = 'Working'
      j.author = j.assignee
      frame(j, t)
      return
    }
    if (j.status === 'Working' || j.status === 'Repair') {
      j.version++
      j.valid = random((j.seed ^ Math.imul(0x539cf65b, j.version)) >>> 0)() < skill(worker, j.task)
      j.status = 'Review'
      frame(j, t)
      post('Team', idName(worker.id), 'Marked v' + j.version + ' ready for review.', j.id)
      return
    }
    const panel = peerTeam(t, worker.id, j.proposal),
      seed = (j.seed + Math.imul(j.version, 0x316ab22d)) >>> 0
    const rounds = [],
      requests = new Map()
    for (let i = 0; i < (j.repeat ? 3 : 1); i++) {
      const roundSeed = (seed + Math.imul(i, 0x45d9f3b)) >>> 0
      const vote = sampler(panel, roundSeed)(),
        v = exchange({ s: panel, mesh: j.mesh, truth: j.valid, seed: roundSeed }, vote)
      const votes = new Map(panel.agents.map((a, k) => [a.id, vote.ballots[k] === j.valid]))
      rounds.push({ yes: j.ids.map(id => votes.get(id) ?? null), passed: v.approved, failedCheck: v.fail })
      for (const m of v.requests) requests.set(m.id, m)
      if (i === 1 && rounds[0].passed === rounds[1].passed) break
    }
    if (j.status === 'Review' && requests.size) {
      j.status = 'Verify'
      frame(j, t, [...requests.values()])
      for (const m of requests.values())
        post('Team', idName(m.id), 'Review v' + j.version + ' with ' + idName(m.to), j.id, m.to)
      return
    }
    const approved = rounds.filter(r => r.passed).length > rounds.length / 2
    const deciding = rounds.at(-1)
    const outcome = {
      version: j.version,
      time: now(),
      seed,
      author: worker.id,
      valid: j.valid,
      yes: deciding.yes,
      passed: approved,
      failedCheck: deciding.failedCheck,
      requests: requests.size,
      rounds: j.repeat ? rounds : undefined
    }
    j.reviews.push(outcome)
    if (approved) {
      j.status = j.valid ? 'Delivered' : 'Defect escaped'
      j.done = now()
    } else {
      const reviewer = panel.agents.find(a => deciding.yes[j.ids.indexOf(a.id)] === false)
      const suggestion = methods[reviewer.method]?.[1] || 'Add evidence for the requested change.'
      noteTask(
        j,
        reviewer.id,
        'v' + j.version + ' · ' + (deciding.failedCheck ? 'Check failed. ' : 'Changes requested. ') + suggestion
      )
      if (j.reviews.length === 3) j.status = 'Decision'
      else if (j.version >= db.limit + 1) {
        j.status = 'Escalated'
        j.done = now()
      } else j.status = 'Repair'
    }
    frame(j, t, [], outcome)
    post(
      'Team',
      'Panel',
      'v' +
        j.version +
        ' · ' +
        deciding.yes.filter(Boolean).length +
        '/' +
        panel.agents.length +
        ' approve · ' +
        j.status,
      j.id
    )
  }
  function decideTask(c) {
    const j = db.jobs.find(x => x.id === c.id)
    requireThat(j?.status === 'Decision', 'This decision is no longer open.')
    const t = model.t
    if (c.action === 'withdrawVote') {
      const vote = policyVote(peerTeam(t, j.assignee, j.proposal), !j.valid, (j.seed ^ 0x82a2b175) >>> 0)
      j.withdrawals.push({ ...vote, time: now(), version: j.version })
      j.status = vote.passed ? 'Withdrawn' : 'Retained'
      frame(j, t)
      if (vote.passed) {
        j.done = now()
        return
      }
    }
    j.status = j.version >= db.limit + 1 ? 'Escalated' : 'QueuedFix'
    if (j.status === 'Escalated') j.done = now()
    frame(j, t)
  }

  const unfinished = j =>
    ['Queued', 'QueuedFix', 'Decision', 'Working', 'Review', 'Repair', 'Verify'].includes(j.status)
  function active() {
    return db.jobs.find(j => ['Working', 'Repair', 'Review', 'Verify'].includes(j.status))
  }
  let previewing = false,
    streams = new Set()
  function notifyPanel() {
    for (let stream of streams) stream.write('data: refresh\n\n')
  }
  function frame(j, t, requests = [], ballot = null) {
    j.roster ??= t.agents.map(a => ({
      id: a.id,
      assumed: a.bad ? 0 : a.p[j.task],
      pet: a.pet,
      role: t.roles[a.role],
      color: t.colors[a.role],
      model: a.model,
      family: t.names[a.g],
      method: methods[a.method][0],
      effort: effortLevels[a.effort],
      brief: a.brief
    }))
    j.frames ??= []
    j.frames.push({
      time: now(),
      status: j.status,
      voters: j.status === 'Review' ? j.voters : undefined,
      version: j.version,
      author: j.author,
      owner: j.assignee
        ? ['Working', 'Repair'].includes(j.status)
          ? j.assignee
          : null
        : j.status === 'Repair'
          ? rotation(t, j.task, db.role)[j.version % rotation(t, j.task, db.role).length]?.id
          : null,
      route: t.route,
      requests,
      ballot
    })
  }
  function preview() {
    if (!model.gate.pass) return null
    const saved = db
    try {
      previewing = true
      let j = {
        id: 1,
        title: 'Review a defective proposal',
        task: db.s.task,
        taskName: db.s.tasks[db.s.task],
        seed: 42,
        priority: 1,
        status: 'Queued',
        original: false,
        reviews: []
      }
      db = { ...saved, paused: false, jobs: [j], messages: [] }
      for (let i = 0; unfinished(j) && i < 40; i++) tick()
      return j
    } finally {
      db = saved
      previewing = false
    }
  }
  let votingPaused = false
  function tick() {
    if (votingPaused || db.paused || !model.gate.pass || db.jobs.some(j => j.measured && !j.done)) return
    let j =
      active() ||
      db.jobs
        .filter(x => unfinished(x) && x.status !== 'Decision')
        .sort((a, b) => a.priority - b.priority || a.id - b.id)[0]
    if (!j) return
    j.mesh ??= structuredClone(db.mesh)
    let t = { ...model.t, task: j.task }
    if (j.proposal) {
      if (j.status === 'QueuedFix') {
        j.status = 'Repair'
        frame(j, t)
      } else taskStep(j, t)
      save()
      return
    }
    if (j.status === 'Queued') {
      j.status = 'Review'
      j.version = 0
      j.valid = j.original
      frame(j, t)
      post('Team', 'Engine', 'Private review opened for ' + j.title, j.id)
    } else if (j.status === 'Repair') {
      let team = rotation(t, j.task, db.role),
        a = team[j.version % team.length]
      j.version++
      j.author = a.id
      j.status = 'Review'
      j.valid = random((j.seed ^ Math.imul(0x539cf65b, j.version)) >>> 0)() < skill(a, j.task)
      frame(j, t)
      post('Team', idName(a.id), 'Submitted v' + j.version + ' for independent review.', j.id)
    } else {
      let seed = (j.seed + Math.imul(j.version, 0x316ab22d)) >>> 0
      let vote = sampler(t, seed)(),
        v = exchange({ s: t, mesh: j.mesh, truth: j.valid, seed }, vote)
      if (j.status === 'Review' && v.requests.length) {
        j.status = 'Verify'
        frame(j, t, v.requests)
        for (let m of v.requests) {
          for (let k = 1; k < m.via.length; k++) {
            const from = m.via[k - 1],
              dest = m.via[k]
            post(
              m.via.length === 2 ? 'Direct' : 'Relay',
              from ? idName(from) : 'Orchestrator',
              '→ ' +
                (dest ? idName(dest) : 'Orchestrator') +
                ' · ' +
                (m.bug ? 'Reproduce defect' : 'Review requested change') +
                ' · v' +
                j.version,
              j.id,
              dest
            )
          }
        }
        save()
        return
      }
      let yes = vote.ballots.map(b => b === j.valid)
      let outcome = {
        version: j.version,
        time: now(),
        seed,
        author: j.author,
        valid: j.valid,
        yes,
        passed: v.approved,
        failedCheck: v.fail,
        requests: v.requests.length
      }
      j.reviews.push(outcome)
      j.status = v.approved
        ? j.valid
          ? 'Delivered'
          : 'Defect escaped'
        : j.version >= db.limit
          ? 'Escalated'
          : 'Repair'
      frame(j, t, [], outcome)
      post(
        'Team',
        'Panel',
        'v' + j.version + ' · ' + yes.filter(Boolean).length + '/' + yes.length + ' approve · ' + j.status,
        j.id
      )
      if (!unfinished(j)) {
        j.done = now()
        post('Operator', 'Engine', j.title + ' · ' + j.status + ' after ' + j.version + ' repairs.', j.id)
      }
    }
    save()
  }
  let runner = null
  if (db.optimizer?.status === 'running') db.optimizer.status = 'interrupted'
  function optimizerCommand(c) {
    let o = db.optimizer
    if (c.action === 'optimize') {
      requireThat(!runner, 'A search is running.')
      requireThat(db.revision === c.revision, 'Policy changed. Reload the panel before searching.')
      validatePlan(c.config)
      const current = { status: 'running', config: c.config, revision: db.revision, examined: 0, started: now() }
      const job = new Worker(workerFile, { workerData: { agoraSearch: true, base: db.s, config: c.config } })
      db.optimizer = current
      runner = job
      function receive(data) {
        if (runner !== job) return
        Object.assign(current, data)
        if (data.status !== 'running') {
          current.finished = now()
          runner = null
          save()
        }
      }
      job.on('message', receive)
      job.on('error', e => receive({ status: 'error', error: e.message }))
      job.on('exit', () => receive({ status: 'error', error: 'Search worker exited early.' }))
    } else if (c.action === 'stopSearch') {
      requireThat(runner && o.started === c.started, 'Search is not active.')
      let job = runner
      runner = null
      job.terminate()
      o.status = 'stopped'
    } else if (c.action === 'undoPlan') {
      requireThat(!latestRun()?.running, 'Stop the running project before changing the team.')
      requireThat(!latestRun()?.interrupted, 'Resume or discard the interrupted project before changing the team.')
      requireThat(
        db.previousPolicy && db.revision === c.revision && !runner && !db.jobs.some(unfinished),
        'Cannot restore now.'
      )
      const next = { ...db, ...db.previousPolicy, previousPolicy: null, revision: db.revision + 1 }
      model = assess(next)
      db = next
      post('Operator', 'Engine', 'Restored previous team.')
    } else {
      requireThat(!latestRun()?.running, 'Stop the running project before changing the team.')
      requireThat(!latestRun()?.interrupted, 'Resume or discard the interrupted project before changing the team.')
      requireThat(!db.jobs.some(unfinished), 'Finish or cancel outstanding work first.')
      requireThat(
        o?.status === 'done' && o.best && o.started === c.started && o.revision === db.revision,
        'Run a new search for this policy.'
      )
      requireThat(
        o.best.n >= minSize,
        'This team requires at least ' + minSize + ' voters. Change the optimizer minimum.'
      )
      let b = o.best,
        t = buildTeam(db.s, o.config, b.counts, b.lead)
      let next = { ...db, s: t, role: 0, limit: b.k, floor: false, revision: db.revision + 1 }
      let verified = assess(next)
      requireThat(
        verified.gate.worst.floor + 1e-14 >= o.config.goal / 100 && verified.gate.pass,
        'The full admission check failed.'
      )
      next.mesh = newMesh()
      next.previousPolicy = {
        mesh: db.mesh,
        s: db.s,
        role: db.role,
        limit: db.limit,
        floor: db.floor,
        repair: db.repair
      }
      o.applied = next.revision
      db = next
      model = verified
      post('Operator', 'Engine', 'Applied minimum-cost swarm · ' + b.n + ' voters, ' + b.k + ' repairs.')
    }
    save()
  }

  function measured(action, c) {
    if (action === 'start') {
      requireThat(model.gate.pass && !db.jobs.length, 'Benchmark needs a fresh admitted team')
      const j = {
        id: ++db.seq,
        measured: true,
        title: 'Build and verify Tideglass',
        description: c.goal,
        kind: 'Feature',
        priority: 1,
        creator: 0,
        assignee: 1,
        author: 1,
        created: now(),
        revision: db.revision,
        task: db.s.task,
        taskName: 'Release benchmark',
        ids: people().map(a => a.id),
        people: people(),
        mesh: structuredClone(db.mesh),
        library: shared(meta),
        vote: { ids: people().map(a => a.id), rounds: [{ yes: c.votes, passed: true }], passed: true },
        status: 'Queued',
        version: 0,
        reviews: [],
        comments: []
      }
      db.jobs.unshift(j)
      frame(j, model.t)
      j.status = 'Working'
      frame(j, model.t)

      post(
        'Operator',
        'Orchestrator',
        'The requirements passed. A01 owns the engine and A04 assembles the interface.',
        j.id
      )
    } else {
      const j = db.jobs.find(x => x.measured && !x.done)
      if (!j) return
      if (action === 'decision') {
        j.decisions ??= []
        j.decisions.push(c)
      } else if (action === 'review') {
        j.version = c.version
        j.status = 'Review'
        j.voters = j.ids.slice()
        frame(j, model.t)
        j.status = 'Verify'
        frame(j, model.t, c.requests)
        for (const m of c.requests)
          post('Team', idName(4), 'Sent v' + j.version + ' to ' + idName(m.to) + ' for verification.', j.id, m.to)
      } else if (action === 'result') {
        const yes = c.votes || j.ids.map(id => c.results.find(x => x.id === id)?.yes ?? null)
        const r = {
          yes,
          version: c.version,
          author: 1,
          passed: c.passed,
          valid: c.passed,
          failedCheck: !c.passed,
          requests: c.failed.length,
          time: now(),
          hash: c.hash,
          measured: true
        }
        j.reviews.push(r)
        for (const f of c.failed) {
          noteTask(j, f.id, f.check + ' · ' + f.reason)
          post('Team', idName(f.id), f.check + ' failed · ' + f.reason, j.id, 1)
        }
        j.status = c.passed ? 'Delivered' : 'Repair'
        if (c.passed) j.done = now()
        post(
          'Operator',
          'Orchestrator',
          'Build v' +
            j.version +
            ' · ' +
            yes.filter(Boolean).length +
            '/' +
            yes.length +
            ' approvals. ' +
            (c.passed ? 'Release checks passed.' : 'Required checks failed. Release blocked.'),
          j.id
        )
        frame(j, model.t, [], r)
      } else if (action === 'failed') {
        j.status = 'Escalated'
        j.done = now()
        frame(j, model.t)
        post('Operator', 'Orchestrator', c.error, j.id)
      }
    }
    save()
  }

  function command(c) {
    requireThat(!closed, 'Team deleted.')
    if (['optimize', 'stopSearch', 'applyPlan', 'undoPlan'].includes(c.action)) return optimizerCommand(c)
    if (c.action === 'pause' || c.action === 'resume') {
      db.paused = c.action === 'pause'
      post('Operator', 'You', db.paused ? 'Queue paused' : 'Queue resumed')
    } else if (c.action === 'settings') {
      // A live project run keeps the roster it started with. Changing the team
      // under it would leave the run and every later start out of step.
      requireThat(!latestRun()?.running, 'Stop the running project before changing the team.')
      requireThat(!latestRun()?.interrupted, 'Resume or discard the interrupted project before changing the team.')
      requireThat(!db.jobs.some(unfinished), 'Finish or cancel outstanding work first.')
      requireThat(c.revision === db.revision, 'Configuration changed. Reload the panel.')
      requireThat(
        c.s.agents.length >= minSize && c.s.agents.every(a => goodText(a.brief, 4000)),
        'Meet the team minimum and initialize all agents.'
      )
      // Undo restores the team from before the last plan. Once the team is edited by
      // hand, that restore would silently discard the edit, so it is withdrawn.
      let next = {
        ...db,
        s: initialize(migrate(c.s)),
        floor: c.floor,
        role: c.role,
        limit: c.limit,
        repair: c.repair,
        previousPolicy: null
      }
      let updated = assess(next)
      next.mesh = trimMesh(structuredClone(db.mesh), next.s.agents)
      next.revision++
      db = next
      model = updated
      post('Operator', 'Engine', 'Saved policy ' + db.revision + ' · ' + (model.gate.pass ? 'admitted' : 'locked'))
    } else if (c.action === 'submit' || c.action === 'proposeTask') {
      proposeTask(c)
    } else if (c.action === 'withdrawVote' || c.action === 'continueTask') {
      decideTask(c)
    } else if (c.action === 'commentTask') {
      const j = db.jobs.find(x => x.id === c.id)
      requireThat(j && goodText(c.text, 2000), 'Enter a comment up to 2,000 characters.')
      noteTask(j, 0, c.text.trim())
    } else if (c.action === 'cancel') {
      let j = db.jobs.find(x => x.id === c.id && unfinished(x))
      requireThat(j && !j.proposal && !j.measured, 'Use the withdrawal vote after three rejections.')
      j.status = 'Cancelled'
      j.done = now()
      frame(j, model.t)
      post('Operator', 'You', 'Cancelled', j.id)
    } else if (c.action === 'note') {
      requireThat(typeof c.text === 'string' && c.text.trim() && c.text.length <= 500)
      let a = db.s.agents.find(x => x.id === c.to)
      requireThat(a || c.to === 0)
      post(a ? 'Direct' : 'Team', 'You', (a ? '→ ' + idName(a.id) + ' · ' : '') + c.text.trim(), 0, c.to)
    } else throw Error('Unknown command')
    save()
  }
  function state() {
    const development = latestRun()
    return {
      modelMap: assignments.mapping(meta.id, people()),
      skills: shared(meta).filter(x => x.kind === 'skill'),
      libraryRevision: meta.library?.revision || 0,
      teamName: meta.name,
      channel: meta.channel,
      ...db,
      model,
      development,
      liveProject: !!development?.running,
      heartbeat: now()
    }
  }
  const handle = async (req, res) => {
    function send(data, code = 200, type = 'application/json') {
      res.writeHead(code, pageHeaders(type === 'text/html'))
      res.end(type === 'application/json' ? JSON.stringify(data) : data)
    }
    try {
      requireThat(req.headers.host === host, 'Use the printed loopback address')
      if (req.method === 'GET' && req.url === '/')
        return send(
          panel
            .replace(
              '/*ACTIVITY_HELPERS*/',
              () =>
                activity.voteScore.toString() +
                '\n' +
                activity.chainHead.toString() +
                '\n' +
                storage.milestone.toString()
            )
            .replace('</html>', () => conversationPanel + '</html>'),
          200,
          'text/html'
        )
      if (req.method === 'GET' && req.url === '/Agora.html') return send(sizing, 200, 'text/html')
      if (req.method === 'GET' && (req.url === '/lab' || req.url === '/Agora-Team.html'))
        return send(lab, 200, 'text/html')
      if (req.method === 'GET' && req.url === '/guidance')
        return send(
          shared(meta).map(r => ({ ...r, text: meta.library.docs.find(x => x.name === r.name).versions.at(-1).text }))
        )
      if (req.method === 'GET' && req.url === '/state') return send(state())
      if (req.method === 'GET' && req.url === '/preview') return send(preview())
      if (req.method === 'GET' && req.url === '/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'X-Content-Type-Options': 'nosniff'
        })
        streams.add(res)
        res.write('data: ready\n\n')
        res.on('close', () => streams.delete(res))
        return
      }
      if (req.method === 'POST' && req.url === '/command') {
        requireThat(
          req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json',
          'Local panel only'
        )
        let body = ''
        req.setEncoding('utf8')
        for await (let chunk of req) {
          body += chunk
          requireThat(body.length <= 1500000, 'Settings too large')
        }
        command(JSON.parse(body))
        return send(state())
      }
      send({ error: 'Unknown route' }, 404)
    } catch (e) {
      reject(res, e)
    }
  }

  function summary() {
    let j = active()
    return {
      n: db.s.agents.length,
      paused: db.paused,
      active: j?.title,
      colors: db.s.colors,
      notes: db.messages
        .filter(m => m.channel === 'Operator')
        .slice(0, 8)
        .reverse()
    }
  }
  function contact(msg, p) {
    let lower = msg.toLowerCase(),
      answer
    if (meta.channel === 'inbox' || lower.startsWith('task ')) {
      let title = meta.channel === 'inbox' ? msg : msg.slice(5).trim()
      command({ action: 'submit', title, priority: p, valid: false, revision: db.revision })
      answer =
        db.jobs[0]?.proposal === db.proposalSeq
          ? 'Approved ticket #' + db.seq + ' · ' + title
          : 'Proposal declined · ' + title
    } else if (lower === 'pause' || lower === 'resume') {
      command({ action: lower })
      answer = db.paused ? 'Queue paused.' : 'Queue running.'
    } else {
      post('Operator', 'You', msg)
      answer =
        msg === meta.purpose && meta.name.startsWith('Tideglass · ')
          ? 'I’ll submit the game contract for a creation vote and require every release check to pass.'
          : lower === 'status'
            ? db.s.agents.length +
              ' voters · ' +
              (db.paused ? 'Paused' : active()?.title || 'Idle') +
              ' · ' +
              db.jobs.filter(j => j.status === 'Queued').length +
              ' queued.'
            : 'Commands available here are status, pause, resume and task followed by a title.'
    }
    post('Operator', 'Orchestrator', answer)
    save()
    return summary()
  }
  let closed = false
  const timer = setInterval(() => {
    try {
      tick()
    } catch (e) {
      db.paused = true
      console.error('Paused', e.message)
    }
  }, 1200)
  function close() {
    closed = true
    clearInterval(timer)
    if (runner) {
      const job = runner
      runner = null
      job.terminate()
    }
    for (const stream of streams) stream.end()
    streams.clear()
  }
  function people() {
    return db.s.agents.map(a => ({ id: a.id, pet: a.pet, role: db.s.roles[a.role], brief: a.brief }))
  }
  return {
    setVoting: value => {
      votingPaused = value
    },
    handle,
    summary,
    contact,
    close,
    people,
    channels,
    measured,
    admitted: () => model.gate.pass,
    projectWork: id => db.jobs.some(j => j.projectId === id && !j.done),
    roleColors: () => db.s.colors,
    roleNames: () => db.s.roles,
    mapLog: () => db.mapLog,
    policyRevision: () => db.revision
  }
}
module.exports = { createEngine }
