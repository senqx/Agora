'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  { Worker } = require('node:worker_threads')
const read = n => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8').replace(/^\uFEFF/, '')
const hash = x => crypto.createHash('sha256').update(x).digest('hex')
const label = id => (id ? 'A' + String(id).padStart(2, '0') : 'Orchestrator')
const goal =
  'Build Tideglass, a playable 2048-target game on a 5 by 4 tidal board with two fixed reefs, deterministic undo, keyboard and swipe controls, light and dark modes. Deliver a standalone HTML release after independent checks.'
const checks = [...read('bench-qa.cjs').matchAll(/^ {2}check\('([^']+)'/gm)].map(m => m[1])
if (checks.length !== 18) throw Error('Missing test contracts')
const slots = Array.from({ length: 21 }, (_, i) => {
  const id = i + 1,
    index = id < 4 ? id - 1 : id - 2
  const check =
    id === 1
      ? 'Engine build and scoring repair'
      : id === 4
        ? 'Standalone UI integration'
        : id === 21
          ? 'Headless browser and winning replay'
          : checks[index - 1]
  return {
    id,
    index,
    check,
    brief:
      check +
      '. ' +
      ([1, 4].includes(id)
        ? 'Deliver versioned source to the integration channel.'
        : 'Run the assigned check on the delivered bytes. Return evidence and report failures to the developer.')
  }
})
function channelPool(net, route, report) {
  const nodes = new Map(),
    pending = new Map()
  let seq = 0
  const ask = (id, body) =>
    new Promise((resolve, reject) => {
      const reply = ++seq,
        timer = setTimeout(() => {
          pending.delete(reply)
          reject(Error(label(id) + ' timed out'))
        }, 65000)
      pending.set(reply, {
        id,
        finish: (err, v) => {
          clearTimeout(timer)
          pending.delete(reply)
          if (err) reject(err)
          else resolve(v)
        }
      })
      nodes.get(id).postMessage({ ...body, reply })
    })
  for (const { id } of slots) {
    const worker = new Worker(path.join(__dirname, 'worker.cjs'), { workerData: { id } })
    nodes.set(id, worker)
    worker.on('message', v => pending.get(v.reply)?.finish(v.error ? Error(label(id) + ' · ' + v.error) : null, v))
    worker.on('error', err => {
      for (const p of pending.values()) if (p.id === id) p.finish(err)
    })
    // A worker that stops without an error would otherwise leave its request waiting for the timeout.
    worker.on('exit', () => {
      for (const p of pending.values()) if (p.id === id) p.finish(Error(label(id) + ' stopped before replying'))
    })
  }
  async function send(from, to, kind, data) {
    let payload = { from, kind, data }
    const via = route(net, from, to),
      digest = hash(JSON.stringify(payload))
    for (const lead of via.slice(1, -1))
      if (lead) {
        const v = await ask(lead, { relay: true, payload, hash: digest })
        if (hash(JSON.stringify(v.payload)) !== digest) throw Error('Relay integrity failure')
        payload = v.payload
      }
    const { value } = await ask(to, payload)
    const summary = value.summary || value.reason || value.check || value.received || kind
    report.messages.push({
      time: new Date().toISOString(),
      via,
      kind,
      digest,
      check: value.check,
      yes: value.yes,
      summary: String(summary).slice(0, 300)
    })
    return value
  }
  return { send, close: () => Promise.all([...nodes.values()].map(w => w.terminate())) }
}
module.exports = async function benchmark({ command, route, getEngine, report, update, release, inject, hold }) {
  const stage = async (name, detail, seconds = 10, ids = []) => {
    if (seconds) seconds = Math.min(seconds, inject ? 5.35 : 8)
    report.stage = name
    report.events.push({
      time: new Date().toISOString(),
      name,
      detail,
      seconds,
      ids,
      messages: report.messages.length,
      rounds: report.rounds.length,
      decisions: report.decisions?.length || 0
    })
    update()
    if (seconds) await hold(seconds)
  }
  const setup = (action, extra) => command({ action, id: t.id, version: t.version, ...extra })
  let t = command({ action: 'create', name: 'Tideglass · ' + report.key })
  report.voting = true
  report.team = t.id
  report.goal = goal
  report.slots = slots
  await stage('Team created', t.name, 6)
  const answers = {
    goal,
    first: 'A reproducible production release with a 2048 winning replay',
    focus: 'Accuracy and testing',
    model: 'Local deterministic workers',
    contact: 'In-app chat'
  }
  for (let i = 0; i < 6; i++) {
    const row = t.interview.rows.find(x => !x.value)
    if (!row) break
    t = setup('answer', { key: row.key, value: answers[row.key] })

    report.chat.push({ question: row.question, answer: answers[row.key] })
    if (row.key === 'goal') await stage('Brief received', goal, 12)
  }
  t = setup('suggest', {})
  if (t.members.length !== slots.length) throw Error('Team planner did not select 21 agents')
  await stage('Orchestrator plan', t.interview.why + ' ' + t.members.length + ' agents.')
  for (const slot of slots) {
    const index = slot.id - 1
    t = setup('agent', { index, role: t.members[index].role, brief: slot.brief, effort: 0 })
  }
  const revised = slots[7].brief + ' Compare the result with a separate test oracle.'
  t = setup('agent', { index: 7, role: t.members[7].role, brief: revised, effort: 0 })
  if (!t.members.every(x => x.ready) || t.members[7].brief !== revised) throw Error('Agent initialization failed')
  report.agents = t.members.map((a, i) => ({ id: i + 1, pet: a.pet, brief: a.brief, role: t.roles[a.role].name }))
  await stage('Roster initialized', '21 individual assignments saved. Edited and verified A08.')
  for (const [name, low, high] of [
    ['Build', 1, 6],
    ['Verification', 7, 13],
    ['Review', 14, 19],
    ['Experience', 20, 21]
  ]) {
    setup('channels', {
      op: 'roster',
      group: 0,
      revision: t.version,
      version: t.mesh?.version || 0,
      name,
      ids: slots.filter(x => x.id >= low && x.id <= high).map(x => x.id)
    })
    t = command({ action: 'benchmarkRead', id: t.id })
  }
  for (const [a, b] of [
    [1, 2],
    [1, 3],
    [2, 3]
  ]) {
    setup('channels', { op: 'links', a, b, revision: t.version, version: t.mesh.version, enabled: true })
    t = command({ action: 'benchmarkRead', id: t.id })
  }
  t = setup('launch', {})
  const engine = getEngine(t.id),
    net = engine.channels(),
    people = engine.people()
  report.groups = net.groups
  report.agents = people
  if (new Set(net.groups.flatMap(g => g.members)).size !== 21 || !engine.summary().n)
    throw Error('Team distribution incomplete')

  const chat = text => command({ action: 'contact', id: t.id, text, priority: 1 })
  report.reply = chat(goal).notes.at(-1).text
  await stage('Workspace launched', report.reply + ' Four groups and three lead channels are ready.')
  chat('status')
  let lib = command({
    action: 'library',
    id: t.id,
    revision: 0,
    op: 'propose',
    kind: 'skill',
    name: 'Release-checks.md',
    agent: 8,
    text: '# Release contract\n' + goal + '\nReject a build on any failing check. Verify the complete replay to 2048.'
  })
  const change = (op, extra = {}) =>
    command({ action: 'library', id: t.id, revision: lib.revision, op, name: 'Release-checks.md', ...extra })
  lib = change('approve')
  lib = change('assign', {
    policy: lib.policy,
    meshVersion: lib.meshVersion,
    targets: { groups: net.groups.map(g => g.id), roles: [], agents: [] }
  })
  const skill = lib.docs[0].versions[0].text
  await stage(
    'Skill published',
    'A08 proposed Release-checks.md. The benchmark operator approved it and assigned all four groups.',
    10,
    [8]
  )
  const pool = channelPool(net, route, report),
    send = pool.send
  try {
    const init = await Promise.all(
      slots.map(slot => send(0, slot.id, 'init', { ...slot, person: people.find(p => p.id === slot.id), skill }))
    )
    await stage(
      'Workers online',
      init.filter(x => x.ready).length + ' isolated Node workers loaded their assignment and published skill.'
    )
    const plan = {
      goal: 2048,
      width: 5,
      height: 4,
      reefs: [7, 12],
      owners: [1, 4],
      checks: slots.map(x => x.check),
      maxVersions: 3,
      approval: 'majority+checks'
    }
    await stage(
      'Proposal submitted',
      'Evaluate the board contract, delivery conditions and each worker’s assigned acceptance check.',
      8,
      slots.map(x => x.id)
    )
    report.decisions = []
    const contracts = [
      ['start', 'Starting board'],
      ['reef', 'Reef barriers'],
      ['merge', 'Merge rules'],
      ['score', 'Score calculation'],
      ['spawn', 'Tile spawning'],
      ['undo', 'Undo and replay'],
      ['target', 'Victory condition']
    ]
    report.expectedSteps = (inject ? 25 : 17) + 2 + contracts.length * (inject ? 2 : 1) + (inject ? 1 : 0) + 1
    async function decide(key, title, evidence, expected = null, required = true) {
      const creation = key === 'proposal'
      const ballots = await Promise.all(
        slots.map(({ id }) => send(0, id, creation ? 'proposal' : 'ballot', creation ? evidence : { key, evidence }))
      )
      if (
        ballots.some(
          (b, i) =>
            typeof b.yes !== 'boolean' ||
            (!creation && (b.id !== slots[i].id || b.key !== key || b.hash !== evidence.hash))
        )
      )
        throw Error('Invalid ballot for ' + title)
      const votes = ballots.map(b => b.yes),
        yes = votes.filter(Boolean).length
      const decision = {
        id: report.decisions.length + 1,
        key,
        title,
        version: evidence.version || 0,
        hash: evidence.hash,
        expected,
        evidence,
        votes,
        yes,
        passed: yes > votes.length / 2,
        reasons: ballots.map(b => b.reason)
      }
      report.decisions.push(decision)
      if (creation) {
        report.ballots = votes
        if (decision.passed) engine.measured('start', { goal, votes })
      }
      if (!creation && key !== 'release') engine.measured('decision', { title, votes, passed: decision.passed })
      if (key !== 'release') {
        await stage(
          title,
          yes +
            ' for · ' +
            (votes.length - yes) +
            ' against. ' +
            (decision.passed ? 'Accepted. ' : 'Rejected. ') +
            (ballots.find(b => !b.yes)?.reason || ballots[0].reason),
          5,
          slots.map(x => x.id)
        )
      }
      if (required && !decision.passed) throw Error('Decision declined · ' + title)
      return decision
    }
    report.plan = plan
    await decide('proposal', 'Creation vote', plan)
    await decide('owners', 'Assign build owners', { owners: plan.owners, roles: people.map(x => x.role) })
    await decide('coverage', 'Approve review coverage', { checks: plan.checks, skill: hash(skill) })

    const [build] = await Promise.all([send(0, 1, 'engine', { inject }), send(0, 4, 'interface', {})])
    await stage(
      'Components ready',
      build.summary +
        ' · Engine and interface ready to assemble.' +
        (inject ? ' A controlled score regression is enabled for v1.' : ''),
      10,
      [1, 4]
    )
    let source = build.source
    const peers = slots.filter(x => !plan.owners.includes(x.id))
    for (let version = 1; version <= plan.maxVersions; version++) {
      const artifact = await send(1, 4, 'integrate', { source })
      await stage('Build v' + version, artifact.summary + ' · ' + artifact.hash.slice(0, 12), 8, [1, 4])
      const requests = peers.map(({ id }) => ({ id: 4, to: id, via: route(net, 4, id), bug: false }))
      engine.measured('review', { version, requests })
      await Promise.all(slots.map(({ id }) => send(4, id, 'candidate', { ...artifact, version })))
      const proof = { hash: artifact.hash, version }
      const gates = []
      for (const [key, label] of contracts) {
        const expected = !(inject && version === 1 && key === 'score')
        gates.push((await decide(key, label + ' · v' + version, proof, expected, false)).passed)
      }
      const results = []
      for (let start = 0; start < peers.length; start += 5) {
        const batch = peers.slice(start, start + 5)
        const rows = await Promise.all(batch.map(({ id }) => send(4, id, 'review', { version })))
        results.push(...rows)
        await stage(
          'Checks v' + version + ' · ' + results.length + '/19',
          rows.filter(r => !r.yes).length + ' checks failed in this batch. ' + rows.map(r => r.check).join(' · '),
          8,
          batch.map(b => b.id)
        )
      }
      if (results.some(x => x.hash !== artifact.hash)) throw Error('Artifact hash mismatch')
      const failed = results.filter(x => !x.yes)
      const approval = await decide(
        'release',
        'Release v' + version,
        { ...proof, gates, results: results.map(({ id, yes, hash }) => ({ id, yes, hash })) },
        !(inject && version === 1),
        false
      )
      const { yes, passed: majority } = approval
      const passed = majority && gates.every(Boolean) && !failed.length
      report.rounds.push({
        version,
        hash: artifact.hash,
        yes,
        total: slots.length,
        majority,
        passed,
        results,
        votes: approval.votes
      })
      if (inject && version === 1 && passed) throw Error('Negative control escaped review')
      if (!passed)
        engine.measured('result', { version, results, passed, failed, hash: artifact.hash, votes: approval.votes })
      await stage(
        passed ? 'Review passed' : 'Release blocked',
        yes + ' for · ' + (slots.length - yes) + ' against · ' + failed.length + ' failed checks',
        6,
        slots.map(x => x.id)
      )
      if (passed) {
        await decide('publish', 'Publish verified artifact', {
          ...proof,
          accepted: passed,
          browser: results.some(x => x.id === 21 && x.yes && x.samples?.viewports?.length === 2)
        })
        release(artifact.html)
        engine.measured('result', { version, results, passed, failed, hash: artifact.hash, votes: approval.votes })
        report.hash = artifact.hash
        report.win = JSON.parse(read('win.json'))
        delete report.win.seq
        chat('status')
        await stage('Delivered', 'Winning replay verified in Chrome. SHA-256 ' + artifact.hash, 0)
        return
      }
      if (version >= plan.maxVersions) throw Error('Release budget exhausted')
      await Promise.all(failed.map(f => send(f.id, 1, 'feedback', f)))
      await stage(
        'Defects delivered',
        failed.length + ' reports reached A01 through the actual group routes.',
        12,
        failed.map(x => x.id).concat(1)
      )
      await decide('repair', 'Authorize scoring repair', {
        ...proof,
        owner: 1,
        limit: plan.maxVersions,
        failures: failed.map(({ id, check }) => ({ id, check }))
      })
      const patch = await send(0, 1, 'revise', {})
      source = patch.source
      await stage('Repair', patch.summary, 12, [1])
    }
  } catch (e) {
    engine.measured('failed', { error: e.message })
    throw e
  } finally {
    await pool.close()
  }
}
