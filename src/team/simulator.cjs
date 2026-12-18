'use strict'
// Voting model: panel accuracy under shared errors, repair paths, admission gate and group routing.
// Pure calculations on plain data. Nothing here reads files or calls a model.
const { requireThat } = require('../server/web.cjs')
const { route } = require('../storage/activity.cjs')
const roles = ['Software engineer', 'Tester', 'Bug hunter', 'Security specialist', 'Designer', 'Manager']
const colors = ['#428cf5', '#a478ff', '#ed8645', '#16b49a', '#e36093', '#c6a139']
const tasks = ['Implementation', 'Quality review', 'Debugging', 'Security', 'Design']
const profiles = [
  [86, 76, 77, 68, 71],
  [74, 90, 78, 68, 74],
  [78, 83, 91, 75, 67],
  [70, 74, 76, 94, 62],
  [76, 69, 63, 61, 92],
  [74, 78, 72, 72, 80]
]
function make(n = 21) {
  let roleset = [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5]
  return {
    roles: roles.slice(),
    colors: colors.slice(),
    tasks: tasks.slice(),
    names: ['Alpha', 'Beta', 'Gamma', 'Delta'],
    next: n + 1,
    task: 0,
    global: 0,
    target: 95,
    route: 0,
    detect: 80,
    fp: 0.5,
    kinds: [1, 0, 0, 1, 1, 1],
    seed: 42,
    rule: 0,
    groups: [10, 10, 10, 10],
    agents: Array.from({ length: n }, (_, i) => {
      let role = roleset[i % 21]
      return { id: i + 1, role, g: i % 4, p: profiles[role].slice(), bad: false }
    })
  }
}
function prep(s) {
  return s.agents.map(a => {
    let p = a.p[s.task] / 100,
      q = Math.max(0.5, Math.min(0.99, p))
    return { ...a, skill: p, actual: a.bad ? 0 : p, w: Math.log(q / (1 - q)) }
  })
}
function buckets(s, agents) {
  return s.groups.map((r, g) => agents.filter(a => a.g === g))
}
function convolve(a, b) {
  let v = Array(a.length + b.length - 1).fill(0)
  a.forEach((x, i) => b.forEach((y, j) => (v[i + j] += x * y)))
  return v
}
function independent(a) {
  return a.reduce((v, x) => convolve(v, [1 - x.actual, x.actual]), [1])
}
// One common uniform draw, different thresholds. Sorted gaps give the exact count distribution.
function together(a) {
  let ps = [0, ...a.map(x => x.actual).sort((a, b) => a - b), 1]
  return ps
    .slice(1)
    .map((x, i) => x - ps[i])
    .reverse()
}
function blend(a, b, r) {
  return a.map((x, i) => x * (1 - r) + b[i] * r)
}
function exact(s) {
  let a = prep(s),
    v = [1]
  buckets(s, a).forEach(
    (b, g) =>
      (v = convolve(v, blend(sharedWithin(s, b, independent, together, convolve), together(b), s.groups[g] / 100)))
  )
  let hist = blend(v, together(a), s.global / 100)
  const win = x =>
    Math.min(
      1,
      x.slice((a.length + 1) / 2).reduce((u, y) => u + y, 0)
    )
  return { hist, acc: win(hist), iid: win(independent(a)) }
}
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x)
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}
function sampler(s, seed) {
  let rng = random(seed),
    a = prep(s),
    u = s.groups.map(() => 0),
    ballots = a.map(() => false)
  return () => {
    let shared = rng() < s.global / 100,
      common = rng()
    for (let i = 0; i < u.length; i++) {
      let joint = rng() < s.groups[i] / 100,
        draw = rng()
      u[i] = shared ? common : joint ? draw : -1
    }
    let score = 0,
      count = 0
    let methodDraws = new Map()
    if (s.methodRisk)
      for (let x of a) {
        let key = x.g * 100 + x.method
        if (!methodDraws.has(key)) methodDraws.set(key, rng() < s.methodRisk / 100 ? rng() : -1)
      }
    for (let i = 0; i < a.length; i++) {
      let x = a[i],
        v = rng(),
        sub = methodDraws.get(x.g * 100 + x.method),
        ok = (u[x.g] >= 0 ? u[x.g] : sub >= 0 ? sub : v) < x.actual
      ballots[i] = ok
      count += +ok
      score += ok ? x.w : -x.w
    }
    let equal = count > a.length / 2,
      tie = Math.abs(score) < 1e-10
    return { equal, weighted: tie ? equal : score > 0, tie, count, ballots, shared, groups: u.map(v => v >= 0) }
  }
}
function batch(s, n = 20000) {
  let sample = sampler(s, s.seed),
    gain = 0,
    loss = 0,
    ties = 0,
    e = 0
  for (let i = 0; i < n; i++) {
    let v = sample()
    gain += +(v.weighted && !v.equal)
    loss += +(!v.weighted && v.equal)
    ties += +v.tie
    e += +v.equal
  }
  let delta = (gain - loss) / n
  return {
    gain,
    loss,
    ties,
    e: e / n,
    w: (e + gain - loss) / n,
    delta,
    n,
    se: Math.sqrt(Math.max(0, (gain + loss) / n - delta * delta) / n)
  }
}

