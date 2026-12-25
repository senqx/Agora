'use strict'
// Waiting is distinct from idle and a vote temporarily replaces dependency states.
function transition(r, e) {
  const states = (r.states ??= {})
  const set = (id, status, reason = '', waitingFor = []) => {
    if (id) states[id] = { status, reason, waitingFor }
  }
  const all = (...args) => r.actors.forEach(a => set(a.id, ...args))
  const wait = (ids, reason) => all('Waiting for input', reason, ids)
  switch (e.type) {
    case 'Connecting':
      wait([0], 'Project brief and model readiness')
      break
    case 'Objective':
      wait([0], 'Planner assignment')
      break
    case 'Delegated':
      if (e.stage === 'Proposal') wait([e.to], 'Task draft')
      set(e.to, 'Working', e.stage)
      break
    case 'Assigned':
      wait([0], 'Design and test assignments')
      break
    case 'Dependencies':
      wait(e.agents.length ? e.agents : e.waiting || [], e.text)
      for (const t of r.tickets || []) {
        if (t.done || !t.dependsOn || e.agents.includes(t.owner)) continue
        const pending = t.dependsOn.map(id => r.tickets.find(x => x.id === id)).filter(x => x && !x.done)
        if (pending.length)
          set(
            t.owner,
            'Waiting for input',
            pending.map(x => x.title).join(', '),
            pending.map(x => x.owner)
          )
      }
      for (const id of e.waiting || []) set(id, 'Waiting for input', 'Operator response', ['user'])
      break
    case 'Investigation complete':
      set(e.actor, 'Waiting for input', 'Implementation', [e.to])
      break
    case 'Read-back':
    case 'Preparing':
    case 'Planning':
    case 'Investigating':
    case 'Working':
    case 'Repair':
      if (['Working', 'Repair'].includes(e.type)) wait([e.actor], 'Implementation')
      set(e.actor, 'Working', e.stage || e.text)
      break
    case 'Verifying tests':
    case 'Testing':
      wait([e.actor], 'Browser checks')
      set(e.actor, 'Working', e.text)
      break
    case 'Test results':
      set(e.actor, 'Working', 'Source review')
      break
    case 'Queued':
      set(e.actor, 'Queued', e.text)
      break
    case 'Generating':
      set(e.actor, 'Working', e.text)
      break
    case 'Submitted':
    case 'Pilot inspection':
      wait([0], 'Checking submitted build')
      break
    case 'Consultation':
    case 'Plan ready':
      wait([0], 'Orchestrator preparing the plan')
      break
    case 'Plan feedback':
      set(e.actor, 'Waiting for input', 'Team feedback', [0])
      break
    case 'Layout':
    case 'Stage plan':
    case 'Test drafted':
    case 'Triage':
    case 'Task revision':
    case 'Patch':
    case 'Contribution':
    case 'Proposal':
    case 'Design':
    case 'Acceptance scenarios':
    case 'Review':
    case 'Diagnosis':
      for (const state of Object.values(states)) {
        state.waitingFor = state.waitingFor.filter(id => id !== e.actor)
        if (state.status === 'Waiting for input' && !state.waitingFor.length) state.reason = 'Next decision'
      }
      set(e.actor, 'Waiting for input', 'Next decision', [0])
      break
    case 'Waiting for input':
      if (e.kind === 'direction') all(e.type, 'Waiting for your direction', ['user'])
      else set(e.actor, e.type, e.text, ['user'])
      break
    case 'Direction applied':
      wait([e.to], 'Resuming work')
      set(e.to, 'Working', 'Following your direction')
      break
    case 'Input received':
      if (states[e.actor]?.status !== 'Voting') set(e.actor, 'Working', 'Resuming with answer')
      break
    case 'Disputed':
      wait([e.to], 'Independent check')
      set(e.to, 'Working', 'Investigating the dispute')
      break
    case 'Blocker routed':
      if (e.actor !== e.to) set(e.actor, 'Waiting for input', e.text, [e.to])
      break
    case 'Team blocker':
    case 'Resolution proposed':
      wait([0], 'Resolving a disputed decision')
      break
    case 'Voting':
      all('Voting', e.question)
      break
    case 'Discussion':
      all('Voting', 'Investigating anonymous claims')
      break
    case 'Final voting':
      all('Voting', 'Final vote')
      break
    case 'Initial ballot':
    case 'Assessment':
    case 'Ballot':
      set(e.actor, 'Waiting for input', 'Decision pending', [0])
      break
    case 'Decision':
      wait([0], e.yes ? 'Accepted' : 'Rejected')
      break
    case 'Ready for inspection':
    case 'Stopped':
    case 'Blocked':
    case 'Interrupted':
      all('Idle')
      break
  }
}
// A reply picks an option by its number or by its opening words, such as "approve", "stop" or
// "keep the test". Any other reply is the user's own answer.
function pick(options, text) {
  const words = value =>
    value
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
  const typed = words(text)
  const matches = options.filter(
    (option, i) => typed === String(i + 1) || (words(option) + ' ').startsWith(typed + ' ')
  )
  return typed && matches.length === 1 ? matches[0] : text
}
function inputQueue(signal, emit, r) {
  const pending = new Map()
  r.questions = []
  function ask(actor, text, details) {
    signal.throwIfAborted()
    const parts = text.split(/\s*\|\s*/).map(x => x.trim())
    const options =
      parts.length > 1 && parts[0] ? Array.from(new Set(parts.slice(1).filter(x => x && !/^other$/i.test(x)))) : []
    const direction = details?.kind === 'direction'
    const context = direction
      ? {
          kind: 'direction',
          owner: details.owner,
          stage: details.stage,
          ticket: details.ticket,
          testKey: details.testKey
        }
      : {}
    const question = {
      actor,
      text: direction ? text : options.length ? parts[0] : text,
      options: direction ? details.options : options,
      id: r.events.length + 1,
      ...context
    }
    r.questions.push(question)
    emit('Waiting for input', question.text, { actor, request: question.id, options: question.options, ...context })
    return new Promise((resolve, reject) => {
      const abort = () => {
        pending.delete(question.id)
        r.questions = r.questions.filter(x => x.id !== question.id)
        reject(signal.reason)
      }
      signal.addEventListener('abort', abort, { once: true })
      pending.set(question.id, answer => {
        signal.removeEventListener('abort', abort)
        pending.delete(question.id)
        r.questions = r.questions.filter(x => x.id !== question.id)
        emit('Input received', answer, { actor, request: question.id, ...context })
        resolve(answer)
      })
    })
  }
  function answer(id, text) {
    if (!pending.has(id) || typeof text !== 'string' || !text.trim() || text.length > 1800)
      throw Error('Select a pending question and enter 1–1800 characters.')
    pending.get(id)(text.trim())
    return { ok: true, answer: text.trim() }
  }
  // Answers from people go through reply. Recovery replays the recorded answer through answer.
  function reply(id, text) {
    const options = r.questions.find(q => q.id === id)?.options || []
    return answer(id, typeof text === 'string' ? pick(options, text.trim()) : text)
  }
  return { ask, answer, reply }
}

