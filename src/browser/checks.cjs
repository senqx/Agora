'use strict'
// Browser test suites: validation, consistency and the isolated headless runner.
// A suite is a list of {name, steps}. docs/formats.md#browser-steps lists the steps.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')
const { randomUUID, createHash } = require('node:crypto')
const { execFile } = require('node:child_process')
const execute = require('node:util').promisify(execFile)
const hash = s => createHash('sha256').update(s).digest('hex')
// Injected into each test frame as source text. See src/browser/injected/harness.cjs.
const harness = require('./injected/harness.cjs')
// Each scenario starts from a fresh load. For the same action sequence and
// observable, deterministic expectations cannot disagree across cases.
// load is an action. state, near and schema read window.agora (see src/workflow/scenarios.cjs).
function consistent(suite) {
  const expected = new Map(),
    states = new Map()
  const conflict = (first, second, subject) =>
    Error('Conflicting expectations in ' + first + ' and ' + second + ' after the same actions. Check ' + subject + '.')
  for (const { name, steps } of suite) {
    const actions = []
    for (const step of steps) {
      const [op, target] = step
      if (['click', 'input', 'key', 'swipe', 'fixture', 'load'].includes(op)) {
        if (op === 'input' && ['body', 'html', 'document', 'window'].includes(target.trim().toLowerCase()))
          throw Error('Input needs an editable control. Use key to send keyboard events to the page.')
        actions.push(step)
      } else if (['count', 'text', 'attr', 'visible', 'state', 'near', 'schema'].includes(op)) {
        const key = JSON.stringify([actions, step.slice(0, -1)])
        const prior = expected.get(key)
        const value = JSON.stringify(step.at(-1))
        if (prior && prior.value !== value) throw conflict(prior.name, name, target)
        expected.set(key, { name, value })
        // A state value also fixes every path inside it, such as board.0.2 inside board.0.
        if (op === 'state') {
          const sequence = JSON.stringify(actions)
          const seen = states.get(sequence) || []
          const current = { name, path: target, value: step[2] }
          for (const other of seen) {
            const [outer, inner] = other.path.length < target.length ? [other, current] : [current, other]
            if (!inner.path.startsWith(outer.path + '.')) continue
            let derived = outer.value
            for (const part of inner.path.slice(outer.path.length + 1).split('.')) derived = derived?.[part]
            if (JSON.stringify(derived) !== JSON.stringify(inner.value)) throw conflict(other.name, name, inner.path)
          }
          states.set(sequence, [...seen, current])
        }
      }
    }
  }
  return suite
}
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
function parse(source) {
  const suite = JSON.parse(
    source
      .trim()
      .replace(/^`{3}(?:json)?\s*/i, '')
      .replace(/\s*`{3}$/, '')
  )
  const check = (ok, msg) => {
    if (!ok) throw Error(msg)
  }
  check(Array.isArray(suite) && suite.length && suite.length <= 64, 'Expected 1 to 64 test cases.')
  const str = x => typeof x === 'string' && x.length <= 180
  const json = (text, size) => {
    if (typeof text !== 'string' || text.length > size) return null
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  for (const c of suite) {
    check(
      c && str(c.name) && c.name.trim() && Array.isArray(c.steps) && c.steps.length && c.steps.length <= 40,
      'Each case needs a name and 1 to 40 steps.'
    )
    let pending = true,
      remembered
    for (const row of c.steps) {
      check(Array.isArray(row), 'Use arrays for test steps.')
      const [op, sel, v, w] = row
      check(str(sel) && sel.trim() && !/[{}]/.test(sel), 'Supply a CSS selector.')
      if (op === 'remember') remembered = JSON.stringify([sel, v])
      if (op === 'unchanged') check(remembered === JSON.stringify([sel, v]), 'Missing baseline')
      if (op === 'fixture') {
        check(
          c.steps[0] === row && sel === 'body' && row.length === 3 && typeof v === 'string' && v.length <= 400,
          'A fixture must be the first step, target body and contain compact JSON.'
        )
        const state = JSON.parse(v)
        check(state && typeof state === 'object', 'A fixture must be a JSON array or object.')
        pending = true
        continue
      }
      const valid = {
        swipe: row.length === 3 && ['left', 'right', 'up', 'down'].includes(v),
        remember: row.length === 3 && ['count', 'text'].includes(v),
        unchanged: row.length === 3 && ['count', 'text'].includes(v),
        key: row.length === 3 && str(v) && v.length > 0,
        click: row.length === 2,
        input: row.length === 3 && str(v),
        text: row.length === 3 && str(v),
        visible: row.length === 3 && typeof v === 'boolean',
        count: row.length === 3 && Number.isInteger(v) && v >= 0,
        attr: row.length === 4 && str(v) && str(w),
        // Contract steps. The page exposes window.agora.load(object) and window.agora.state().
        load: row.length === 3 && sel === 'agora' && isObject(json(v, 2000)),
        state: row.length === 3 && v !== undefined,
        near: row.length === 4 && Number.isFinite(v) && v >= 0 && Number.isFinite(w),
        schema: row.length === 3 && sel === 'agora' && isObject(json(v, 8000))
      }
      check(
        typeof op === 'string' && valid[op] === true,
        'Invalid step. Use click, input, key, text, count, visible or attr.'
      )
      pending = ['swipe', 'key', 'remember', 'click', 'input', 'load'].includes(op)
    }
    check(!pending, 'End every test with an assertion.')
  }
  return suite
}
function browser() {
  const options = [
    process.env.AGORA_BROWSER,
    ...['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].flatMap(k =>
      process.env[k]
        ? [
            path.join(process.env[k], 'Google/Chrome/Application/chrome.exe'),
            path.join(process.env[k], 'Microsoft/Edge/Application/msedge.exe')
          ]
        : []
    ),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/snap/bin/chromium',
    ...['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']
      .filter(k => process.env[k])
      .map(k => path.join(process.env[k], 'Mozilla Firefox/firefox.exe')),
    '/Applications/Firefox.app/Contents/MacOS/firefox',
    '/usr/bin/firefox',
    '/usr/bin/firefox-esr',
    '/snap/bin/firefox'
  ]
  return options.find(f => {
    if (!f || !path.isAbsolute(f)) return false
    try {
      if (!fs.statSync(f).isFile()) return false
      fs.accessSync(f, fs.constants.X_OK)
      return true
    } catch {
      return false
    }
  })
}
async function run(source, html, signal, options = {}) {
  const suite = parse(source),
    exe = browser() || options.legacyBrowser
  if (!exe)
    throw Object.assign(Error('Set AGORA_BROWSER to the absolute path of Firefox, Chrome, Chromium or Edge.'), {
      code: 'BROWSER_UNAVAILABLE'
    })
  // A headless browser may exit before all frame messages arrive. Retry only
  // unreported cases once. Never replace an observed failure with a new run.
  const results = await executeSuite(exe, suite, html, signal, options.viewport)
  const missing = suite.map((_, i) => i).filter(i => !results[i])
  if (missing.length) {
    signal?.throwIfAborted()
    const retry = await executeSuite(
      exe,
      missing.map(i => suite[i]),
      html,
      signal,
      options.viewport,
      true
    )
    missing.forEach((i, n) => {
      results[i] = retry[n]
    })
  }
  if (suite.some((_, i) => !results[i]))
    throw Object.assign(Error('Incomplete browser evidence after one retry. No product verdict.'), {
      code: 'BROWSER_UNAVAILABLE'
    })
  return suite.map(({ name }, i) => ({ name, ...results[i] }))
}
async function executeSuite(exe, suite, html, signal, [width, height] = [1024, 720], retry = false) {
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 4096)) throw Error('Invalid viewport')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agora-check-'))
  try {
    const keys = suite.map(() => randomUUID())
    const csp =
      '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; script-src &apos;unsafe-inline&apos;; style-src &apos;unsafe-inline&apos;; img-src data:; base-uri &apos;none&apos;; form-action &apos;none&apos;; frame-src data:">'
    const injected = harness.toString(),
      offset = injected.split('\n').length - 1
    const frames = suite.map((c, i) => {
      const source =
        '<!doctype html>' +
        csp +
        '<script>(' +
        injected +
        ')(' +
        i +
        ',"' +
        keys[i] +
        '",' +
        JSON.stringify(c.steps).replaceAll('<', '\\u003c') +
        ',' +
        offset +
        ')</script>' +
        html
      // allow-forms lets a submit button fire the page's submit handler, as in a normal browser.
      // The form-action 'none' policy above still blocks any navigation or network request.
      return (
        '<iframe sandbox="allow-scripts allow-forms" width="' +
        width +
        '" height="' +
        height +
        '" srcdoc="' +
        source.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;') +
        '"></iframe>'
      )
    })
    const firefox = /^firefox(?:-esr|-bin)?(?:\.exe)?$/i.test(path.basename(exe))
    // A Chromium snapshot can precede the final frame message. Wait for a report on retry.
    const report = firefox || retry
    const parentPolicy = report ? csp.replace('default-src', 'connect-src &apos;self&apos;; default-src') : csp
    const submit = report
      ? `<script>
let submitted = false
function finish() {
  if (submitted) return
  submitted = true
  fetch(location.href, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(results)
  }).then(() => window.close())
}
addEventListener('message', () => {
  if (Object.keys(results).length === keys.length) finish()
})
setTimeout(finish, 15000)
</script>`
      : ''
    const doc =
      '<!doctype html><meta charset="utf-8">' +
      parentPolicy +
      '<pre id="results"></pre><script>const keys=' +
      JSON.stringify(keys) +
      ',results=[];onmessage=({source,data:d})=>{if(!d||!Number.isInteger(d.index)||source!==frames[d.index]||keys[d.index]!==d.key||results[d.index])return;results[d.index]={passed:d.passed===true,assertionStep:d.assertionStep,error:d.error};document.getElementById("results").textContent=encodeURIComponent(JSON.stringify(results))}</script>' +
      submit +
      frames.join('')
    const chromeArgs = [
      '--headless=new',
      // Edge's Windows compatibility relaunch detaches the browser from
      // our result pipe and prevents cleanup of the temporary profile.
      ...(process.platform === 'win32' && /^msedge\.exe$/i.test(path.basename(exe))
        ? ['--edge-skip-compat-layer-relaunch']
        : []),
      '--no-first-run',
      '--disable-gpu',
      '--disable-background-networking',
      '--disable-background-timer-throttling',
      '--disable-extensions',
      '--proxy-server=127.0.0.1:1',
      // The dead proxy does not carry WebRTC. Keep its UDP off the network as well.
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--user-data-dir=' + path.join(dir, 'profile')
    ]
    if (report) return await require('./firefox.cjs')(exe, dir, doc, signal, firefox ? undefined : chromeArgs)
    const file = path.join(dir, 'runner.html')
    fs.writeFileSync(file, doc)
    const { stdout } = await execute(
      exe,
      [
        ...chromeArgs,
        '--proxy-bypass-list=<-loopback>',
        '--virtual-time-budget=5000',
        '--dump-dom',
        require('node:url').pathToFileURL(file).href
      ],
      { windowsHide: true, signal, timeout: 45000, maxBuffer: 8000000 }
    )
    const result = JSON.parse(decodeURIComponent(stdout.match(/<pre id="results">([^<]*)<\/pre>/)?.[1] || '[]'))
    return result
  } catch (error) {
    signal?.throwIfAborted()
    const message =
      error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER'
        ? 'Browser check produced too much output. Reduce the size of the page.'
        : error.killed
          ? 'Browser check timed out. Check available resources.'
          : 'Browser check could not run. Verify the browser installation and available resources.'
    throw Object.assign(Error(message), { code: 'BROWSER_UNAVAILABLE' })
  } finally {
    // The browser can hold its profile briefly after it exits. A leftover temporary
    // folder must not replace the result or be reported as a fault in the tests.
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch {}
  }
}
// Every case runs three times. A binding case (one of contracts) only has to pass. Any other
// case must also fail its negative control: without its last action, or with a wrong
// expectation when it has no action. Positions identify cases, even with duplicate names.
const repetitions = 3
function controlFor(test) {
  const steps = structuredClone(test.steps),
    last = steps.at(-1)
  const i = steps.findLastIndex(([op]) => ['key', 'click', 'input', 'swipe'].includes(op))
  if (i >= 0) {
    const [omitted] = steps.splice(i, 1)
    return { kind: 'omit last action', omitted, test: { name: test.name, steps } }
  }
  // Without an action, challenge the assertion itself. A tolerance check needs a value outside its tolerance.
  const value = last.at(-1)
  last[last.length - 1] =
    last[0] === 'near'
      ? value + 2 * last[2] + 1
      : typeof value === 'boolean'
        ? !value
        : typeof value === 'number'
          ? value === 0
            ? 1
            : 0
          : value === '__control__'
            ? '__other__'
            : '__control__'
  return { kind: 'wrong expectation', test: { name: test.name, steps } }
}
async function verifyTests({ suite, source, run, signal, contracts = [] }) {
  const cases = consistent(parse(suite))
  consistent([...contracts, ...cases])
  const report = { digest: hash(source), suiteHash: hash(suite), repetitions, cases: [], issues: [] }
  async function execute(batch) {
    signal?.throwIfAborted()
    const rows = await run(JSON.stringify(batch), source, signal)
    if (
      !Array.isArray(rows) ||
      rows.length !== batch.length ||
      batch.some((t, i) => rows[i]?.name !== t.name || typeof rows[i].passed !== 'boolean')
    )
      throw Error('Missing or mismatched evidence for the proposed tests.')
    return rows
  }
  const attempts = []
  for (let i = 0; i < repetitions; i++) attempts.push(await execute(cases))
  const controls = []
  for (const [i, t] of cases.entries()) {
    const samples = attempts.map(batch => batch[i]),
      passed = samples.filter(x => x.passed).length
    const binding = contracts.some(c => JSON.stringify(c.steps) === JSON.stringify(t.steps))
    const row = {
      name: t.name,
      passes: passed,
      failures: samples.filter(x => !x.passed).map(x => x.error || 'No diagnostic'),
      basis: binding ? 'contract' : 'observed'
    }
    report.cases.push(row)
    if (passed > 0 && passed < repetitions) {
      report.issues.push(
        t.name + ' changed outcome on identical runs. Control the starting state and timing. ' + row.failures[0]
      )
      continue
    }
    if (!passed) {
      const repeatable = new Set(row.failures).size === 1
      if (binding) {
        if (repeatable) row.productFailure = true
        else
          report.issues.push(
            t.name + ' produced different failures on identical runs. Isolate one reproducible failure.'
          )
        continue
      }
      report.issues.push(
        t.name +
          ' consistently failed without an independent reference. Check the setup and justify the expected result from the contract. ' +
          row.failures[0]
      )
      // The final assertion ran and saw one reproducible, different value. Either side can be wrong,
      // so the task workflow settles it by triage.
      if (repeatable && samples.every(x => x.assertionStep === t.steps.length)) row.disputed = true
      continue
    }
    if (!binding) controls.push({ row, ...controlFor(t) })
  }
  if (controls.length) {
    const results = await execute(controls.map(x => x.test))
    for (const [i, { row, kind, test, omitted }] of controls.entries()) {
      const r = results[i]
      // The control must fail at its final step. A missing target also counts: the omitted action
      // may be what creates the asserted element. An earlier failing assertion counts as well.
      const removedTarget =
        kind === 'omit last action' &&
        r.error?.split(' | ')[0] === 'Step ' + test.steps.length + ' · Missing ' + test.steps.at(-1)[1]
      const earlier = kind === 'omit last action' && Number.isInteger(r.assertionStep)
      const detected = !r.passed && (r.assertionStep === test.steps.length || removedTarget || earlier)
      row.control = { kind, detected: !!detected, detail: r.error }
      if (!detected)
        report.issues.push(
          row.name +
            (r.passed
              ? ' still passed the negative control (' +
                kind +
                '). ' +
                (omitted
                  ? 'Without ' +
                    JSON.stringify(omitted) +
                    ', ' +
                    JSON.stringify(test.steps.at(-1)) +
                    ' still passed. Test one action and assert its effect.'
                  : 'Check the assertion and its starting state.')
              : ' did not reach its final assertion in the control. ' + (r.error || ''))
        )
    }
  }
  report.eligible = report.issues.length === 0
  return report
}
module.exports = { consistent, parse, run, verifyTests, hash, browser }
