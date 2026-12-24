'use strict'
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict')
const [mode, task, provider] = process.argv.slice(2)
if (
  !['ledger', 'slots'].includes(task) ||
  !['gpt', 'claude'].includes(provider) ||
  !['check', 'generate', 'score'].includes(mode)
)
  throw Error('From Agora root run node benchmarks/comparison/run.cjs check|generate|score ledger|slots gpt|claude')
const repo = path.resolve(__dirname, '../..'),
  kit = path.join(__dirname, task),
  root = path.join(repo, 'runs', 'comparison', task, provider)
const checks = require(repo + '/src/browser/checks.cjs'),
  { compile, validateSpec } = require(repo + '/src/workflow/scenarios.cjs')
const spec = require(kit + '/tests.json'),
  project = require(kit + '/project.json')
const suite = JSON.stringify(validateSpec(spec).scenarios.map(compile))
checks.parse(suite)
const base =
  project.brief +
  '\n' +
  project.criteria +
  '\nRequired DOM selectors and API plus public examples:\n' +
  JSON.stringify(spec)
const hash = x => crypto.createHash('sha256').update(x).digest('hex')
const get = f => fs.readFileSync(path.join(root, f), 'utf8'),
  read = f => JSON.parse(get(f)),
  has = f => fs.existsSync(path.join(root, f))
function put(f, x) {
  let target = path.join(root, f)
  fs.writeFileSync(target + '.tmp', typeof x === 'string' ? x : JSON.stringify(x, null, 2))
  fs.renameSync(target + '.tmp', target)
}
function log(msg) {
  const line = new Date().toISOString() + ' ' + msg
  console.log(line)
  fs.appendFileSync(root + '/events.log', line + '\n')
}
const plan = {
  task,
  provider,
  order:
    task === 'ledger' ? ['solo', 'soloVerified', 'verified', 'direct'] : ['soloVerified', 'verified', 'solo', 'direct'],
  maxOutput: 5200,
  maxTokens: 30000,
  maxSeconds: 7200,
  publicHash: hash(base),
  protocol: hash(fs.readFileSync(__dirname + '/arms.cjs'))
}
const calls = arm =>
  fs
    .readdirSync(root)
    .filter(f => f === 'pilot.json' || (f.startsWith(arm + '-call') && f.endsWith('.json')))
    .map(read)
