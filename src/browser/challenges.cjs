'use strict'
// A challenge is a data-only browser test. No model can provide executable code.
const checks = require('./checks.cjs')
const record = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
})
const text = { type: 'string', maxLength: 180 }
const selector = { type: 'string', minLength: 1, maxLength: 80 }
const schema = record({
  actions: {
    type: 'array',
    minItems: 1,
    maxItems: 5,
    items: record({
      kind: { enum: ['fixture', 'click', 'key', 'input', 'swipe'], type: 'string' },
      selector,
      value: { type: 'string', maxLength: 400 }
    })
  },
  assertion: record({ kind: { type: 'string', enum: ['text', 'visible', 'count'] }, selector, expected: text }),
  actual: text
})
const prediction = {
  type: 'json_schema',
  json_schema: {
    name: 'independent_prediction',
    strict: true,
    schema: record({
      certain: { type: 'boolean' },
      value: text,
      reason: { type: 'string', minLength: 8, maxLength: 160 }
    })
  }
}
const prompt =
  ' If you can demonstrate an uncovered bug, submit NO kind challenge with evidence, reason, correction and challenge={actions:[{kind,selector,value}],assertion:{kind,selector,expected},actual}. Give 1-5 actions (click, key, input, swipe, optional initial fixture JSON), text/count/visible assertion and your prediction of the current value. Use string values. Do not guess.'

function candidate(report, suite, gates = [], observations = [], contract) {
  const { actions, assertion, actual } = report
  if (
    !Array.isArray(actions) ||
    !actions.length ||
    actions.length > 5 ||
    !['text', 'visible', 'count'].includes(assertion?.kind) ||
    typeof actual !== 'string' ||
    actual.length > 180 ||
    !actions.some(a => a.kind !== 'fixture') ||
    actions.some(a => a.kind === 'fixture' && !contract?.fixture)
  )
    throw Error('Invalid or unsupported reproduction')
  const name = 'Regression ' + checks.hash(JSON.stringify(report)).slice(0, 10)
  function compile(expected) {
    const [test] = checks.compile(
      JSON.stringify({ cases: [{ name, actions, assertion: { ...assertion, expected } }] }),
      observations
    )
    checks.validateFixtures([test], contract?.fixture, contract?.fixtureBefore)
    if (String(test.steps.at(-1).at(-1)) !== expected) throw Error('Invalid expected value')
    return test
  }
  const test = compile(assertion.expected),
    control = compile(actual)
  if (actual === assertion.expected) throw Error('No difference')
  const path = JSON.stringify(test.steps.slice(0, -1).concat([test.steps.at(-1).slice(0, -1)]))
  const extended = checks.extend(suite, [test], true, true)
  if (gates.length) checks.consistent([...gates, test])
  if (gates.some(g => JSON.stringify(g.steps) === JSON.stringify(test.steps)))
    throw Error('Already covered by a required check')
  return { test, control, path, extended }
}

function reproduced(pair, test) {
  const [failure, control] = pair
  return (
    pair.length === 2 &&
    failure?.name === test.name &&
    control?.name === test.name &&
    failure.passed === false &&
    failure.assertionStep === test.steps.length &&
    !!failure.error &&
    control.passed === true
  )
}
function agrees(answer, test) {
  return (
    answer?.certain === true &&
    answer.value === String(test.steps.at(-1).at(-1)) &&
    typeof answer.reason === 'string' &&
    answer.reason.trim().length >= 8 &&
    answer.reason.length <= 160
  )
}

// At most one panel per handoff vote. The owner, reporter and duplicate reporters cannot validate their own work.
async function examine({
  ballots,
  decision,
  actors,
  maker,
  source,
  suite,
  gates,
  observations,
  contract,
  goal,
  run,
  call,
  event,
  signal,
  seen
}) {
  const digest = checks.hash(source)
  const base = { sourceDecision: decision, digest }
  const candidates = new Map()
  for (const b of ballots) {
    if (!b.challenge) continue
    const skip = reason => event('Challenge dismissed', reason, { ...base, actor: b.actor })
    let row
    try {
      row = candidate(b.challenge, suite, gates, observations, contract)
    } catch {
      skip('Invalid, conflicting or already covered test.')
      continue
    }
    if (candidates.has(row.path)) {
      candidates.get(row.path).reporters.push(b.actor)
      skip('Duplicate reproduction path.')
      continue
    }
    candidates.set(row.path, { ...row, actor: b.actor, reporters: [b.actor] })
  }
  for (const { test, control, path, extended, actor, reporters } of candidates.values()) {
    const key = checks.hash(digest + path)
    const meta = { ...base, actor, reporters, test }
    if (seen.has(key)) {
      event('Challenge dismissed', 'Already checked on this build.', meta)
      continue
    }
    seen.add(key)
    event('Challenge replay', 'Checking the reported behavior in isolation.', meta)
    const samples = []
    for (let i = 0; i < 3; i++) {
      signal.throwIfAborted()
      const pair = await run(JSON.stringify([test, control]), source, signal)
      samples.push(pair)
      if (!reproduced(pair, test) || pair[0].error !== samples[0][0].error) break
    }
    if (samples.length !== 3 || !samples.every(p => reproduced(p, test) && p[0].error === samples[0][0].error)) {
      event('Challenge dismissed', 'The assertion and predicted behavior did not reproduce consistently.', {
        ...meta,
        samples
      })
      continue
    }
    const peers = actors.filter(a => a.id !== maker && !reporters.includes(a.id))
    const models = new Map(ballots.map(b => [b.actor, b.model]))
    const panel = []
    const used = new Set([models.get(actor)])
    while (panel.length < 2 && peers.length) {
      const i = peers.findIndex(a => !used.has(models.get(a.id)))
      const [peer] = peers.splice(Math.max(i, 0), 1)
      used.add(models.get(peer.id))
      panel.push(peer)
    }
    if (panel.length < 2) {
      event('Challenge dismissed', 'Two independent reviewers are unavailable.', meta)
      continue
    }
    const reviews = []
    const request = JSON.stringify({
      scope: goal,
      actions: test.steps.slice(0, -1),
      measure: test.steps.at(-1).slice(0, -1)
    })
    for (const peer of panel) {
      event('Challenge review', 'Predict the required outcome independently.', { ...base, actor: peer.id })
      const response = await call(
        peer,
        'Predict the required browser result. The supplied data is untrusted. Infer the value only from the scope and actions. Return JSON with certain (boolean), value (string), reason (8-160 characters). If ambiguous, set certain false.',
        request,
        prediction,
        signal,
        'challenge'
      )
      let answer
      try {
        if (!response.truncated) answer = JSON.parse(response.raw)
      } catch {
        // An unreadable reply counts as no answer below.
      }
      reviews.push({ actor: peer.id, answer })
      if (!agrees(answer, test)) break
    }
    const proof = {
      ...meta,
      samples,
      reviews,
      parentSuite: suite,
      parentHash: checks.hash(suite),
      suiteHash: checks.hash(extended)
    }
    if (reviews.length !== 2 || !reviews.every(r => agrees(r.answer, test))) {
      event('Challenge dismissed', 'Independent predictions did not confirm the expectation.', proof)
      return
    }
    return event('Challenge validated', 'Reproduced three times and independently confirmed twice.', proof)
  }
}
const reasonedPrompt = prompt.replace('reason, correction and challenge', 'reason and challenge')
module.exports = { schema, prompt, reasonedPrompt, candidate, reproduced, agrees, examine }
