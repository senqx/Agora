'use strict'
const fs = require('fs'),
  path = require('path')
const { root } = require('../../src/paths.cjs')
const develop = require('../../src/workflow/develop.cjs'),
  plan = require('../../src/workflow/plan.cjs'),
  checks = require('../../src/browser/checks.cjs'),
  changes = require('../../src/workflow/changes.cjs')
const { edges, cases } = require('./verify.cjs')
const id = Number(process.argv[2]),
  tag = Number(process.argv[3])
const mode = process.argv[4]
if (
  !Number.isSafeInteger(id) ||
  id < 1 ||
  !Number.isSafeInteger(tag) ||
  tag < 1 ||
  !['--verify', '--repair'].includes(mode)
)
  throw Error('Usage: node benchmarks/orbit/inspect.cjs PROJECT INSPECTION --verify|--repair')
const results = path.join(root, 'Orbit-benchmark-results'),
  base = path.join(results, 'Alpha-' + id + '-backup')
const dir = fs.existsSync(base) ? base : path.join(root, 'data', 'projects', String(id))
const read = f => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''))
const original = read(path.join(dir, 'journal.json')),
  approved = original.events.findLast(e => e.type === 'Approved')
if (original.running || !approved) throw Error('No finished release')
const src = path.join(dir, 'artifacts', String(approved.session)),
  html = fs.readFileSync(path.join(src, 'v' + approved.version + '.html'), 'utf8')
if (checks.hash(html) !== approved.digest) throw Error('Stale build')
const { actors } = original,
  prev = original.sessions.find(s => s.id === approved.session)
if (actors.length !== 15 || !prev?.interfaces || !prev.implementation)
  throw Error('Expected a completed Orbit interface run with 15 voters.')
const session = {
  ...prev,
  id: prev.id + 1,
  start: new Date().toISOString(),
  inference: [],
  votingProtocol: require('../../src/voting/voting.cjs').protocol
}
const r = { events: [], sessions: [session], tickets: [] },
  emit = (type, text, data) => {
    const entry = { id: r.events.length + 1, session: session.id, type, text, time: new Date().toISOString(), ...data }
    r.events.push(entry)
    fs.appendFileSync(path.join(output, 'events.jsonl'), JSON.stringify(entry) + '\n')
    if (!['Ballot', 'Considering', 'Generating', 'Queued'].includes(type)) console.log(type, text.slice(0, 165))
    return entry
  }
const output = path.join(results, 'Inspection-' + id + '-' + tag)
if (mode === '--repair') {
  for (const a of [...session.assignments, session.implementation]) {
    if (!/^http:\/\/127\.0\.0\.1:\d+\/v1$/.test(a.endpoint)) throw Error('Only local benchmark servers are supported.')
  }
  fs.mkdirSync(results, { recursive: true })
  fs.mkdirSync(output)
}
const team = read(path.join(__dirname, 'team.json'))
const mod = original.tickets.find(x => x.session === approved.session && x.contract?.fn === 'outcome')
if (!mod?.output) throw Error('No approved outcome module in the release.')
const file = mod.contract.file,
  owner = actors.find(a => a.id === mod.owner),
  source = mod.output
if (!html.includes(changes.block({ ...mod.contract, source }))) throw Error('Not the approved owner revision')
const grant = changes.reserve(file, source, [{ owner: owner.id }])[0],
  suiteEvent = original.events.findLast(e => e.type === 'Tests approved' && e.session === approved.session),
  suitePath = path.join(
    src,
    suiteEvent?.challenge ? 'regression-' + Number(suiteEvent.challenge) + '.json' : 'acceptance.json'
  ),
  suite = read(suitePath)
if (suiteEvent && checks.hash(fs.readFileSync(suitePath, 'utf8')) !== suiteEvent.suiteHash)
  throw Error('Stale regression suite')
