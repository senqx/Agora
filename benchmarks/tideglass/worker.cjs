'use strict'
const { parentPort, workerData } = require('node:worker_threads')
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict')
const id = workerData.id
// Fixture inputs and the original authors' handoff notes live in fixtures/.
const read = name => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8')
const digest = s => crypto.createHash('sha256').update(s).digest('hex')
const script = '<script src="bench-engine.js"></script>'
let assigned,
  source,
  ui,
  acceptedPlan,
  failures = [],
  candidate,
  version
function testEngine(code, index) {
  // Both sources are fixed local benchmark fixtures. No network or user input is evaluated.
  const cases = read('bench-qa.cjs')
    .replace('  try { fn();', '  if(name!=="Engine loads"&&++caseIndex!==index)return; try { fn();')
    .replace('require(modulePath);', '')
    .replace('  console.log(JSON.stringify(report));', '')
    .replace('  process.exitCode = report.failed ? 1 : 0;', '')
  new Function(code)()
  const result = new Function('require', '__dirname', 'index', 'let caseIndex=0;\n' + cases + '\nreturn report')(
    require,
    __dirname,
    index
  )
  if (result.checks.length !== 2) throw Error('Missing independent check ' + index)
  return result
}
function browser(html) {
  const { execFileSync } = require('node:child_process')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'agora-tide-'))
  try {
    // Use the same detection as the rest of Agora. AGORA_CHROME is the older name for AGORA_BROWSER.
    const legacy = process.env.AGORA_CHROME
    const exe =
      require('../../src/browser/checks.cjs').browser() ||
      (legacy && path.isAbsolute(legacy) && fs.existsSync(legacy) ? legacy : null)
    if (!exe) throw Error('Set AGORA_BROWSER to the absolute path of Chrome, Chromium or Edge.')
    const file = path.join(dir, 'trial.html')
    fs.writeFileSync(
      file,
      html.replace(
        '</body>',
        () =>
          '<script>' +
          read('browser-check.js').replace('__WIN__', read('win.json').replace(/^\uFEFF/, '')) +
          '</script></body>'
      )
    )
    const views = []
    for (const size of ['1280,850', '390,844']) {
      const out = execFileSync(
        exe,
        [
          '--headless=new',
          '--disable-gpu',
          '--no-first-run',
          '--disable-background-networking',
          '--user-data-dir=' + path.join(dir, 'profile'),
          '--window-size=' + size,
          '--virtual-time-budget=4300',
          '--dump-dom',
          require('node:url').pathToFileURL(file).href + '?seed=123'
        ],
        { encoding: 'utf8', windowsHide: true, timeout: 26000, maxBuffer: 4e6, stdio: ['ignore', 'pipe', 'pipe'] }
      )
      const result = out.match(/data-check="([^"]+)"/)?.[1]
      assert.equal(result, 'pass', size + ' browser test ' + result)
      views.push(size)
    }
    return views
  } finally {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
    } catch {}
  }
}
function handle(msg) {
  const { kind, data, from } = msg
  if (kind === 'init') {
    assert.equal(data.person.id, id)
    assigned = data
    assert(assigned.person.brief.includes(assigned.check))
    assert(assigned.skill.includes('2048'))
    return { ready: true, check: assigned.check }
  }
  assert(assigned)
  if (kind === 'proposal') {
    const plan = data
    const ok =
      plan.goal === 2048 &&
      plan.width * plan.height === 20 &&
      plan.reefs.length === 2 &&
      plan.owners.includes(1) &&
      plan.owners.includes(4) &&
      plan.checks[id - 1] === assigned.check &&
      plan.maxVersions === 3 &&
      plan.approval === 'majority+checks'
    acceptedPlan = ok ? digest(JSON.stringify(plan)) : null
    return {
      yes: ok,
      reason: ok ? 'Requirements include ' + assigned.check : 'Missing requirement or invalid board contract'
    }
  }
  assert(acceptedPlan)
  if (kind === 'ballot') {
    const { key, evidence: x } = data
    const vote = (yes, reason) => ({ id, yes: !!yes, reason, key, hash: x.hash })
    if (key === 'owners')
      return vote(
        x.owners.length === 2 &&
          new Set(x.owners).size === 2 &&
          x.owners.includes(1) &&
          x.owners.includes(4) &&
          x.owners.every(n => x.roles[n - 1] === 'Engineer'),
        'Separate engine and interface owners with engineering roles'
      )
    if (key === 'coverage')
      return vote(
        x.checks[id - 1] === assigned.check &&
          new Set(x.checks).size === 21 &&
          x.checks.some(c => c.includes('winning replay')) &&
          x.skill === digest(assigned.skill),
        'Distinct assignments, shared release contract and browser coverage'
      )
    assert(candidate && x.hash === candidate.hash && x.version === version)
    if (key === 'release')
      return vote(
        x.results.length === 19 &&
          new Set(x.results.map(y => y.id)).size === 19 &&
          x.results.every(y => y.hash === candidate.hash && y.yes) &&
          x.gates.every(Boolean),
        'Require all component decisions and all 19 specialist checks'
      )
    if (key === 'repair')
      return vote(
        x.owner === 1 &&
          x.version < x.limit &&
          x.failures.some(m => /score|scoring|oracle/i.test(m.check)) &&
          candidate.code.includes('gain = value;'),
        'Scoring evidence supports a bounded repair by the engine owner'
      )
    if (key === 'publish')
      return vote(
        x.accepted &&
          x.browser &&
          digest(candidate.html) === x.hash &&
          !candidate.html.includes('src="bench-engine.js"'),
        'Verified browser evidence and self-contained release match the approved digest'
      )
    new Function(candidate.code)()
    const engine = globalThis.Tide,
      seed = id * 73,
      initial = engine.create(seed)
    const board = Array.from({ length: 20 }, (_, i) => ([7, 12].includes(i) ? -1 : 0))
    const value = 2 ** (1 + (id % 7))
    if (key === 'start')
      return vote(
        initial.board.length === 20 &&
          initial.board.filter(n => n > 0).length === 2 &&
          initial.score === 0 &&
          initial.turns === 0,
        'Initial board seed ' + seed
      )
    if (key === 'reef') {
      board[8] = value
      const b = engine.slide(board, 'left').board
      return vote(b[8] === value && b[7] === -1 && b[12] === -1 && b[5] === 0, 'Barrier with tile ' + value)
    }
    if (key === 'merge') {
      board.splice(0, 3, value, value, value * 2)
      const b = engine.slide(board, 'left').board
      return vote(b[0] === value * 2 && b[1] === value * 2, 'A merged tile cannot merge twice in one move')
    }
    if (key === 'score') {
      board[0] = board[1] = value
      const pairs = 1 + (seed % 3 !== 0 ? 1 : 0)
      if (pairs === 2) board[5] = board[6] = value
      const expected = 2 * value * pairs,
        actual = engine.slide(board, 'left').gain
      return vote(actual === expected, pairs + ' merge(s), expected ' + expected + ', observed ' + actual)
    }
    if (key === 'spawn' || key === 'undo') {
      const dir = ['left', 'right', 'up', 'down'].find(d => engine.slide(initial.board, d).changed)
      const step = engine.move(initial, dir),
        back = engine.undo(step)
      if (key === 'undo')
        return vote(
          JSON.stringify(back) === JSON.stringify(initial) &&
            JSON.stringify(engine.move(back, dir)) === JSON.stringify(step),
          'Restore board, score and generator for seed ' + seed
        )
      const base = engine.slide(initial.board, dir).board
      return vote(
        step.turns === 1 &&
          step.board.filter((n, i) => n !== base[i] && base[i] === 0 && [2, 4].includes(n)).length === 1,
        'Single spawn after ' + dir + ' for seed ' + seed
      )
    }
    if (key === 'target') {
      board[0] = board[1] = 1024
      const win = engine.slide(board, id % 2 ? 'left' : 'right').board
      return vote(
        engine.status(win) === 'won' && engine.status(board) === 'playing',
        'Only the target merge should trigger victory'
      )
    }
    throw Error('Unknown decision ' + key)
  }

  if (kind === 'engine') {
    assert.equal(id, 1)
    source = read('bench-engine.js')
    // Mutation testing: introduce a known scoring error in the first build only.
    if (data.inject) {
      assert(source.includes('gain += value;'))
      source = source.replace('gain += value;', 'gain = value;')
    }
    return { source, summary: 'Prepared engine ' + digest(source).slice(0, 12) }
  }
  if (kind === 'interface') {
    assert.equal(id, 4)
    ui = read('bench-game.html')
    assert(ui.includes(script) && ui.includes('2048'))
    return { summary: 'Validated UI template and engine import' }
  }
  if (kind === 'integrate') {
    assert.equal(id, 4)
    assert.equal(from, 1)
    const html = ui.replace(script, () => '<script>' + data.source + '</script>')
    assert(!html.includes(script))
    return { html, hash: digest(html), summary: 'Assembled standalone HTML · ' + Buffer.byteLength(html) + ' bytes' }
  }
  if (kind === 'candidate') {
    assert.equal(from, 4)
    assert.equal(digest(data.html), data.hash)
    const code = data.html.match(/<script>(\/\/ Tideglass:[\s\S]*?)<\/script>/)?.[1]
    assert(code, 'Engine missing from build')
    candidate = { code, html: data.html, hash: data.hash }
    version = data.version
    return { received: data.hash }
  }
  if (kind === 'review') {
    assert(candidate && version === data.version)
    let result
    if (id === 21) {
      let views
      try {
        views = browser(candidate.html)
      } catch (e) {
        return { id, yes: false, check: 'Browser acceptance', hash: candidate.hash, reason: e.message.slice(0, 300) }
      }
      result = {
        passed: 2,
        failed: 0,
        samples: { viewports: views },
        checks: views.map(name => ({ name, passed: true }))
      }
    } else result = testEngine(candidate.code, assigned.index)
    const check = result.checks.at(-1)
    return {
      id,
      yes: !result.failed,
      check: check.name,
      hash: candidate.hash,
      samples: result.samples,
      reason: result.failures?.[0]?.message?.slice(0, 260) || 'Passed ' + assigned.check
    }
  }
  if (kind === 'feedback') {
    assert.equal(id, 1)
    assert.equal(data.id, from)
    assert(!data.yes)
    failures.push(data)
    return { received: from }
  }
  if (kind === 'revise') {
    assert.equal(id, 1)
    if (!failures.some(x => /score|scoring|oracle/i.test(x.check)))
      throw Error('No matching repair rule for the observed failures')
    assert(source.includes('gain = value;'), 'Unknown regression. Escalate for manual review.')
    source = source.replace('gain = value;', 'gain += value;')
    const count = failures.length
    failures = []
    const proof = testEngine(source, 7)
    assert(!proof.failed)
    return {
      source,
      summary:
        'Changed gain = value to gain += value after ' + count + ' defect reports. Combined-score regression passed.'
    }
  }
  throw Error('Unknown worker instruction')
}
parentPort.on('message', msg => {
  try {
    if (msg.relay) {
      const { payload, hash } = msg
      assert.equal(digest(JSON.stringify(payload)), hash)
      return parentPort.postMessage({ reply: msg.reply, payload, hash })
    }
    parentPort.postMessage({ reply: msg.reply, value: handle(msg) })
  } catch (e) {
    parentPort.postMessage({ reply: msg.reply, error: e.message.slice(0, 700) })
  }
})