const minimum = 0.95
function migrate(t) {
  t.target = 95
  t.route ??= 0
  t.fp ??= 0.5
  t.detect ??= 80
  t.kinds ??= t.roles.map((_, i) => ([1, 2].includes(i) ? 0 : 1))
  return t
}
// A lower bound on weighted wins. Round correct weight down, keep the true threshold.
function weightedFloor(t) {
  let a = prep(t)
  if (a.every(x => x.w === a[0].w)) return exact(t).acc
  let threshold = a.reduce((z, x) => z + x.w, 0) / 2 + 1e-9
  for (let x of a) x.units = Math.floor(x.w * 32)
  function common(b) {
    let total = b.reduce((z, x) => z + x.units, 0),
      p = 0,
      v = new Float64Array(total + 1)
    for (let x of [...b].sort((l, r) => l.actual - r.actual)) {
      v[total] += x.actual - p
      p = x.actual
      total -= x.units
    }
    v[0] += 1 - p
    return v
  }
  function mul(a, b) {
    let v = new Float64Array(a.length + b.length - 1)
    for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) if (b[j]) v[i + j] += a[i] * b[j]
    return v
  }
  let v = [1]
  buckets(t, a).forEach((b, i) => {
    let makeIndependent = part => {
      let u = [1]
      for (let x of part) {
        if (!x.units) continue
        let y = new Float64Array(x.units + 1)
        y[0] = 1 - x.actual
        y[x.units] = x.actual
        u = mul(u, y)
      }
      return u
    }
    let u = sharedWithin(t, b, makeIndependent, common, mul)
    v = mul(v, blend(u, common(b), t.groups[i] / 100))
  })
  return Math.min(
    1,
    blend(v, common(a), t.global / 100).reduce((z, p, i) => z + (i / 32 > threshold ? p : 0), 0)
  )
}
function qualify(t) {
  let rows = t.tasks.map((_, task) => {
    let q = { ...t, task },
      x = exact(q),
      raw = q.rule ? weightedFloor(q) : x.acc
    // A unanimous correct vote on a valid proposal never opens a check.
    let valid = raw - ((raw - Math.min(raw, x.hist.at(-1))) * q.fp) / 100
    let defective = raw + (Math.max(0, 1 - raw - x.hist[0]) * q.detect) / 100
    return { task, raw, valid, defective, floor: Math.min(valid, defective) }
  })
  let worst = rows.reduce((a, b) => (a.floor <= b.floor ? a : b))
  return { rows, worst, pass: worst.floor >= minimum }
}
// Sealed ballots are immutable. Every no vote opens a typed request.
// A single proposal-level test is cached across duplicate reports.
function settle(t, events) {
  let votes = new Map(),
    failed = false
  for (let e of events) {
    if (e.kind === 'vote') {
      if (votes.has(e.id) && votes.get(e.id) !== e.yes) throw Error('Conflicting ballot')
      votes.set(e.id, e.yes)
    } else if (e.kind === 'check' && e.fail) failed = true
  }
  let count = 0,
    score = 0
  for (let x of prep(t)) {
    if (!votes.has(x.id)) throw Error('Missing ballot')
    let yes = votes.get(x.id)
    count += +yes
    score += yes ? x.w : -x.w
  }
  let initial = t.rule && Math.abs(score) >= 1e-10 ? score > 0 : count > t.agents.length / 2
  return { initial, approved: initial && !failed }
}
function newMesh(full = false) {
  return { groups: [], links: [], direct: [], full, next: 1, version: 0 }
}
function memberGroup(net, id) {
  return net.groups.find(g => g.members.includes(id))
}
function pairHas(edges, a, b) {
  return edges.some(([i, j]) => (i === a && j === b) || (i === b && j === a))
}
function routeFor(net, a, b) {
  if (a == null || b == null) return [a, b]
  return route(net, a, b)
}
function trimMesh(net, agents, removed) {
  const ids = new Set(agents.map(a => a.id))
  const map = id => (!removed ? id : id === removed ? null : id > removed ? id - 1 : id)
  for (const g of net.groups) {
    g.members = g.members.map(map).filter(i => ids.has(i))
    g.lead = map(g.lead)
    if (!g.members.includes(g.lead)) g.lead = g.members[0] || null
  }
  net.direct = net.direct.map(p => p.map(map)).filter(p => p.every(i => ids.has(i)))
  return net
}
function changeMesh(base, agents, c) {
  const net = structuredClone(base)
  const check = (v, msg) => {
    if (!v) throw Error(msg)
  }
  const agent = id => agents.some(x => x.id === id)
  const group = id => net.groups.find(x => x.id === id)
  const g = group(c.group)
  if (c.op === 'roster') {
    check(
      Array.isArray(c.ids) &&
        c.ids.length <= agents.length &&
        c.ids.every(agent) &&
        new Set(c.ids).size === c.ids.length,
      'Select valid, distinct agents.'
    )
    check(g || c.group === 0, 'Unknown group.')
    let result = g ? net : changeMesh(net, agents, { op: 'create', name: c.name })
    const target = g || result.groups.at(-1)
    for (const id of target.members)
      if (!c.ids.includes(id)) result = changeMesh(result, agents, { op: 'move', agent: id, group: 0 })
    for (const id of c.ids)
      if (!target.members.includes(id)) result = changeMesh(result, agents, { op: 'move', agent: id, group: target.id })
    result.version = base.version + 1
    return result
  }
  if (c.op === 'create' || c.op === 'rename') {
    const name = typeof c.name === 'string' ? c.name.trim() : ''
    check(
      name && name.length <= 40 && !['orchestrator', 'unassigned'].includes(name.normalize('NFKC').toLowerCase()),
      'Choose a group name other than Orchestrator or Unassigned.'
    )
    check(
      !net.groups.some(x => x.name.toLowerCase() === name.toLowerCase() && (c.op === 'create' || x !== g)),
      'That name is already in use.'
    )
    if (c.op === 'create') {
      check(net.groups.length < 101, 'Maximum of 101 groups.')
      net.groups.push({ id: net.next++, name, members: [], lead: null })
    } else {
      check(g, 'Unknown group.')
      g.name = name
    }
  } else if (c.op === 'remove') {
    check(g, 'Unknown group.')
    net.groups = net.groups.filter(x => x !== g)
    net.links = net.links.filter(p => !p.includes(g.id))
  } else if (c.op === 'move') {
    check(agent(c.agent) && (c.group === 0 || g), 'Choose an agent and a valid group.')
    const old = memberGroup(net, c.agent)
    if (old !== g) {
      if (old) {
        old.members = old.members.filter(x => x !== c.agent)
        if (old.lead === c.agent) old.lead = old.members[0] || null
      }
      if (g) {
        g.members.push(c.agent)
        g.lead ??= c.agent
      }
    }
  } else if (c.op === 'lead') {
    check(g && g.members.includes(c.agent), 'Choose a lead from this group.')
    g.lead = c.agent
  } else if (['links', 'direct'].includes(c.op)) {
    const valid = c.op === 'links' ? group : agent
    check(valid(c.a) && valid(c.b) && c.a !== c.b && typeof c.enabled === 'boolean', 'Select two different endpoints.')
    const edges = net[c.op],
      has = pairHas(edges, c.a, c.b)
    if (c.enabled) {
      check(!has, 'Already connected.')
      edges.push([c.a, c.b])
    } else net[c.op] = edges.filter(p => !p.includes(c.a) || !p.includes(c.b))
  } else if (c.op === 'full' && typeof c.enabled === 'boolean') net.full = c.enabled
  else throw Error('Unknown connection change.')
  net.version++
  return net
}