const tests = [...cases(), ...edges(), ...suite, ...checks.publicCases(session.interfaces.gates, 2)]
const controller = new AbortController()
const stop = setTimeout(() => controller.abort(), 1200000)
async function inspectRelease({ ask, vote, event, verifyBuild }) {
  const run = async (set, page) => {
    const rows = []
    for (let i = 0; i < set.length; i += 8)
      rows.push(...(await verifyBuild(JSON.stringify(set.slice(i, i + 8)), page, controller.signal)))
    if (rows.length !== set.length) throw Error('Incomplete test run')
    return rows
  }
  const edge = edges(),
    initial = await run(edge, html),
    failures = edge.filter((c, i) => !initial[i].passed)
  if (!failures.length) throw Error('Defect not reproduced')
  event('Inspection', failures.map(x => x.name).join(', ') + ' ended a playable game.', {
    digest: approved.digest,
    initial
  })
  const evidence =
    'Full boards with exactly one legal adjacent pair incorrectly say Game over. Failed cases: ' +
    failures.map(x => x.name).join(', ') +
    '. All other neighbor pairs passed. Each index is zero-based. The board is a flat array of 16 numbers, four rows and four columns.'
  event('Assigned', 'Investigate failed terminal-state checks in ' + file, { actor: 0, to: owner.id, base: grant.base })
  let feedback = ''
  for (let attempt = 1; attempt <= 4; attempt++) {
    const prompt =
      'Correct the terminal-state error in your approved file with the smallest possible exact edit. Check boundary conditions on each axis independently. Keep all existing successes. No edits outside this function.\nEvidence: ' +
      evidence +
      '\nOriginal file:\n' +
      source +
      '\nReturn only JSON {"edits":[{"before":"short exact source snippet","after":"corrected snippet"}]}. Never replace the whole function. ' +
      feedback
    const answer = await ask(owner, prompt, 900, false, undefined, false, 0, {
      type: 'Patch',
      independentTest: true,
      change: true,
      item: { grant },
      format: changes.editFormat
    })
    let edited, page
    try {
      edited = changes.apply(source, grant, owner.id, answer, file)
      const header = 'function ' + mod.contract.signature + ' {\n'
      if (!edited.html.startsWith(header) || !edited.html.endsWith('\n}')) throw Error('Signature changed')
      const body = edited.html.slice(header.length, -2)
      const checked = plan.componentSource(mod.contract, JSON.stringify({ body }))
      if (checked !== edited.html) throw Error('Preserve indentation and signature')
      page = html.replace(changes.block({ ...mod.contract, source }), () =>
        changes.block({ ...mod.contract, source: checked })
      )
    } catch (err) {
      feedback = err.message
      event('Invalid patch', feedback, { attempt, actor: owner.id })
      continue
    }
    event('Proposed repair', file + ' by A' + owner.id, {
      actor: owner.id,
      edits: edited.edits,
      attempt,
      base: grant.base
    })
    const now = await run(edge, page)
    if (now.some(x => !x.passed)) {
      feedback =
        'Previous draft still failed ' +
        now
          .filter(x => !x.passed)
          .map(x => x.name)
          .join(', ') +
        '. Reconsider your edit on the original source.'
      event('Draft retry', feedback, { attempt })
      continue
    }
    const all = await run(tests, page)
    const failed = all.filter(x => !x.passed)
    event('Test results', all.length - failed.length + '/' + all.length + ' passed', {
      digest: checks.hash(page),
      results: all
    })
    if (failed.length) {
      feedback = 'Regression: ' + failed.map(x => x.name).join(', ')
      continue
    }
    const context =
      evidence +
      '\nFile: ' +
      file +
      '\nOriginal:\n' +
      source +
      '\nOwner patch:\n' +
      JSON.stringify(edited.edits) +
      '\nAfter:\n' +
      edited.html +
      '\nThe updated build passed all ' +
      all.length +
      ' browser checks including the 24 single-pair boards and the full original test suite.'
    const v = await vote(
      'Approve the owner correction for the terminal-state defect and release the verified revision?',
      context,
      owner,
      false,
      null,
      null,
      {
        kind: 'browser',
        passed: true,
        text: all.length + ' browser checks passed including all 24 single-pair boards.',
        digest: checks.hash(page)
      }
    )
    if (!v.accepted) {
      feedback = v.notes
      continue
    }
    const digest = checks.hash(page)
    fs.writeFileSync(path.join(output, 'index.html'), page)
    fs.copyFileSync(suitePath, path.join(output, 'acceptance.json'))
    fs.writeFileSync(
      path.join(output, 'verification.json'),
      JSON.stringify(
        {
          original: approved.digest,
          base: grant.base,
          sha256: digest,
          owner: owner.id,
          file,
          edits: edited.edits,
          results: all
        },
        null,
        2
      )
    )
    fs.writeFileSync(
      path.join(output, 'README.md'),
      [
        '# Orbit Merge',
        'Open index.html in a modern browser. No installation, server or network is needed.',
        'Use arrow keys or swipe the board. Equal moons merge once per move. Reach 2048 to win. Restart resets the board. The theme button switches light and dark mode.',
        '## Release',
        'Follow-up to the original Orbit Lab project ' +
          id +
          ' version ' +
          approved.version +
          '. The original module owner submitted a targeted correction after independent inspection. The team approved the revision after all ' +
          all.length +
          ' browser checks passed.',
        'The acceptance.json file contains the original agent tests. See verification.json for the additional checks and exact patch.',
        'SHA-256 ' + digest
      ].join('\n\n') + '\n'
    )
    event('Ready for inspection', 'Open index.html in the release folder. See README.md.', { actor: 0, digest })
    return
  }
  throw Error('No approved repair within budget')
}
async function verifyRelease() {
  const page = fs.readFileSync(path.join(output, 'index.html'), 'utf8')
  const report = read(path.join(output, 'verification.json'))
  const events = fs.readFileSync(path.join(output, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  if (JSON.stringify(read(path.join(output, 'acceptance.json'))) !== JSON.stringify(suite))
    throw Error('Frozen tests changed')
  const vote = events.findLast(x => x.type === 'Decision')
  const proposal = events.findLast(x => x.type === 'Proposed repair')
  if (
    proposal?.actor !== owner.id ||
    proposal.base !== grant.base ||
    JSON.stringify(proposal.edits) !== JSON.stringify(report.edits)
  )
    throw Error('Owner patch mismatch')
  if (
    !vote?.yes ||
    vote.ballots.length !== actors.length ||
    new Set(vote.ballots.map(b => b.actor)).size !== actors.length ||
    !actors.every(a => vote.ballots.some(b => b.actor === a.id)) ||
    vote.ballots.filter(b => b.yes).length <= actors.length / 2
  )
    throw Error('Incomplete approval')
  const digest = checks.hash(page)
  const result = events.findLast(x => x.type === 'Test results')
  if (
    result?.digest !== digest ||
    result.results.length !== tests.length ||
    result.results.some(x => x.passed !== true) ||
    result.id <= proposal.id ||
    vote.decision <= result.id
  )
    throw Error('Invalid pre-vote report')
  if (
    digest !== report.sha256 ||
    report.original !== approved.digest ||
    report.base !== grant.base ||
    report.owner !== owner.id ||
    report.file !== file ||
    events.at(-1)?.digest !== digest
  )
    throw Error('Revision mismatch')
  const patch = changes.apply(source, grant, owner.id, JSON.stringify({ edits: report.edits }), file)
  const replay = html.replace(changes.block({ ...mod.contract, source }), () =>
    changes.block({ ...mod.contract, source: patch.html })
  )
  if (replay !== page) throw Error('Unrecorded changes')
  // A single vacancy anywhere on an otherwise stuck board keeps it playable.
  for (let i = 0; i < 16; i++) {
    const cells = Array.from({ length: 16 }, (_, j) => (i === j ? 0 : (Math.floor(j / 4) + j) % 2 ? 4 : 2))
    tests.push({
      name: 'Only vacancy at ' + i,
      steps: [
        ['fixture', 'body', JSON.stringify({ cells, score: 0 })],
        ['text', '#notice', '']
      ]
    })
  }
  const rows = []
  for (let i = 0; i < tests.length; i += 8)
    rows.push(...(await checks.run(JSON.stringify(tests.slice(i, i + 8)), page, controller.signal)))
  if (rows.length !== tests.length || rows.some(c => !c.passed))
    throw Error(
      'Regression: ' +
        rows
          .filter(c => !c.passed)
          .map(c => c.name)
          .join(', ')
    )
  const summary = { sha256: digest, passed: rows.length, total: tests.length, results: rows }
  fs.writeFileSync(path.join(output, 'rerun.json'), JSON.stringify(summary, null, 2))
  console.log(rows.length + '/' + tests.length + ' checks passed on the approved owner patch, SHA-256 ' + digest)
}
const run =
  mode === '--verify'
    ? verifyRelease()
    : develop({
        r,
        p: {
          brief: team.purpose,
          criteria:
            'Preserve all original behavior. A full board may end only if no horizontal or vertical merge is possible.'
        },
        actors,
        session,
        emit,
        signal: controller.signal,
        auth: () => null,
        inspectRelease
      })
run
  .catch(e => {
    console.error(e.message)
    process.exitCode = 1
  })
  .finally(() => {
    clearTimeout(stop)
    if (mode !== '--repair') return
    try {
      fs.writeFileSync(path.join(output, 'calls.json'), JSON.stringify(session.inference, null, 2))
    } catch (e) {
      console.error('Could not save calls.json:', e.message)
      process.exitCode = 1
    }
  })