// A group decision is a proxy label. Never score a pending or abandoned round.
function voteScore(events, id) {
  let accepted = 0,
    rejected = 0,
    yes = 0,
    no = 0
  for (const e of events) {
    if (typeof e.yes !== 'boolean' || !e.ballots?.length) continue
    const vote = e.ballots.find(b => b.actor === id)
    if (
      typeof vote?.yes !== 'boolean' ||
      (vote.nonblocking && e.comparison?.effectiveApprovals == null) ||
      vote.kind === 'clarify' ||
      vote.originalVote === 'UNCERTAIN'
    )
      continue
    const originalYes = vote.originalVote ? vote.originalVote === 'YES' : vote.yes
    if (e.yes) {
      accepted++
      if (originalYes) yes++
    } else {
      rejected++
      if (!originalYes) no++
    }
  }
  const total = accepted + rejected,
    matches = yes + no
  return {
    accepted,
    rejected,
    yes,
    no,
    total,
    matches,
    percent: total ? Math.round((1000 * matches) / total) / 10 : null
  }
}

// Also embedded in the workspace. Keep this independent of Node and the DOM.
function chainHead(events, running) {
  const labels = {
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
    'Test verification': 'Test verification',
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
    'Criteria proposed': 'Expected results proposed',
    'Criteria approved': 'Acceptance criteria approved',
    Triage: 'Hidden test triaged',
    'Component verified': 'Component examples passed',
    'Skill proposal': 'Project skill',
    'Plan rationale': 'Plan revised',
    'Pilot failed': 'Pilot failed',
    'Repair comparison': 'Repair comparison',
    'Baseline checks': 'Baseline checks',
    'Candidate checks': 'Candidate checks',
    'Test drafted': 'Test drafted',
    'Invalid plan': 'Invalid plan',
    'Unchanged draft': 'Unchanged draft',
    'Invalid tests': 'Invalid tests',
    'Feedback delivered': 'Changes proposed',
    'Task revision': 'Task revised',
    'Task completed': 'Task completed',
    Patch: 'Correction ready',
    Contribution: 'Contribution ready',
    'Input received': 'Answer received',
    Objective: 'Goal confirmed',
    Proposal: 'Task drafted',
    Assigned: 'Task assigned',
    Design: 'Design ready',
    'Acceptance scenarios': 'Tests proposed',
    'Tests approved': 'Tests approved',
    'Challenge replay': 'Checking reproduction',
    'Challenge review': 'Independent prediction',
    'Challenge validated': 'Regression confirmed',
    'Challenge dismissed': 'Challenge dismissed',
    'Test results': 'Test results',
    Submitted: 'Version submitted',
    Review: 'Review complete',
    Approved: 'Approved',
    Blocked: 'Blocked',
    Stopped: 'Stopped',
    Interrupted: 'Interrupted',
    'Ready for inspection': 'Ready for inspection',
    Diagnosis: 'Diagnosis',
    'Operator finding': 'Issue reported',
    'Review findings': 'Findings'
  }
  const checkpoints = [],
    active = new Map()
  let work = '',
    round = null,
    received = 0
  const add = (e, title) => {
    checkpoints.push({ id: e.id, title })
    work = ''
    round = null
  }
  for (const e of events) {
    if (e.type === 'Preparing') active.set(e.actor, e.stage)
    if (
      [
        'Layout',
        'Stage plan',
        'Test drafted',
        'Design',
        'Acceptance scenarios',
        'Contribution',
        'Patch',
        'Task revision',
        'Invalid tests',
        'Unchanged draft',
        'Waiting for input'
      ].includes(e.type)
    )
      active.delete(e.actor)
    if (e.type === 'Voting' || e.type === 'Dependencies') active.clear()
    if (e.type === 'Decision') {
      add(e, e.yes ? 'Accepted' : 'Rejected')
      continue
    }
    if (e.type === 'Resumed' || e.type === 'Interrupted') {
      checkpoints.push({ id: e.id, title: labels[e.type] })
      continue
    }
    if (labels[e.type]) {
      add(e, e.type === 'Task completed' ? e.text : labels[e.type])
      if (e.type === 'Disputed') work = 'Checking disputed evidence'
      if (e.type === 'Team blocker') work = 'Orchestrator preparing a resolution'
      if (e.type === 'Submitted') work = 'Checking version ' + e.version
      else if (e.type === 'Test results') work = 'Reviewing results'
      continue
    }
    if (e.type === 'Voting') {
      round = e
      received = 0
    }
    if (round && e.decision === round.id) {
      if (e.type === 'Discussion' || e.type === 'Final voting') {
        round = { ...round, phase: e.type }
        received = 0
      }
      if (['Initial ballot', 'Assessment', 'Ballot'].includes(e.type)) received++
    }
    if (round) {
      work = (round.phase || (round.protocol ? 'Initial voting' : 'Voting')) + ' · ' + received + '/' + round.expected
      continue
    }
    if (
      [
        'Preparing',
        'Working',
        'Repair',
        'Planning',
        'Investigating',
        'Testing',
        'Draft retry',
        'Waiting for input',
        'Delegated',
        'Dependencies',
        'Connecting'
      ].includes(e.type)
    )
      work =
        e.type === 'Waiting for input'
          ? e.kind === 'direction'
            ? 'Your direction needed'
            : e.type
          : e.type === 'Preparing'
            ? 'Preparing ' + e.stage
            : e.text
  }
  if (active.size)
    work = active.size === 1 ? 'Preparing ' + [...active.values()][0] : active.size + ' agents preparing tasks'
  return {
    checkpoints,
    head: checkpoints.at(-1)?.title || 'Start',
    working: running ? work || 'Preparing next step' : null
  }
}