function exchange(row, x) {
  let t = row.s,
    agents = t.agents,
    events = [],
    requests = [],
    rng = random(row.seed ^ 0x8743128)
  let fail = rng() < (row.truth ? t.fp : t.detect) / 100
  for (let [i, a] of agents.entries()) {
    let yes = x.ballots[i] === row.truth
    events.push({ kind: 'vote', id: a.id, yes })
    if (yes) continue
    let next = agents.slice(i + 1).concat(agents.slice(0, i))
    let recipient = next.find(b => b.g !== a.g) || next[0]
    requests.push({
      id: a.id,
      to: recipient?.id,
      ...(row.mesh ? { via: routeFor(row.mesh, a.id, recipient?.id) } : {}),
      bug: t.kinds[a.role] === 0
    })
  }
  // The coordinator batches forwarded requests. Direct peers receive them immediately.
  let inboxes = new Map(),
    queue = []
  function deliver(r) {
    if (!inboxes.has(r.to)) inboxes.set(r.to, new Map())
    inboxes.get(r.to).set(r.id, r)
  }
  for (let r of requests) {
    if (r.via) {
      // Each hop relays the original request. Only the destination checks it.
      let path = r.via
      for (let k = 1; k < path.length; k++) {
        let from = path[k - 1],
          to = path[k]
        if (from && to && routeFor(row.mesh, from, to).length !== 2) throw Error('Invalid relay')
        if (k === path.length - 1) deliver(r)
      }
    } else if (t.route) queue.push(r)
    else deliver(r)
  }
  queue.reverse().forEach(deliver)
  for (let [recipient, mail] of inboxes) {
    for (let report of mail.values()) {
      events.push({ kind: 'check', id: recipient, replyTo: report.id, fail })
    }
  }
  let decision = settle(t, events),
    copies = t.route ? 1 : agents.length
  // Simulate a sealed round, complete delivery and different inbox order at each replica.
  for (let i = 0; i < copies; i++) {
    let inbox = events.slice(i).concat(events.slice(0, i)).reverse()
    inbox.push(inbox[0])
    let d = settle(t, inbox)
    if (d.approved !== decision.approved || d.initial !== decision.initial) throw Error('Replay divergence')
  }
  return { ...decision, requests, fail: requests.length ? fail : null, copies, win: decision.approved === row.truth }
}