function usage(arm) {
  const rows = calls(arm),
    sum = k => rows.reduce((s, r) => s + r[k], 0),
    input = sum('input'),
    output = sum('output'),
    seconds = sum('ms') / 1000
  const comparable =
    // The pilot request carries no cap. Its allocation in the README is 2,700 generated tokens.
    rows.every(r => r.reported && r.output <= (r.cap ?? 2700)) &&
    input + output <= plan.maxTokens &&
    output <= plan.maxOutput &&
    seconds <= plan.maxSeconds
  return { input, output, seconds, calls: rows.length, comparable }
}
let cli
async function call(id, prompt, cap, format) {
  const file = id + '.json',
    requestHash = hash(JSON.stringify({ prompt, cap, format }))
  if (has(file)) {
    const r = read(file)
    assert.equal(r.requestHash, requestHash)
    return r.text
  }
  if (has(id + '.pending')) throw Error('Interrupted request. Inspect usage before any retry: ' + id)
  const u = usage(id.split('-')[0])
  if (u.seconds >= plan.maxSeconds || u.output >= plan.maxOutput || u.input + u.output >= plan.maxTokens)
    throw Object.assign(Error('Budget reached for ' + id), { code: 'BUDGET' })
  const start = Date.now()
  log('request ' + id)
  fs.writeFileSync(path.join(root, id + '.pending'), JSON.stringify({ requestHash, start }), { flag: 'wx' })
  const res = await cli.chat(
    {
      model: plan.model,
      messages: [{ role: 'user', content: prompt }],
      max_tokens: Math.min(cap, plan.maxOutput - u.output),
      response_format: format ? { type: 'json_schema', json_schema: { name: 'response', schema: format } } : undefined
    },
    AbortSignal.timeout(Math.ceil((plan.maxSeconds - u.seconds) * 1000))
  )
  const text = res.content?.trim()
  if (!text) throw Error('Empty answer for ' + id)
  const input = res.usage?.input_tokens ?? res.usage?.prompt_tokens,
    output = res.usage?.output_tokens ?? res.usage?.completion_tokens
  const reported = Number.isSafeInteger(input) && Number.isSafeInteger(output) && input > 0 && output > 0
  put(file, {
    id,
    requestHash,
    prompt,
    text,
    start,
    ms: Date.now() - start,
    cap,
    reported,
    input: input || 0,
    output: output || 0,
    usage: res.usage
  })
  fs.unlinkSync(path.join(root, id + '.pending'))
  log('saved ' + id + ' ' + (reported ? input + ' in ' + output + ' out' : 'usage unavailable'))
  return text
}
const compare = require('./arms.cjs')
async function main() {
  if (!checks.browser()) throw Error('Install a supported Chrome or Firefox browser')
  if (mode === 'check') {
    assert.equal(JSON.parse(suite).length, 5)
    console.log(task, plan.publicHash, checks.browser())
    return
  }
  if (mode === 'generate') {
    fs.mkdirSync(root, { recursive: true })
    if (has('frozen.json')) {
      console.log('Already frozen for', read('plan.json').model)
      return
    }
    plan.model = process.env[provider === 'gpt' ? 'BENCH_GPT' : 'BENCH_CLAUDE']
    if (!plan.model) throw Error('Set BENCH_GPT or BENCH_CLAUDE and configure the Agora CLI adapter')
    cli = require(repo + '/examples/cli-adapter.cjs')
    if (!(await cli.models()).includes(plan.model)) throw Error('Model is not registered in the CLI adapter')
    if (has('plan.json')) assert.deepEqual(read('plan.json'), plan)
    else put('plan.json', plan)
    const text = await call(
      'pilot',
      base +
        '\nYou are the sole developer. Return ONLY a complete self contained HTML document from <!doctype html> to </html>. No markdown. Keep it compact under 2000 tokens including JS and CSS. Use short distinct lines for maintainability. All selectors mandatory. Implement working UI and API.'
    )
    const html = text
      .replace(/^\s*\x60{3}(html)?\s*/i, '')
      .replace(/\x60{3}\s*$/, '')
      .trim()
    put('pilot.html', html)
    await compare({ get, read, has, put, log, hash, checks, suite, base, call, plan })
    return
  }
  const saved = read('plan.json')
  assert.deepEqual(saved, { ...plan, model: saved.model }, 'Run protocol or fixtures changed')
  const frozen = read('frozen.json'),
    summary = []
  const all = JSON.stringify([...JSON.parse(suite), ...require(kit + '/heldout.json')])
  checks.parse(all)
  for (const id of ['pilot', ...plan.order]) assert(frozen[id])
  for (const id of Object.keys(frozen))
    assert(id === 'pilot' || plan.order.some(a => id === a || id === a + '-candidate'))
  for (const [id, digest] of Object.entries(frozen)) {
    const html = get(id + '.html')
    assert.equal(hash(html), digest)
    const rows = await checks.run(all, html)
    assert.equal(rows.length, 15)
    put('score-' + id + '.json', { sha256: digest, results: rows })
    const arm = id.replace('-candidate', ''),
      r = id === 'pilot' ? {} : read(arm + '.json')
    summary.push({
      id,
      model: saved.model,
      decision: r.decision,
      votes: r.votes?.map(v => v.vote),
      public: rows.slice(0, 5).filter(x => x.passed).length,
      hidden: rows.slice(5).filter(x => x.passed).length,
      all: rows.filter(x => x.passed).length,
      failed: rows.flatMap((x, i) => (x.passed ? [] : [i + 1])),
      ...usage(arm),
      complete: !['incomplete review', 'budget exhausted', 'unmatched patch'].includes(r.decision)
    })
  }
  put('summary.json', summary)
  console.table(summary)
}
main().catch(e => {
  console.error(e.message)
  process.exitCode = 1
})