// Only the destination consumes the message. Intermediaries forward it unchanged.
function route(mesh, from, to) {
  if (from === to) return [from]
  const group = id => mesh.groups.find(g => g.members.includes(id))
  const x = group(from),
    y = group(to)
  const linked = (edges, a, b) => edges.some(([i, j]) => (i === a && j === b) || (j === a && i === b))
  for (const g of [x, y]) if (g && !g.members.includes(g.lead)) throw Error('Missing group lead')
  if (from && to && (mesh.full || (x && x === y) || linked(mesh.direct, from, to))) return [from, to]
  const hops = [from, x?.lead ?? from]
  if (!(x && y && linked(mesh.links, x.id, y.id))) hops.push(0)
  hops.push(y?.lead ?? to, to)
  return [...new Set(hops)]
}

// Keep the same live async frames and pending responses while the operator pauses.
function pauseGate(signal) {
  let hold, release
  const resume = () => {
    const wake = release
    hold = release = null
    wake?.()
  }
  signal.addEventListener('abort', resume, { once: true })
  return {
    get paused() {
      return !!hold
    },
    pause() {
      signal.throwIfAborted()
      if (!hold)
        hold = new Promise(resolve => {
          release = resolve
        })
    },
    resume,
    async wait() {
      while (hold) await hold
      signal.throwIfAborted()
    }
  }
}