const methods = [
  ['Requirements', 'Translate each requirement into a check. Identify missing or ambiguous behavior.'],
  [
    'Counterexample',
    'Find the smallest example that contradicts the proposal. Try boundary values and unexpected orderings.'
  ],
  [
    'Independent solution',
    'Solve from the specification before comparing against the proposal. Identify meaningful differences.'
  ],
  ['Regression', 'Trace what existing behavior might change. Specify an example that should stay unchanged.'],
  ['Invariants', 'Write down properties that must hold. Trace the proposal step by step and look for violations.'],
  ['Evidence audit', 'Separate observed facts from assumptions. Report which conclusions lack independent evidence.'],
  ['Failure recovery', 'Test partial completion, interrupted work and retries. Check for inconsistent outcomes.']
]
const effortLevels = ['Default', 'Low', 'Medium', 'High']
function diversify(t) {
  t.methodRisk ??= 0
  t.agents.forEach((a, i) => {
    a.method ??= i % methods.length
    a.effort ??= 0
    a.model ??= 'Model ' + t.names[a.g]
  })
  return t
}
function checkSwarm(t) {
  requireThat(Number.isFinite(t.methodRisk) && t.methodRisk >= 0 && t.methodRisk <= 100)
  const byModel = new Map(),
    families = new Set()
  for (const label of t.names) {
    let key = label.trim().toLowerCase()
    requireThat(key && !families.has(key), 'Use distinct family labels.')
    families.add(key)
  }
  for (let a of t.agents) {
    requireThat(
      Number.isInteger(a.method) &&
        methods[a.method] &&
        Number.isInteger(a.effort) &&
        effortLevels[a.effort] &&
        typeof a.model === 'string' &&
        a.model.trim().length &&
        a.model.length <= 64,
      'Check each model, effort and method.'
    )
    let key = a.model.trim().toLowerCase()
    requireThat(
      !byModel.has(key) || byModel.get(key) === a.g,
      'The same model must stay in one family, even at different effort levels.'
    )
    byModel.set(key, a.g)
  }
}
function sharedWithin(t, b, independent, common, merge) {
  if (!t.methodRisk) return independent(b)
  let result = [1]
  for (let i of new Set(b.map(x => x.method))) {
    let part = b.filter(x => x.method === i)
    result = merge(result, blend(independent(part), common(part), t.methodRisk / 100))
  }
  return result
}
function diagnostics(t, d, gate) {
  const active = new Set(t.agents.map(a => a.g)),
    n = t.agents.length
  let indices = buckets(t, t.agents)
    .map(b => b.length)
    .filter(Boolean)
  const metric = q => {
    let x = exact(q),
      k = q.task,
      A = x.acc,
      valid = A - ((A - x.hist.at(-1)) * q.fp) / 100,
      defective = A + ((1 - A - x.hist[0]) * q.detect) / 100
    let result = path(q, { valid, defective, task: k }, d.role, d.limit, 0).at(-1)
    return { accuracy: A, success: result.good, escape: result.bad }
  }
  let stress = [0, 5, 10, 20, 50, 100].map(rate => {
    let one = structuredClone(t)
    one.groups.fill(rate)
    one.agents.forEach(x => (x.g = 0))
    let mix = structuredClone(t)
    mix.groups.fill(rate)
    return { rate, one: metric(one), mix: metric(mix) }
  })
  let q = exact(t),
    mean = q.hist.reduce((z, p, k) => z + p * k, 0),
    variance = q.hist.reduce((z, p, k) => z + p * (k - mean) ** 2, 0),
    base = prep(t).reduce((z, a) => z + a.actual * (1 - a.actual), 0)
  return {
    families: active.size,
    methods: new Set(t.agents.map(a => a.method)).size,
    models: new Set(t.agents.map(a => a.model.toLowerCase().trim())).size,
    largest: Math.max(...indices),
    equivalent: base > 0 ? (n * base) / variance : null,
    stress
  }
}

