'use strict'
// Independent ballots with an anonymous exchange when review is needed.
// Raw messages stay in the operator journal. No journal is forwarded to a model.
const { createHash } = require('node:crypto')
const disputes = require('./disputes.cjs')
const prompts = require('./prompts.cjs')
const protocol = 'deliberation-v2'

// Every session records the rule it started with. Audit and recovery replay each
// session under that rule, so a rule never changes once sessions have used it.
// New consensus sessions use consensusPolicy. AGORA_VOTING_POLICY can still select
// the full or adaptive review, which use margin-v1 or verified-v2.
//
// verified            An objection is proven only by a failed test or an exact clause conflict.
// provenBlocks        A proven NO prevents approval.
// advisoryNo          An unproven NO is advisory and marked nonblocking.
// advisoryNoApproves  An advisory NO also counts as an approval.
// reasoned            Every ballot carries a short reason. A fix is optional.
// escalates           Any NO opens discussion. A final ballot without approval goes to the Orchestrator.
// rejects             Which ballots reach the author as rejections.
// assisted            Ballots receive measured browser results as evidence card E3.
// symmetric           80% in either direction decides at once. Only a split is discussed.
// discussesProof      A proven NO is discussed once before the final ballot.
const consensusPolicy = 'consensus-v8'
const explicitSupport = { verified: true, provenBlocks: true, reasoned: true, escalates: true, rejects: 'no' }
const policies = {
  'margin-v1': { rejects: 'not-yes' },
  'verified-v2': { verified: true, rejects: 'not-yes' },
  // Unanimous explicit YES.
  'consensus-v1': { unanimous: true, rejects: 'not-yes' },
  // At least 80% explicit YES and no NO.
  'consensus-v2': { rejects: 'no' },
  // At least 80% explicit YES and no proven NO. Low support declines without escalation.
  'consensus-v3': { verified: true, provenBlocks: true, advisoryNo: true, rejects: 'proven' },
  // Unproven NO votes count as approvals.
  'consensus-v4': {
    verified: true,
    provenBlocks: true,
    advisoryNo: true,
    advisoryNoApproves: true,
    reasoned: true,
    rejects: 'proven'
  },
  // At least 80% explicit YES and no proven NO. Any NO opens discussion. A final ballot
  // without approval goes to the Orchestrator's resolution vote and then to the user.
  'consensus-v5': explicitSupport,
  // v5 with measured browser results in the ballot.
  'consensus-v6': { ...explicitSupport, assisted: true },
  // A clear majority on either side decides at once. A proven NO declines without discussion.
  'consensus-v7': { ...explicitSupport, assisted: true, symmetric: true },
  // v7, except that a proven NO opens the discussion. A lone unproven NO still does not.
  [consensusPolicy]: { ...explicitSupport, assisted: true, symmetric: true, discussesProof: true }
}
// Sessions saved before rules were recorded behave like margin-v1 or consensus-v2.
function policyOf(version) {
  return policies[version] || { rejects: 'not-yes' }
}
const record = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
})
const choose = (...values) => ({ type: 'string', enum: values })
const line = { type: 'string', minLength: 3, maxLength: 220 }
function format(
  ids,
  discussion,
  tests = [],
  retry = false,
  compact = false,
  proofRequired = false,
  executable = false,
  challenge = false,
  reasoned = false
) {
  // Reserve room to finish the retry without shortening evidence quotes or
  // eliminating any rejection type. The validator still checks all fields.
  const reason = retry ? { ...line, maxLength: 90 } : line
  const correction = { type: 'string', minLength: 5, maxLength: retry ? 80 : 160 }
  const targets = tests.filter(t => t.passed === false).map(t => t.id)
  const evidence = choose(...ids)
  // Strict providers require every declared field. Offer both shapes for an optional fix.
  const objection = fields => {
    const base = { vote: choose('NO'), ...fields }
    return [...(reasoned ? [record(base)] : []), record({ ...base, correction })]
  }
  const schema = discussion
    ? record({ evidence, reason })
    : {
        anyOf: [
          compact
            ? record({ vote: choose('YES'), evidence, ...(reasoned ? { reason } : {}) })
            : record({
                vote: choose('YES'),
                kind: choose('approve', 'clarify', 'suggest'),
                evidence,
                reason,
                correction: choose('')
              }),
          ...(compact
            ? [
                ...(proofRequired && !reasoned ? [] : objection({ evidence, reason })),
                record({ vote: choose('UNCERTAIN'), evidence, reason })
              ]
            : []),
          ...(targets.length
            ? objection({
                kind: choose('failure'),
                evidence,
                reason,
                required: choose(...targets),
                observed: choose('FAIL')
              })
            : []),
          ...(challenge
            ? objection({
                kind: choose('challenge'),
                evidence,
                reason,
                challenge: require('../browser/challenges.cjs').schema
              })
            : []),
          ...(executable
            ? []
            : objection({
                kind: choose('conflict'),
                evidence,
                reason,
                required: { type: 'string', maxLength: 125 },
                observed: { type: 'string', maxLength: 125 }
              }))
        ]
      }
  return {
    type: 'json_schema',
    json_schema: {
      name: discussion ? 'assessment' : compact ? 'compact_ballot' : 'private_ballot',
      strict: true,
      schema
    }
  }
}
// Never infer a test result from reviewer prose. Match the named case to the
// actual execution of this candidate, including isolated reviewer executions.
function testCards(tests = [], results = []) {
  if (results.length && tests.length !== results.length) throw Error('Incomplete review evidence')
  return tests.map((t, i) => {
    const result = results[i]
    if (result && (result.name !== t.name || typeof result.passed !== 'boolean'))
      throw Error('Wrong result for ' + t.name)
    return {
      id: 'T' + (i + 1),
      name: t.name,
      steps: t.steps,
      passed: result?.passed ?? null,
      ...(result?.error ? { error: result.error } : {})
    }
  })
}
function examples(unit, executed = false) {
  const rows = unit?.examples || (unit?.exampleArgs ? [[JSON.parse(unit.exampleArgs), JSON.parse(unit.expected)]] : [])
  return rows.map(([args, expected], i) => ({
    id: 'T' + (i + 1),
    name: unit.fn + ' example ' + (i + 1),
    steps: [
      ['call', unit.fn, args],
      ['equals', expected]
    ],
    passed: executed ? true : null
  }))
}
function normalized(s) {
  return s.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
}
function fact(text) {
  // Compare complete clauses, never a shared keyword or an isolated numeral.
  const clause = normalized(text)
    .replace(/[.!?]+$/, '')
    .replace(/^(?:pilot|proposal|requirement):\s*/, '')
  const binding = clause.match(/^(.{2,65}?)\s*(?:=|:|\bmust be\b|\bis\b)\s*(true|false|-?\d+(?:\.\d+)?)$/)
  if (binding) return [binding[1].trim(), binding[2]]
  const negative = /^(?:do not|never|must not|no|forbid)\s+/
  const predicate = clause
    .replace(negative, '')
    .replace(/^(?:must|require|will)\s+/, '')
    .replace(/\s+yet$/, '')
  return [predicate, !negative.test(clause)]
}
function contradiction(required, observed, scope, submission) {
  if (!required || !observed) return false
  const clause = (text, quote) =>
    text
      .split(/[.;!?\n|]+(?=\s|$)/)
      .some(
        s =>
          normalized(s).replace(/^(?:pilot|proposal|requirement):\s*/, '') === normalized(quote).replace(/[.!?]+$/, '')
      )
  if (!clause(scope, required) || !clause(submission, observed)) return false
  const [key, expect] = fact(required),
    [subject, actual] = fact(observed)
  return key.length >= 3 && key === subject && typeof expect === typeof actual && expect !== actual
}
function classify(
  raw,
  cards,
  tests = [],
  discussion = false,
  submission = cards.E2,
  compact = false,
  disputePolicy,
  executable = false
) {
  const x = decode(raw)
  const rule = policyOf(disputePolicy)
  const reasoned = !!rule.reasoned
  // Under an advisory rule an unproven NO is marked nonblocking. Under the current
  // rule it stays an ordinary NO and keeps its reason for discussion.
  const unproven = (claim, disposition) => (rule.advisoryNo ? { ...claim, nonblocking: true, disposition } : claim)
  if (executable && !discussion && x?.vote === 'NO' && x.kind !== 'failure') {
    const claim = parse(x, Object.keys(cards), false, reasoned)
    const challenge =
      x.kind === 'challenge' && x.challenge && JSON.stringify(x.challenge).length <= 2400 ? x.challenge : undefined
    const objection = { ...claim, originalVote: 'NO', kind: challenge ? 'challenge' : 'concern' }
    const result = rule.escalates
      ? objection
      : { ...objection, nonblocking: true, disposition: 'Requires executable evidence' }
    return challenge ? { ...result, challenge } : result
  }
  if (compact && !discussion && typeof x?.evidence === 'string' && Object.hasOwn(cards, x.evidence)) {
    if (x.vote === 'YES' && reasoned) {
      const approval = parse(x, Object.keys(cards))
      return { ...approval, kind: 'approve', originalVote: 'YES' }
    }
    if (x.vote === 'YES' && Object.keys(x).length === 2)
      return { yes: true, originalVote: 'YES', kind: 'approve', evidence: x.evidence, reason: '', correction: '' }
    if (x.vote === 'UNCERTAIN' && Object.keys(x).length === 3)
      return {
        ...parse(x, Object.keys(cards), true),
        yes: false,
        correction: '',
        kind: 'clarify',
        originalVote: 'UNCERTAIN'
      }
    if (x.vote === 'NO' && !x.kind && !('required' in x) && !('observed' in x)) {
      const claim = { ...parse(x, Object.keys(cards), false, reasoned), kind: 'concern', originalVote: 'NO' }
      return unproven(claim, 'No verifiable evidence supplied')
    }
  }
  const result = parse(x, Object.keys(cards), discussion, reasoned)
  if (discussion) return result
  if (result.yes) {
    if (!['approve', 'suggest', 'clarify'].includes(x.kind))
      throw Error('Classify support, a question or a suggestion.')
    return { ...result, kind: x.kind, originalVote: 'YES' }
  }
  if (
    !['conflict', 'failure'].includes(x.kind) ||
    typeof x.required !== 'string' ||
    typeof x.observed !== 'string' ||
    x.required.length > (compact ? 512 : 125) ||
    x.observed.length > (compact ? 512 : 125)
  )
    throw Error('Supply a conflict or failure with required and observed fields.')
  const claim = { ...result, originalVote: 'NO', kind: x.kind, required: x.required, observed: x.observed }
  if (x.kind === 'failure') {
    const test = tests.find(t => t.id === x.required.trim())
    if (test?.passed === false && test.steps.length && x.observed.trim().toUpperCase() === 'FAIL')
      return { ...claim, proof: test.id + ' · ' + test.name }
  } else if (contradiction(x.required, x.observed, cards.E1, submission))
    return { ...claim, proof: x.required + ' ↔ ' + x.observed }
  if (rule.escalates) return claim
  // Full and adaptive review ask whether to proceed absent a demonstrated blocker.
  // Their unproven claim counts as YES. consensus-v3 withholds that approval.
  return {
    ...claim,
    yes: !rule.advisoryNo || !!rule.advisoryNoApproves,
    nonblocking: true,
    disposition: x.kind === 'failure' ? 'No matching executed failure' : 'Conflict not established by both clauses'
  }
}
function decode(raw) {
  return JSON.parse(
    raw
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\s*\x60{3}$/, '')
  )
}
function parse(raw, ids, discussion = false, optionalCorrection = false) {
  const x = typeof raw === 'string' ? decode(raw) : raw
  if (!ids.includes(x?.evidence)) throw Error('Cite an available evidence ID.')
  // Keep the start of a long reason. A retry would resend the whole submission to the voter.
  const reason = typeof x.reason === 'string' ? x.reason.trim().slice(0, 220).trimEnd() : ''
  if (
    reason.length < 3 ||
    !/\p{L}/u.test(reason) ||
    /^(?:yes|no|agree|disagree|unsure|n\/a|none|ok|reject|approve|unknown)[.! ]*$/i.test(reason)
  )
    throw Error('Explain a specific observation.')
  if (discussion) return { evidence: x.evidence, reason }
  if (!['YES', 'NO'].includes(x.vote)) throw Error('Supply YES or NO.')
  const correction = x.vote === 'NO' && typeof x.correction === 'string' ? x.correction.trim() : ''
  if (
    correction.length > 160 ||
    (x.vote === 'NO' &&
      (!optionalCorrection || correction) &&
      (correction.length < 3 || /^(none|n\/a|no|nil|null|unknown|unsure)[. ]*$/i.test(correction)))
  )
    throw Error('Give a specific correction for NO.')
  return { yes: x.vote === 'YES', evidence: x.evidence, reason, correction }
}
function anonymous(text) {
  return text
    .replace(/\b(?:A0*\d+|(?:agent|voter|reviewer|bot|author)\s*#?\d+)\b/gi, '[role]')
    .replace(/\b(?:I\s+)?(?:voted?|choose|answer)\s+(?:yes|no)\b|^(?:yes|no)\s*[:.,-]/gi, '')
    .replace(/\b(?:votes?|ballots?|majority|minority|consensus)\b/gi, '[redacted]')
    .replace(/\b\d+\s*[-/:]\s*\d+\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
}
// Circulate reasons as questions for review, never as proof. Preserve old replay digests.
function reviewClaims(rows, cards, policy) {
  if (!policyOf(policy).reasoned) return verifiedClaims(rows, cards)
  const claims = mix(
    rows.map(b => ({
      evidence: b.evidence,
      reason: (b.proof ? b.proof + ' · ' : '') + b.reason
    }))
  )
  return claims.length ? claims : ['E1/E2 Compare the proposal with its requirements.']
}
// Only actual card excerpts or verified facts qualify as independent evidence.
function verifiedClaims(rows, cards, assessment = false) {
  const facts = []
  for (const b of rows) {
    if (b.proof) facts.push({ evidence: b.evidence, reason: b.proof })
    else if (b.nonblocking) {
      if (
        b.kind === 'conflict' &&
        [b.required, b.observed].every((x, i) => x.trim().length >= 8 && cards[i ? 'E2' : 'E1'].includes(x.trim()))
      )
        facts.push({
          evidence: 'E1/E2',
          reason: 'Compare these excerpts independently: ' + b.required + ' / ' + b.observed
        })
    } else if (b.reason.length >= 8 && cards[b.evidence]?.includes(b.reason))
      facts.push({ evidence: b.evidence, reason: b.reason })
  }
  if (!facts.length && !assessment)
    return ['E1/E2 Check the requirement against the submission and any executed results.']
  return mix(facts)
}
function mix(rows) {
  const distinct = new Map()
  for (const row of rows) {
    const reason = anonymous(
      (row.nonblocking ? 'Unverified claim to check: ' : '') +
        row.reason +
        (row.correction && !row.nonblocking ? ' ' + row.correction : '')
    )
    if (!reason) continue
    const key = reason.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    if (!distinct.has(key)) distinct.set(key, row.evidence + ' ' + reason)
  }
  // The order must not reveal seat order or change while restoring an interrupted exchange.
  const hash = text => createHash('sha256').update(text).digest('hex')
  return [...distinct.values()].sort((a, b) => (hash(a) < hash(b) ? -1 : 1))
}
function compare(first, last, check, version = protocol, disputePolicy, challenge) {
  const n = first.length,
    byId = new Map(first.map(b => [b.actor, b.yes]))
  if (
    !n ||
    (!(n % 2) && !policyOf(disputePolicy).symmetric) ||
    byId.size !== n ||
    last.length !== n ||
    new Set(last.map(b => b.actor)).size !== n ||
    !last.every(b => byId.has(b.actor) && typeof b.yes === 'boolean' && typeof byId.get(b.actor) === 'boolean')
  )
    throw Error('Incomplete or duplicate private ballot')
  const yes = rows => rows.filter(x => x.yes).length
  const initialYes = yes(first),
    finalYes = yes(last)
  const rule = rows => ballotRule('consensus', rows, disputePolicy)
  const initial = verifiedConsensus(disputePolicy) ? rule(first).ratified : initialYes > n / 2
  const finalRule = verifiedConsensus(disputePolicy) ? rule(last) : null
  const final = finalRule ? finalRule.ratified : finalYes > n / 2
  const changed = initial !== final
  const target = typeof check?.passed === 'boolean' ? check.passed : null
  const rawYes = rows => rows.filter(b => b.originalVote === 'YES').length
  const original = new Map(first.map(b => [b.actor, b.originalVote]))
  const raw =
    version === protocol && first.every(b => b.originalVote)
      ? {
          initialYes: rawYes(first),
          finalYes: rawYes(last),
          changed: rawYes(first) > n / 2 !== rawYes(last) > n / 2,
          switched: last.filter(b => original.get(b.actor) !== b.originalVote).length,
          initialUnsupported: first.filter(b => b.nonblocking).length,
          finalUnsupported: last.filter(b => b.nonblocking).length
        }
      : null
  return {
    ...(raw ? { raw } : {}),
    ...(policyOf(disputePolicy).advisoryNoApproves
      ? { effectiveApprovals: finalRule.effectiveApprovals - (challenge ? 1 : 0) }
      : {}),
    initialYes,
    finalYes,
    initial,
    final,
    changed,
    switched: last.filter(x => byId.get(x.actor) !== x.yes).length,
    target,
    verdict: !changed ? 'unchanged' : target === null ? 'unscored' : final === target ? 'improved' : 'worsened',
    blocked: target === false,
    accepted: final && target !== false
  }
}
// Keep the private ballots intact. One validated reproduction upgrades its reporter's objection.
function advisoryCount({ comparison, challenge }) {
  return Math.max(0, (comparison?.raw?.finalUnsupported || 0) - (challenge ? 1 : 0))
}
function summary(events) {
  const decisions = events.filter(e => e.type === 'Decision' && e.comparison)
  const rows = decisions.map(e => e.comparison)
  const count = fn => rows.filter(fn).length
  const opened = events.filter(e => e.type === 'Disputed').length
  const resolved = events.filter(e => e.type === 'Dispute resolved')
  const by = source => resolved.filter(e => e.source === source).length
  const replies = events.filter(e => e.type === 'Read-back result' && e.status)
  const handshakes = {
    completed: replies.length,
    confirmedByAttempt: [1, 2, 3].map(n => replies.filter(e => e.matched && e.attempt === n).length),
    unconfirmed: replies
      .filter(e => e.status === 'unconfirmed')
      .map(e => ({ event: e.id, actor: e.actor, ticket: e.ticket, stage: e.stage }))
  }
  return {
    handshakes,
    disputes: {
      opened,
      pending: opened - resolved.length,
      checks: by('checks'),
      evidence: by('evidence'),
      team: by('team'),
      operator: by('operator')
    },
    decisions: rows.length,
    singleRound: events.filter(e => e.type === 'Decision' && e.singleRound).length,
    changed: count(x => x.changed),
    switched: rows.reduce((n, c) => n + c.switched, 0),
    unsupported: decisions.reduce((n, e) => n + advisoryCount(e), 0),
    rawChanges: count(x => x.raw?.changed),
    rawSwitched: rows.reduce((n, c) => n + (c.raw?.switched || 0), 0),
    scored: count(x => x.target !== null),
    improved: count(x => x.verdict === 'improved'),
    worsened: count(x => x.verdict === 'worsened'),
    unscoredChanges: count(x => x.verdict === 'unscored'),
    vetoed: count(x => x.final && x.blocked)
  }
}
function compact(s, max) {
  return s.length <= max ? s : s.slice(0, Math.floor(max / 2)) + '\n[excerpt omitted]\n' + s.slice(-Math.floor(max / 2))
}
function digest(rows) {
  // Keep every distinct argument represented, even on a small context window.
  const limit = Math.max(36, Math.floor(3500 / rows.length) - 1)
  return rows.map(row => (row.length <= limit ? row : row.slice(0, limit - 1) + '…')).join('\n')
}
const evidenceCard = evidence => compact(evidence, 3400)
// Only visible submitted clauses can establish a conflict. Scope restates the
// requirement and removed lines describe the previous revision.
function submittedClauses(proposal, material, evidence) {
  const shown = proposal?.collective || proposal?.pilotSource ? evidence : evidenceCard(evidence)
  if (!proposal) return shown
  const lines = [proposal.summary.slice(0, 420), material]
  for (const file of proposal.files) {
    if (!file.base) continue
    for (const line of file.diff.slice(0, 1500).split('\n').slice(3))
      if (line.startsWith('+')) lines.push(line.slice(1))
  }
  return lines
    .flatMap(s => s.split('\n'))
    .filter(line => line.trim() && shown.includes(line))
    .join('\n ')
}
// Only runtime checks supply the observation card. Neither a proposal nor a peer claim
// can promote a planned example into a measured result.
function executionCard(check, tests) {
  if (!check) return null
  if (check.kind === 'observation') return check.text
  if (!['component', 'layout', 'browser'].includes(check.kind) || typeof check.passed !== 'boolean') return null
  const measured = tests.filter(t => typeof t.passed === 'boolean')
  if (!measured.length) return null
  if (check.passed && measured.some(t => !t.passed)) throw Error('Execution summary contradicts a failed test')
  if (check.kind !== 'component') return check.text
  const lines = measured.map(t => {
    const [call, assertion] = t.steps
    if (!t.passed || call?.[0] !== 'call' || assertion?.[0] !== 'equals') throw Error('Invalid verified example')
    return (
      t.id +
      ' ' +
      call[1] +
      '(' +
      call[2].map(x => JSON.stringify(x)).join(', ') +
      ') returned ' +
      JSON.stringify(assertion[1])
    )
  })
  return 'Browser execution for this submission. Only the listed inputs were checked.\n' + lines.join('\n')
}

function packet(goal, evidence, check, tests, direction = '') {
  const cards = { E1: compact(goal, 1350) + direction, E2: evidenceCard(evidence) }
  if (check) cards.E3 = compact(check.text, 1200)
  if (tests.length)
    cards.E4 = tests
      .map(
        t =>
          t.id +
          ' ' +
          (t.verification
            ? t.verification.productFailure
              ? t.verification.basis === 'operator'
                ? 'VERIFIED · operator-confirmed product failure'
                : t.verification.basis === 'reproduction'
                  ? 'REPRODUCED · verify expectation against the brief · ' +
                    String(t.verification.failures[0]).slice(0, 200)
                  : 'VERIFIED · reference-backed product failure'
              : 'VERIFIED · repeated and control detected'
            : t.passed === null
              ? 'PLANNED'
              : t.passed
                ? 'PASS'
                : 'FAIL') +
          ' ' +
          t.name +
          ' ' +
          JSON.stringify(t.steps) +
          (t.error ? ' ' + String(t.error).slice(0, 220) : '')
      )
      .join('\n')
  return cards
}
function verifiedConsensus(version) {
  return !!policyOf(version).provenBlocks
}
function verifiesClaims(version) {
  return !!policyOf(version).verified
}
// The current rule shows the Orchestrator every reason. Earlier verified rules showed only proofs.
function verifiedDispute(version) {
  return verifiesClaims(version) && !policyOf(version).escalates
}
function isRejection(b, disputePolicy) {
  const { rejects } = policyOf(disputePolicy)
  if (rejects === 'proven') return b.originalVote === 'NO' && !!b.proof
  return rejects === 'no' ? b.originalVote === 'NO' : !b.yes
}
function message(b) {
  return (b.proof ? b.proof + ' · ' : '') + b.reason + (b.correction ? ' Suggested correction: ' + b.correction : '')
}
// Count the original private responses, before evidence classification.
// Callers validate roster completeness and distinct voters before tallying.
function tally(ballots) {
  let yes = 0,
    no = 0,
    abstained = 0
  for (const b of ballots) {
    if (b.originalVote === 'NO') no++
    else if (b.originalVote === 'UNCERTAIN' || b.kind === 'clarify') abstained++
    else if (b.originalVote === 'YES') yes++
    else throw Error('Missing explicit ballot')
  }
  return { yes, no, abstained }
}
function ballotRule(policy, ballots, disputePolicy) {
  const n = ballots.length
  if (!n) throw Error('Empty ballot')
  if (policy !== 'consensus') {
    const support = ballots.filter(b => b.originalVote === 'YES').length
    return {
      disputed: disputes.close(verifiesClaims(disputePolicy) ? ballots.filter(b => b.yes).length : support, n),
      ratified: disputes.agreement(support, n)
    }
  }
  const { yes, no, abstained } = tally(ballots)
  const rule = policyOf(disputePolicy)
  const enough = approvals => 5 * approvals >= 4 * n
  if (!rule.provenBlocks) {
    const approved = no === 0 && (rule.unanimous ? abstained === 0 : enough(yes))
    return { disputed: !approved, ratified: approved }
  }
  const proven = ballots.some(b => b.originalVote === 'NO' && b.proof)
  if (rule.symmetric) return { disputed: !proven && !enough(yes) && !enough(no), ratified: !proven && enough(yes) }
  if (rule.escalates) return { disputed: proven || !enough(yes), ratified: !proven && enough(yes) }
  // consensus-v4 credits each advisory NO as an approval. The private vote stays NO.
  const effectiveApprovals = rule.advisoryNoApproves
    ? yes + ballots.filter(b => b.originalVote === 'NO' && b.nonblocking && !b.proof).length
    : yes
  return {
    disputed: proven || 5 * abstained > n,
    ratified: !proven && enough(effectiveApprovals),
    effectiveApprovals
  }
}
function reviewReason(policy, initial, { check, tests = [], resolutionOf, disputePolicy, executable, challenge }) {
  if (policy === 'consensus') {
    // A validated challenge blocks directly. A resolution ballot never opens another discussion.
    if (challenge || resolutionOf) return null
    const rule = ballotRule(policy, initial, disputePolicy)
    if (policyOf(disputePolicy).symmetric) {
      // The team examines the proof together. The final ballot still blocks while it stands.
      if (policyOf(disputePolicy).discussesProof && initial.some(b => b.originalVote === 'NO' && b.proof))
        return 'Proven objection'
      return check?.passed !== false && rule.disputed ? 'Neither side reached 80%' : null
    }
    if (policyOf(disputePolicy).escalates) {
      if (tally(initial).no) return 'Objection'
      return rule.ratified ? null : 'Below 80% explicit support'
    }
    // consensus-v4: explicit support controls review. Effective approvals settle the decision.
    if (policyOf(disputePolicy).advisoryNoApproves && !rule.disputed && 5 * tally(initial).yes < 4 * initial.length)
      return 'Below 80% explicit support'
    if (rule.ratified) return null
    if (!rule.disputed) return executable ? null : 'Below 80% explicit support'
    return 'Objection or clarification'
  }
  if (policy !== 'adaptive') return 'Full review policy'
  if (resolutionOf) return 'Dispute resolution'
  if (check && (!['component', 'layout'].includes(check.kind) || check.passed !== true)) return 'Mandatory verification'
  if (tests.some(t => t.passed === false || t.verification)) return 'Test evidence'
  if (initial.some(b => !b.yes || b.proof)) return 'Supported objection'
  if (!initial.length || initial.filter(b => b.originalVote === 'YES').length * 5 < initial.length * 4)
    return 'Below 80% explicit support'
  if (initial.some(b => b.kind === 'clarify')) return 'Orchestrator requested clarification'
  return null
}

function decisionLabel({ disputePolicy, accepted, comparison, ballots, resolution, review, challenge }) {
  const { finalYes, blocked } = comparison
  const rule = policyOf(disputePolicy)
  if (rule.rejects === 'no' || rule.provenBlocks) {
    const { yes, no, abstained } = tally(ballots)
    const outcome = accepted ? 'Approved' : blocked ? 'Blocked by checks' : 'Declined'
    const advisory = rule.advisoryNo ? advisoryCount({ comparison, challenge }) : 0
    const label =
      outcome +
      ' · ' +
      yes +
      (rule.advisoryNoApproves ? ' explicit yes · ' : ' yes · ') +
      (no - advisory) +
      ' no · ' +
      abstained +
      ' abstained' +
      (advisory ? ' · ' + advisory + ' advisory' : '') +
      (rule.advisoryNoApproves ? ' · ' + comparison.effectiveApprovals + ' effective approvals' : '') +
      (challenge ? ' · regression confirmed' : '')
    return resolution ? label + ' · resolved by ' + resolution.source : label
  }
  const split = n => n + '–' + (ballots.length - n)
  const label =
    (accepted ? 'Yes' : blocked ? 'Blocked by checks' : 'No') +
    ' · raw ' +
    split(comparison.raw.initialYes) +
    ' → ' +
    split(comparison.raw.finalYes) +
    ' · ' +
    comparison.raw.switched +
    ' switched · ' +
    (ballots.length - finalYes) +
    ' supported objections · ' +
    comparison.raw.finalUnsupported +
    ' advisory'
  return !review
    ? (accepted ? 'Yes' : 'No') + ' · single round · raw ' + split(comparison.raw.initialYes)
    : resolution
      ? label + ' · resolved by ' + resolution.source
      : label
}
async function deliberate({
  actors,
  policy = 'full',
  disputePolicy = policy === 'consensus' ? consensusPolicy : 'verified-v2',
  question,
  maker,
  proposal,
  goal,
  evidence,
  meaning,
  check,
  local,
  event,
  call,
  signal,
  tests = [],
  submission = evidence,
  direction = '',
  askOperator,
  resolutionOf,
  proposalId,
  retryReview,
  independent = false,
  executable = false,
  probe,
  examine
}) {
  const verified = verifiesClaims(disputePolicy)
  const observation = policyOf(disputePolicy).assisted ? executionCard(check, tests) : null
  const cards = packet(goal, evidence, observation ? { ...check, text: observation } : check, tests, direction),
    ids = Object.keys(cards)
  // Reviewers need the entire plan or runnable source, including the middle.
  if (proposal?.collective || proposal?.pilotSource) cards.E2 = evidence
  const voters = independent ? actors.filter(a => a.id !== maker.id) : actors
  if (!voters.length) throw Error('No independent reviewers available')
  const q = event('Voting', question, {
    question,
    expected: voters.length,
    maker: maker.id,
    ...(resolutionOf ? { resolutionOf, proposalId } : {}),
    proposal,
    protocol,
    cards,
    check,
    tests,
    submission
  })
  const round = new AbortController()
  const base = { decision: q.id, question }
  const source = Object.entries(cards)
    .map(([id, text]) => id + ' ' + text)
    .join('\n')
  const shortBallot = policy === 'consensus'
  const rule = policyOf(disputePolicy)
  const reasoned = !!rule.reasoned
  async function phase(stage, claims = [], responses = []) {
    const discussion = stage === 'discussion',
      first = stage === 'initial'
    const canChallenge = first && !!examine
    const schema = format(ids, discussion, tests, false, shortBallot, verified, executable, canChallenge, reasoned)
    const compactSchema = format(
      ids,
      discussion,
      tests,
      true,
      shortBallot,
      verified,
      executable,
      canChallenge,
      reasoned
    )
    const system =
      (rule.symmetric && stage === 'final'
        ? 'Independently check the anonymous arguments before voting. Give your assessment as the ballot reason. '
        : '') +
      prompts.system({
        consensus: shortBallot,
        rule,
        stage,
        meaning,
        executable,
        verified,
        resolution: !!resolutionOf,
        challenge: canChallenge,
        measured: !!observation
      })
    const jobs = voters.map(async (a, i) => {
      signal.throwIfAborted()
      const focus = (a.brief?.split('\n\n')[1] || a.brief || a.role).slice(0, 155)
      const claim = discussion ? claims[i % claims.length] : undefined
      const context = first
        ? ''
        : discussion
          ? '\nClaim to investigate: ' + claim
          : prompts.peerContext(rule) + digest([...new Set([...claims, ...responses])])
      const own = local?.get(a.id)
      const isolate = own ? '\nYour isolated E3 check: ' + compact(JSON.stringify(own), 360) : ''
      const prompt =
        'Focus: ' +
        focus +
        '\n' +
        source +
        isolate +
        context +
        '\nQuestion: ' +
        question +
        '\nUse an evidence ID from ' +
        ids.join(', ') +
        '.'
      if (first) event('Considering', question, { ...base, actor: a.id })
      let error = ''
      for (let attempt = 1; attempt <= 2; attempt++) {
        signal.throwIfAborted()
        let request
        try {
          const retry = attempt === 2
          request = await call(
            a,
            verified && discussion ? system + prompts.quoteEvidence : system,
            prompt + error + (retry ? prompts.retry : ''),
            retry ? compactSchema : schema,
            round.signal,
            stage
          )
        } catch (err) {
          signal.throwIfAborted()
          if (!resolutionOf || err.code === 'RECOVERY_MISMATCH') throw err
          return null
        }
        const { raw, model, truncated } = request
        const meta = { ...base, actor: a.id, stage, model, attempt, raw, truncated, claim }
        let result
        try {
          if (truncated) throw Error('Message exceeded its length limit.')
          result = classify(raw, cards, tests, discussion, submission, shortBallot, disputePolicy, executable)
        } catch (e) {
          error = '\nInvalid format. ' + (e instanceof SyntaxError ? 'Return a complete JSON object.' : e.message)
          const invalid = event('Invalid review', error.trim(), meta)
          if (attempt === 2) {
            if (resolutionOf) return null
            if (retryReview?.(invalid.id)) {
              attempt = 0
              continue
            }
            throw Object.assign(Error('Invalid ' + stage + ' response from A' + a.id + '. No vote inferred.'), {
              invalidReview: invalid.id
            })
          }
          continue
        }
        round.signal.throwIfAborted()
        signal.throwIfAborted()
        const row = { actor: a.id, model, ...result }
        event(
          discussion ? 'Assessment' : first ? 'Initial ballot' : 'Ballot',
          discussion
            ? result.reason
            : result.nonblocking
              ? 'Advisory · ' + result.disposition + ' · ' + result.reason
              : result.originalVote + ' ' + (message(result) || result.evidence),
          { ...meta, ...result }
        )
        return row
      }
    })
    try {
      return await Promise.all(jobs)
    } catch (err) {
      round.abort()
      await Promise.allSettled(jobs)
      throw err
    }
  }
  function incomplete() {
    event('Resolution unavailable', 'The resolution vote is incomplete. No vote was inferred.', {
      ...base,
      sourceDecision: resolutionOf
    })
    return { id: q.id, accepted: false, unavailable: true, comments: [] }
  }
  // Keep exploratory QA isolated from the first private ballot. Join both jobs before a decision.
  const [qa, first] = await Promise.allSettled([probe?.(q.id), phase('initial')])
  if (first.status === 'rejected') throw first.reason
  if (qa.status === 'rejected') throw qa.reason
  const initial = first.value
  if (initial.includes(null)) return incomplete()
  const challenge =
    examine && initial.some(b => b.challenge) ? await examine({ ballots: initial, decision: q.id }) : undefined
  const review = reviewReason(policy, initial, { check, tests, resolutionOf, disputePolicy, executable, challenge })
  let ballots = initial
  if (review) {
    const claims = verified
      ? reviewClaims(initial, cards, disputePolicy)
      : mix(shortBallot ? initial.filter(b => b.originalVote === 'NO' || b.kind === 'clarify') : initial)
    if (!claims.length) throw Error('No claims available for discussion')
    event('Discussion', 'Checking anonymous arguments', {
      ...base,
      claims,
      ...(policy !== 'full' ? { review } : {})
    })
    const assessments = rule.symmetric ? [] : await phase('discussion', claims)
    if (assessments.includes(null)) return incomplete()
    const responses = rule.symmetric
      ? qa.value
        ? [qa.value]
        : []
      : verified
        ? verifiedClaims(assessments, cards, true)
        : mix(assessments)
    event('Final voting', 'Final private vote', { ...base, responses })
    ballots = await phase('final', claims, responses)
    if (ballots.includes(null)) return incomplete()
  }
  const comparison = compare(
    initial,
    ballots,
    challenge ? { passed: false } : check,
    protocol,
    disputePolicy,
    challenge
  )
  const { blocked } = comparison
  let accepted = comparison.accepted,
    resolution
  const outcome = ballotRule(policy, ballots, disputePolicy)
  if (challenge || (rule.symmetric && blocked)) accepted = false
  else if (resolutionOf || (shortBallot && !outcome.disputed)) accepted = outcome.ratified && !blocked
  else if (outcome.disputed) {
    resolution = await disputes.resolve({
      consensus: shortBallot,
      verified: verifiedDispute(disputePolicy),
      actors,
      maker,
      question,
      cards,
      check,
      event,
      signal,
      call,
      decision: q.id,
      ballots,
      clean: anonymous,
      digest,
      askOperator,
      holdVote: async (plan, proposalId) => {
        const action =
          plan.action === 'proceed' ? 'proceed with the unchanged submission' : 'return the submission for revision'
        const result = await deliberate({
          actors,
          policy,
          disputePolicy,
          executable,
          goal,
          event,
          call,
          signal,
          direction,
          question: 'Adopt the orchestrator’s proposal to ' + action + '?',
          maker: { id: 0 },
          evidence:
            'Proposed action: ' +
            action +
            '. ' +
            plan.reason +
            '\nOriginal question: ' +
            question +
            '\nOriginal item: ' +
            cards.E2,
          meaning:
            'Only vote YES for explicit agreement with the proposed action. Evaluate the proposal against the original objective.',
          // A resolution concerns the proposed action, so do not apply the original pass/fail gate to it.
          ...(observation ? { check: { kind: 'observation', text: cards.E3 }, tests } : {}),
          submission: plan.reason,
          resolutionOf: q.id,
          proposalId
        })
        if (result.comments.length)
          event('Feedback delivered', result.comments.map(c => anonymous(c.text)).join('\n'), {
            actor: 0,
            to: 0,
            sourceDecision: result.id
          })
        return result
      }
    })
    accepted = resolution.action === 'proceed' && !blocked
  }
  const comments = ballots
    .filter(b => isRejection(b, disputePolicy))
    .map(b => ({ from: b.actor, to: maker.id, text: message(b) }))
  const notes = ballots
    .filter(
      b => (b.nonblocking && (!reasoned || b.actor !== challenge?.actor)) || ['clarify', 'suggest'].includes(b.kind)
    )
    .map(b => ({
      kind: b.nonblocking ? 'unverified' : b.kind,
      to: maker.id,
      text: anonymous(reasoned ? message(b) : b.reason)
    }))
  const resultLabel = decisionLabel({ disputePolicy, accepted, comparison, ballots, resolution, review, challenge })
  event('Decision', resultLabel, {
    ...base,
    ...(challenge ? { challenge: challenge.id } : {}),
    ...(policy !== 'full' ? (review ? { review } : { singleRound: true }) : {}),
    yes: accepted,
    ballots,
    maker: maker.id,
    comments,
    notes,
    comparison,
    protocol,
    resolution,
    resolutionOf
  })
  return { id: q.id, accepted, comments, notes, comparison, resolution, challenge }
}
module.exports = {
  policyOf,
  verifiesClaims,
  verifiedDispute,
  advisoryCount,
  consensusPolicy,
  verifiedConsensus,
  tally,
  ballotRule,
  isRejection,
  protocol,
  deliberate,
  reviewReason,
  parse,
  classify,
  compare,
  summary,
  message,
  anonymous,
  mix,
  verifiedClaims,
  reviewClaims,
  testCards,
  examples,
  packet,
  executionCard,
  submittedClauses
}