// Use a monotonic clock. Integrate the union of active intervals and the
// number of distinct active agents separately so concurrency never inflates time.
function utilization(ids, now = () => performance.now(), previous) {
  const start = now(),
    active = new Map(),
    busy = new Map(ids.map(id => [id, previous?.agents.find(a => a.actor === id)?.modelMs || 0]))
  let last = start,
    paused = false,
    pauseMs = previous?.pausedMs || 0,
    activeMs = previous?.activeMs || 0,
    tests = 0,
    queue = 0,
    queueMs = previous?.queueAgentMs || 0
  function tick() {
    const end = now(),
      dt = end - last
    last = end
    if (paused) {
      pauseMs += dt
      return
    }
    if (active.size || tests) activeMs += dt
    for (const id of active.keys()) busy.set(id, busy.get(id) + dt)
    queueMs += dt * queue
  }
  function begin(kind, id) {
    if (kind === 'model' && !busy.has(id)) throw Error('Unknown utilization seat')
    let open = true
    const change = n => {
      tick()
      if (kind === 'browser') tests += n
      else if (kind === 'queue') queue += n
      else {
        const size = (active.get(id) || 0) + n
        if (size) active.set(id, size)
        else active.delete(id)
      }
    }
    change(1)
    return () => {
      if (open) {
        open = false
        change(-1)
      }
    }
  }
  return {
    begin,
    pause(value) {
      tick()
      paused = value
    },
    summary() {
      tick()
      const elapsedMs = last - start + (previous?.elapsedMs || 0),
        modelMs = [...busy.values()].reduce((a, b) => a + b, 0)
      const pct = (t, d) => (d ? Math.round((t * 1000) / d) / 10 : 0)
      return {
        elapsedMs: Math.round(elapsedMs),
        pausedMs: Math.round(pauseMs),
        activeMs: Math.round(activeMs),
        waitingMs: Math.round(elapsedMs - pauseMs - activeMs),
        queueAgentMs: Math.round(queueMs),
        runPercent: pct(activeMs, elapsedMs),
        teamPercent: pct(modelMs, elapsedMs * busy.size),
        agents: [...busy].map(([actor, ms]) => ({ actor, modelMs: Math.round(ms), percent: pct(ms, elapsedMs) }))
      }
    }
  }
}
// Project lifecycle is distinct from the team’s current action. This projection
// is shared by the hub, terminal and workspace. Only durable events drive it.
function workflow(r) {
  const events = r.events || []
  const last = events.at(-1)
  const state = (name, actions = [], extra = {}) => ({ state: name, actions, head: last?.id || 0, ...extra })
  if (!r.running) {
    if (last?.type === 'Interrupted' && r.recovery) return state('Interrupted', ['recover', 'save-activity', 'stop'])
    if (['Stopped', 'Blocked', 'Interrupted', 'Ready for inspection'].includes(last?.type))
      return state(last.type, ['start'])
    return state('Idle', ['start'])
  }
  if (r.paused) return state('Paused', ['resume', 'suspend', 'stop', ...(r.questions?.length ? ['input'] : [])])
  const actions = ['pause', 'suspend', 'stop']
  if (r.questions?.length) actions.push('input')
  if (r.questions?.some(q => q.kind === 'direction')) return state('Waiting', actions)
  const phase = events.findLast(e =>
    [
      'Connecting',
      'Objective',
      'Voting',
      'Discussion',
      'Final voting',
      'Decision',
      'Disputed',
      'Team blocker',
      'Resolution proposed',
      'Resolution unavailable',
      'Dispute resolved',
      'Ready for inspection',
      'Stopped',
      'Blocked'
    ].includes(e.type)
  )
  if (['Voting', 'Discussion', 'Final voting'].includes(phase?.type))
    return state('Voting', actions, { phase: phase.type, decision: phase.decision ?? phase.id })
  if (phase?.type === 'Disputed') return state('Disputed', actions, { decision: phase.sourceDecision })
  if (['Team blocker', 'Resolution proposed', 'Resolution unavailable'].includes(phase?.type))
    return state('Resolving', actions, { decision: phase.sourceDecision })
  if (r.questions?.length && !Object.values(r.states || {}).some(a => a.status === 'Working'))
    return state('Waiting', actions)
  if (phase?.type === 'Connecting') return state('Connecting', actions)
  return state('Working', actions)
}
module.exports = { workflow, transition, pick, inputQueue, voteScore, chainHead, route, pauseGate, utilization }
