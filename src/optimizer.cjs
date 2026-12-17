'use strict'
// Minimum-cost team search for the policy page.
const { isMainThread, parentPort, workerData } = require('node:worker_threads')
const { requireThat } = require('./web.cjs')
const { qualify, methods } = require('./simulator.cjs')
function validatePlan(c) {
  const number = (x, l, h) => Number.isFinite(x) && x >= l && x <= h,
    integer = (x, l, h) => number(x, l, h) && Number.isInteger(x)
  requireThat(
    integer(c.min, 1, 101) && integer(c.max, c.min, 101) && c.min % 2 && c.max % 2,
    'Use odd sizes from 1 to 101, minimum first.'
  )
  requireThat(
    integer(c.rounds, 1, 10) && number(c.goal, 95, 100) && number(c.defects, 0, 100),
    'Check target, defect rate and repair budget.'
  )
  requireThat(
    Array.isArray(c.options) && c.options.length > 0 && c.options.length <= 101,
    'Enter 1–101 model and effort options.'
  )
  let labels = new Map(),
    pairs = new Set(),
    groups = new Map()
  for (let x of c.options) {
    requireThat(
      typeof x.model === 'string' &&
        x.model.trim() &&
        x.model.length <= 64 &&
        typeof x.family === 'string' &&
        x.family.trim() &&
        x.family.length <= 40,
      'Each option needs a model and family.'
    )
    requireThat(
      integer(x.effort, 0, 3) &&
        integer(x.cap, 1, 101) &&
        [x.price, x.fix].every(v => number(v, 0, 1e9)) &&
        [x.accuracy, x.repair, x.share].every(v => number(v, 0, 100)),
      'Check availability, rates and costs.'
    )
    let k = x.model.trim().toLowerCase(),
      f = x.family.trim().toLowerCase(),
      id = k + '|' + x.effort
    requireThat(!pairs.has(id), 'Duplicate model and effort option.')
    requireThat(!labels.has(k) || labels.get(k) === f, 'Keep all efforts of one model in one family.')
    requireThat(!groups.has(f) || groups.get(f) === x.share, 'Use one shared-draw rate per family.')
    labels.set(k, f)
    pairs.add(id)
    groups.set(f, x.share)
  }
}
function buildTeam(base, c, counts, lead) {
  const t = {
    ...base,
    agents: [],
    roles: ['Repair lead', 'Reviewer', 'Tester'],
    colors: ['#428cf5', '#16b49a', '#a478ff'],
    kinds: [1, 1, 0],
    groups: [],
    names: [],
    rule: 0
  }
  let families = new Map(),
    leadId,
    idx = 0
  counts.forEach((count, i) => {
    if (!count) return
    let o = c.options[i],
      key = o.family.trim().toLowerCase()
    if (!families.has(key)) {
      families.set(key, t.names.length)
      t.names.push(o.family.trim())
      t.groups.push(o.share)
    }
    let g = families.get(key)
    for (let j = 0; j < count; j++) {
      let owner = lead === i && !j
      if (owner) leadId = idx + 1
      t.agents.push({
        id: idx + 1,
        g,
        role: owner ? 0 : 1 + (idx % 2),
        model: o.model.trim(),
        effort: o.effort,
        method: idx % methods.length,
        bad: false,
        p: t.tasks.map(() => o.accuracy),
        repair: t.tasks.map(() => o.repair),
        brief: owner
          ? 'Review independently. If rejected, address the findings and resubmit a corrected proposal.'
          : 'Review independently and provide reproducible evidence for each objection.'
      })
      idx++
    }
  })
  t.next = idx + 1
  return t
}
function search(base, c, notify = () => {}) {
  validatePlan(c)
  let options = c.options,
    counts = options.map(() => 0),
    best = null,
    closest = null,
    examined = 0,
    discarded = 0,
    n = 0,
    last = 0,
    goal = c.goal / 100
  const order = counts.map((_, i) => i).sort((i, j) => options[i].price - options[j].price || i - j)
  const totalCap = options.reduce((s, x) => s + x.cap, 0)
  function status() {
    return { best, closest, examined, discarded, n: Math.min(n, c.max) }
  }
  function visit() {
    examined++
    if (examined % 100 === 0 && Date.now() - last > 400) {
      notify(status())
      last = Date.now()
    }
    let price = counts.reduce((sum, v, i) => sum + v * options[i].price, 0)
    // Every task type uses the same input rates. One calculation represents them all.
    let t = buildTeam({ ...base, tasks: ['All'], task: 0 }, c, counts, -1)
    let r = qualify(t).rows[0]
    if (r.floor < goal && (best || (closest && closest.floor >= r.floor))) return
    for (let i = 0; i < counts.length; i++) {
      if (!counts[i]) continue
      let option = options[i],
        g = 0,
        b = 0,
        remaining = 1,
        effort = 0
      const d = c.defects / 100,
        first = d * r.defective + (1 - d) * (1 - r.valid)
      for (let k = 1; k <= c.rounds; k++) {
        let p = option.repair / 100
        effort += remaining
        let ok = remaining * p * r.valid,
          err = remaining * (1 - p) * (1 - r.defective)
        g += ok
        b += err
        remaining = Math.max(0, remaining - ok - err)
        const fromDefect = r.defective * g,
          fromValid = r.valid + (1 - r.valid) * g
        let floor = Math.min(r.floor, fromDefect, fromValid)
        let expected = effort * first,
          cost = price + expected * (price + option.fix)
        let better =
          !best || cost < best.cost || (cost === best.cost && (n < best.n || (n === best.n && floor > best.floor)))
        if ((!best && (!closest || floor > closest.floor)) || (floor >= goal && better)) {
          let result = {
            counts: counts.slice(),
            lead: i,
            n,
            k,
            cost,
            price,
            expected,
            worstCost: price + k * (price + option.fix),
            floor,
            fromDefect,
            fromValid,
            valid: r.valid,
            defective: r.defective,
            escape: d * (1 - r.defective) + first * b,
            unresolved: first * remaining
          }
          if (floor >= goal) {
            best = result
            closest = null
          } else closest = result
        }
        // Further retries cannot decrease expected cost. Prefer the first feasible cap.
        if (floor >= goal) break
      }
    }
  }
  function walk(level, left, spent) {
    let i = order[level],
      x = options[i],
      lower = spent + left * x.price
    if (best && lower > best.cost + Number.EPSILON * 256 * Math.max(lower, 1)) {
      discarded++
      return
    }
    if (level === order.length - 1) {
      if (left <= x.cap) {
        counts[i] = left
        visit()
        counts[i] = 0
      }
      return
    }
    for (let use = Math.min(left, x.cap); use >= 0; use--) {
      counts[i] = use
      if (use === left) visit()
      else walk(level + 1, left - use, spent + use * x.price)
      counts[i] = 0
    }
  }
  for (n = c.min; n <= Math.min(c.max, totalCap); n += 2) {
    walk(0, n, 0)
    if (best && best.cost === 0) break
  }
  return status()
}
// Team engines run the search in a worker thread so the dashboard stays responsive.
if (!isMainThread && workerData?.agoraSearch === true) {
  try {
    let result = search(workerData.base, workerData.config, r => parentPort.postMessage({ ...r, status: 'running' }))
    parentPort.postMessage({ ...result, status: 'done' })
  } catch (e) {
    parentPort.postMessage({ status: 'error', error: e.message })
  }
}
module.exports = { validatePlan, buildTeam, search, workerFile: __filename }