function initialize(t, historical = false) {
  for (let a of t.agents) {
    if (historical) a.brief ??= 'No assignment recorded in this legacy review.'
    a.brief ??=
      a.id === 1 && a.role === 0
        ? 'Review C++ performance and resource use. Check complexity, ownership and allocation costs. Ask for benchmarks before recommending optimizations.'
        : a.id === 2 && a.role === 0
          ? 'Implement the assigned component. Preserve public behavior and document assumptions and trade-offs.'
          : a.role === 1
            ? 'Reproduce reported failures, design independent edge cases and report steps, expected results and observed results.'
            : 'Work as ' +
              t.roles[a.role] +
              '. Review the assigned task independently and support each objection with evidence.'
    a.repair ??= t.tasks.map(() => null)
  }
  return t
}
const maxRepairs = 10
function skill(a, k) {
  return a.bad ? 0 : (a.repair?.[k] ?? a.p[k]) / 100
}
function rotation(t, k, role) {
  return t.agents
    .filter(a => a.role === role)
    .sort((a, b) => (b.repair?.[k] ?? b.p[k]) - (a.repair?.[k] ?? a.p[k]) || a.id - b.id)
}
// Probability mass is carried forward only on rejection. The same calculation is
// monotone in true acceptance and antitone in false acceptance for valid delivery.
function path(t, r, role, limit, initial = 0, offset = 0) {
  const team = rotation(t, r.task, role),
    out = []
  let good = 0,
    bad = 0,
    left = 1,
    expected = 0
  for (let i = 0; i <= limit; i++) {
    const owner = i ? team[(offset + i - 1) % team.length] : null
    let p = i ? (owner ? skill(owner, r.task) : null) : initial
    if (p !== null) {
      if (i) expected += left
      const g = left * p * r.valid,
        b = left * (1 - p) * (1 - r.defective)
      good += g
      bad += b
      left = Math.max(0, left - g - b)
    }
    out.push({
      i,
      owner: owner?.id,
      p,
      good,
      bad,
      left,
      expected,
      precision: good + bad > 0 ? good / (good + bad) : null
    })
  }
  return out
}
function fullGate(t, h, base = qualify(t)) {
  let rows = base.rows.map(r => {
    let validStart = path(t, r, h.role, h.limit, 1).at(-1),
      badStart = path(t, r, h.role, h.limit, 0).at(-1)
    return { ...r, review: r.floor, validStart, badStart, floor: Math.min(r.floor, validStart.good, badStart.good) }
  })
  let worst = rows.reduce((a, b) => (a.floor <= b.floor ? a : b))
  return { rows, worst, pass: worst.floor >= minimum }
}
function valid(t) {
  const index = (n, a) => Number.isInteger(n) && n >= 0 && n < a.length,
    prob = n => typeof n === 'number' && n >= 0 && n <= 100
  return (
    t.target === 95 &&
    [0, 1].includes(t.route) &&
    prob(t.detect) &&
    prob(t.fp) &&
    Array.isArray(t.kinds) &&
    t.kinds.length === t.roles.length &&
    t.kinds.every(x => [0, 1].includes(x)) &&
    [t.names, t.tasks, t.roles].every(
      a =>
        Array.isArray(a) &&
        a.length > 0 &&
        a.length <= 101 &&
        a.every(x => typeof x === 'string' && x.length > 0 && x.length <= 40)
    ) &&
    t.colors.length === t.roles.length &&
    t.colors.every(x => typeof x === 'string' && /^#[a-f0-9]{6}$/i.test(x)) &&
    t.groups.length === t.names.length &&
    t.groups.every(prob) &&
    prob(t.global) &&
    prob(t.target) &&
    [0, 1].includes(t.rule) &&
    index(t.task, t.tasks) &&
    Number.isInteger(t.seed) &&
    t.seed >= 0 &&
    t.seed <= 4294967295 &&
    Number.isSafeInteger(t.next) &&
    t.agents.length <= 101 &&
    t.agents.length % 2 === 1 &&
    new Set(t.agents.map(a => a.id)).size === t.agents.length &&
    t.agents.every(
      a =>
        Number.isSafeInteger(a.id) &&
        a.id > 0 &&
        a.id < t.next &&
        index(a.role, t.roles) &&
        index(a.g, t.groups) &&
        typeof a.brief === 'string' &&
        a.brief.length <= 4000 &&
        Array.isArray(a.repair) &&
        a.repair.length === t.tasks.length &&
        a.repair.every(v => v === null || prob(v)) &&
        typeof a.bad === 'boolean' &&
        a.p.length === t.tasks.length &&
        a.p.every(prob)
    )
  )
}
module.exports = {
  roles,
  colors,
  tasks,
  profiles,
  make,
  prep,
  buckets,
  convolve,
  independent,
  together,
  blend,
  exact,
  random,
  sampler,
  batch,
  minimum,
  migrate,
  weightedFloor,
  qualify,
  settle,
  newMesh,
  memberGroup,
  pairHas,
  routeFor,
  trimMesh,
  changeMesh,
  exchange,
  methods,
  effortLevels,
  diversify,
  checkSwarm,
  sharedWithin,
  diagnostics,
  initialize,
  maxRepairs,
  skill,
  rotation,
  path,
  fullGate,
  valid
}
