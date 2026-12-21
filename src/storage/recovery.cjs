'use strict'
// A private checkpoint complements the high-level, human-readable ledger.
// Capture the results of external calls, never credentials or hidden reasoning.
const { createHash } = require('node:crypto')
const activity = require('./activity.cjs')
const storage = require('./storage.cjs')
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const same = (a, b) => hash(a) === hash(b)
const mismatch = reason => Object.assign(Error('Cannot recover safely. ' + reason), { code: 'RECOVERY_MISMATCH' })
function checkpoint(r, session, context, profile) {
  r.recovery = {
    version: 1,
    offset: r.events.length,
    seed: structuredClone(session),
    context: structuredClone(context),
    profile: structuredClone(profile),
    effects: [],
    reads: []
  }
}
function seal(r) {
  if (!r.recovery) return
  r.recoveryHash = hash([
    r.project,
    r.team,
    r.actors,
    r.mesh,
    r.events,
    r.tickets,
    r.questions,
    r.sessions,
    r.recovery,
    r.chain.head
  ])
}
function validate(p, r) {
  const c = r?.recovery
  if (
    c?.version !== 1 ||
    !r.recoveryHash ||
    c.seed.id !== r.sessions.at(-1)?.id ||
    p.id !== r.project ||
    !same([p.name, p.brief, p.criteria], c.profile.objective)
  )
    throw mismatch('Missing or incompatible checkpoint.')
  storage.ledger(p, r)
  const copy = { ...r }
  seal(copy)
  if (copy.recoveryHash !== r.recoveryHash) throw mismatch('The checkpoint differs from the recorded state.')
  if (
    !Number.isSafeInteger(c.offset) ||
    c.offset < 0 ||
    !r.sessions.every((s, i) => s.id === i + 1) ||
    !r.events.every(
      (e, i) =>
        e.id === i + 1 && r.sessions[e.session - 1] && (i < c.offset ? e.session < c.seed.id : e.session === c.seed.id)
    ) ||
    r.events[c.offset]?.type !== 'Connecting'
  )
    throw mismatch('Invalid event order.')
  return c
}
function verifyTeam(r, people, mesh, session) {
  const bindings = s => [s.assignments.map(a => [a.actor, a.model]), s.implementation?.model]
  if (!same(r.actors, people) || !same(r.mesh, mesh) || !same(bindings(r.recovery.seed), bindings(session)))
    throw mismatch(
      'The roster, communication graph or model assignments changed. Restore the suggested team or its bindings.'
    )
}

// Drive the original control flow through the durable prefix. Use the order in
// which parallel replies actually finished, not the order they were requested.
// No new model/browser work is dispatched before the entire prefix agrees.
function recorder(r, restoring, signal) {
  const c = r.recovery
  const prefix = restoring ? r.events.splice(c.offset) : []
  if (restoring) {
    r.tickets = r.tickets.filter(t => t.session !== c.seed.id)
    r.states = {}
    r.questions = []
  }
  let onReady,
    replaying = restoring,
    at = 0,
    index = 0,
    syncIndex = 0,
    error
  const pending = new Map(),
    counts = new Map()
  const done = Promise.withResolvers()
  const passThrough = new Set(['Interrupted', 'Resumed', 'Queued', 'Generating'])
  function next() {
    while (replaying && passThrough.has(prefix[at]?.type) && c.effects[index]?.after !== r.events.length) {
      const e = prefix[at++]
      r.events.push(e)
      if (e.type !== 'Interrupted') activity.transition(r, e)
    }
    return prefix[at]
  }
  function caughtUp() {
    if (!replaying || !onReady || next() || index !== c.effects.length || syncIndex !== c.reads.length) return
    replaying = false
    try {
      onReady()
      for (const p of pending.values()) p.resolve(null)
      pending.clear()
      done.resolve()
    } catch (e) {
      replaying = true
      fail(e)
      throw e
    }
  }
  function consume(type, text, data) {
    caughtUp()
    if (!replaying) return null
    const old = next()
    const stamp = e => [
      e.type,
      e.text,
      e.actor,
      e.to,
      e.decision,
      e.request,
      e.ticket,
      e.version,
      e.digest,
      e.sourceDecision,
      e.question,
      e.stage
    ]
    if (!old || !same(stamp(old), stamp({ type, text, ...data })))
      throw mismatch('Different activity at event ' + (r.events.length + 1) + '.')
    at++
    activity.transition(r, old)
    r.events.push(old)
    caughtUp()
    return old
  }
  const failure = e => ({ message: e.message, code: e.code, status: e.status })
  function saved(item) {
    if (item.failure) {
      const { message, code, status } = item.failure
      throw Object.assign(Error(message), { code, status })
    }
    return structuredClone(item.value)
  }
  function sync(name, args, fn) {
    caughtUp()
    const key = hash([name, args])
    if (!replaying) {
      // A refused read can be part of a valid conversation. The file may
      // already exist by the time this request is replayed.
      try {
        const value = fn()
        c.reads.push({ key, value: structuredClone(value) })
        return value
      } catch (e) {
        c.reads.push({ key, failure: failure(e) })
        throw e
      }
    }
    const item = c.reads[syncIndex++]
    if (item?.key !== key) throw mismatch('A saved ' + name + ' operation differs.')
    caughtUp()
    return saved(item)
  }
  function wrap(obj, methods) {
    if (!obj) return obj
    const wrapped = { ...obj }
    for (const name of methods) wrapped[name] = (...args) => sync(name, args, () => obj[name](...args))
    return wrapped
  }
  async function effect(name, args, run) {
    caughtUp()
    const base = hash([name, args])
    const n = (counts.get(base) || 0) + 1
    counts.set(base, n)
    const key = base + '-' + n
    if (replaying) {
      const deferred = Promise.withResolvers()
      pending.set(key, deferred)
      const old = await deferred.promise
      if (old) return saved(old)
    }
    signal.throwIfAborted()
    try {
      const value = await run()
      c.effects.push({ key, after: r.events.length, value: structuredClone(value) })
      return value
    } catch (e) {
      // A request cancelled because a sibling failed has no result of its own. Recording
      // it would replay the cancellation and stop the retry that recovery promises.
      if (!signal.aborted && e?.name !== 'AbortError') {
        c.effects.push({ key, after: r.events.length, failure: failure(e) })
        if (name === 'model') e.failedModelEffect = key
      }
      throw e
    }
  }
  function fail(e) {
    if (error || !replaying) return
    error = e
    for (const p of pending.values()) p.reject(e)
    pending.clear()
    done.reject(e)
  }
  function start({ answer, ready }) {
    if (!replaying) return
    onReady = ready
    caughtUp()
    function step() {
      if (error || !replaying) return
      try {
        signal.throwIfAborted()
        const event = next(),
          item = c.effects[index]
        if (item && item.after === r.events.length) {
          // Replies committed together may have arrived in the same turn.
          do {
            const response = c.effects[index]
            const wait = pending.get(response.key)
            if (!wait) throw mismatch('Expected another saved operation at event ' + r.events.length + '.')
            pending.delete(response.key)
            index++
            wait.resolve(response)
          } while (c.effects[index]?.after === r.events.length && pending.has(c.effects[index].key))
        } else if (event?.type === 'Input received') {
          answer(event.request, event.text)
        } else if (!event && !item && syncIndex === c.reads.length) {
          caughtUp()
          return
        } else throw mismatch('Replay stopped before event ' + (r.events.length + 1) + '.')
        setImmediate(step)
      } catch (e) {
        fail(e)
      }
    }
    setImmediate(step)
  }
  return {
    // New optional events must not change the requests replayed from old checkpoints.
    nextIs(type) {
      return replaying && next()?.type === type
    },
    get replaying() {
      return replaying
    },
    consume,
    effect,
    wrap,
    start,
    fail,
    done: done.promise
  }
}
// The journal and its chain must advance together, including on restart.
function interrupt(p, r, time = new Date().toISOString()) {
  if (!r.running) return false
  if (r.recovery) validate(p, r)
  storage.ledger(p, r)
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
    r.workflow = activity.workflow(r)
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
  activity.transition(r, event)
  r.events.push(event)
  storage.ledger(p, r, false)
  if (r.recovery) {
    r.workflow = activity.workflow(r)
    seal(r)
  }
  return true
}
module.exports = {
  interrupt,
  checkpoint,
  seal,
  validate,
  verifyTeam,
  recorder,
  hash,
  same,
  mismatch
}
