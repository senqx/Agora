'use strict'
const fs = require('node:fs'),
  crypto = require('node:crypto'),
  assert = require('node:assert/strict')
const voting = require('../voting/voting.cjs')
const disputes = require('../voting/disputes.cjs')
const storage = require('./storage.cjs')
const checks = require('../browser/checks.cjs')
const challenges = require('../browser/challenges.cjs')
// Replay one project journal and verify its ballots, decisions, test approvals and file hashes.
// Throws on the first inconsistency. Returns a summary of sessions, decisions and files.
function audit(id) {
  assert(Number.isSafeInteger(id) && id > 0, 'Run node agora.cjs audit PROJECT_ID')
  const journalFile = storage.journal(id)
  assert(fs.existsSync(journalFile), 'Project ' + id + ' has no journal in this installation.')
  const r = JSON.parse(fs.readFileSync(journalFile, 'utf8'))
  const sessionsById = new Map(r.sessions.map(s => [s.id, s]))
  const roster = new Set(r.actors.map(a => a.id))
  assert.equal(r.project, id)
  assert.equal(roster.size, r.actors.length)
  assert(
    !roster.has(0) &&
      roster.size > 0 &&
      (roster.size % 2 || r.sessions.every(s => voting.policyOf(s.disputePolicy).symmetric)),
    'Invalid voting roster'
  )
  const rounds = new Map(),
    files = [],
    sessions = [],
    issues = []
  const proofs = new Map(),
    approvedTests = new Map(),
    directions = new Map()
  const verifiedSessions = new Set(r.sessions.filter(s => s.testVerification === 'executable-v1').map(s => s.id))
  function verifyCandidate(entry) {
    const p = entry.proof
    assert.equal(checks.hash(entry.source), p.suiteHash, 'Test content changed')
    const submitted = r.events.find(
      e => e.session === entry.session && e.type === 'Submitted' && e.id < entry.id && e.version === entry.version
    )
    assert.equal(submitted?.digest, p.digest, 'Verification belongs to another build')
    const cases = checks.parse(entry.source)
    assert.equal(cases.length, p.cases.length)
    if (p.eligible) {
      assert(p.repetitions >= 3 && !p.issues.length, 'Missing test executions')
      for (const [i, t] of p.cases.entries()) {
        assert.equal(t.name, cases[i].name)
        if (t.productFailure) {
          assert(
            t.passes === 0 &&
              t.failures.length === p.repetitions &&
              (['reference', 'contract', 'operator'].includes(t.basis) ||
                (t.basis === 'reproduction' &&
                  new Set(t.failures).size === 1 &&
                  p.cases.some(c => c.passes === p.repetitions)))
          )
          // An operator-upheld failure needs the recorded decision that kept the test.
          if (t.basis === 'operator')
            assert(
              r.events.some(
                e =>
                  e.session === entry.session &&
                  e.id < entry.id &&
                  e.type === 'Direction applied' &&
                  e.ticket === entry.ticket &&
                  e.testKey === checks.caseKey(p.digest, cases[i].steps) &&
                  e.text === checks.keepTest
              ),
              'Missing operator decision for ' + t.name
            )
        }
        // A contract or frozen case passed its control when it was first approved.
        // It is not controlled again in a later batch.
        else
          assert(
            t.passes === p.repetitions && (t.control ? t.control.detected : t.basis === 'contract'),
            'Missing negative control'
          )
      }
      proofs.set(entry.id, entry)
    }
  }
  function verifyMessage(e, q, discussion = false) {
    assert(!e.truncated && !e.defaulted && e.raw && q.cards[e.evidence], 'Invalid private response')
    const parsed =
      q.protocol === voting.protocol
        ? voting.classify(
            e.raw,
            q.cards,
            q.tests,
            discussion,
            q.submission,
            q.policy === 'consensus',
            q.disputePolicy,
            q.executable
          )
        : voting.parse(e.raw, Object.keys(q.cards), discussion)
    if (q.protocol === voting.protocol) assert.equal(parsed.nonblocking, e.nonblocking)
    if (voting.verifiedConsensus(q.disputePolicy)) assert.equal(e.proof, parsed.proof, 'Unverified proof')
    if (q.executable) assert.deepEqual(e.challenge, parsed.challenge, 'Challenge differs from ballot')
    for (const [k, v] of Object.entries(parsed))
      assert.deepEqual(e[k], v, 'Response differs from raw message at event ' + e.id)
  }
  // Every operator direction answers one request and reaches its owner unchanged.
  function checkDirection(e) {
    if (e.kind === 'direction' && e.type === 'Waiting for input') {
      assert(e.actor === 0 && e.request === e.id && e.text.trim(), 'Invalid request for operator direction')
      directions.set(e.id, { question: e })
    }
    if (e.kind === 'direction' && e.type === 'Input received') {
      const item = directions.get(e.request)
      assert(
        item && !item.answer && item.question.session === e.session && e.actor === 0 && e.text.trim(),
        'Invalid or repeated operator reply'
      )
      item.answer = e.text
    }
    if (e.type === 'Direction applied') {
      const item = directions.get(e.request)
      assert(
        item?.answer &&
          item.question.session === e.session &&
          item.question.owner === e.to &&
          item.question.stage === e.stage &&
          item.question.ticket === e.ticket &&
          item.question.testKey === e.testKey &&
          item.answer === e.text &&
          e.actor === 0,
        'Direction differs from operator reply'
      )
      directions.delete(e.request)
    }
  }
  // A validated challenge reproduces three times and has two independent predictions.
  function checkChallenge(e) {
    const q = rounds.get(e.sourceDecision)
    assert(
      q?.executable &&
        !q.challenge &&
        q.phase === 'initial' &&
        q.initial.size === q.eligible.size &&
        q.session === e.session &&
        q.check?.kind === 'browser' &&
        q.check.passed &&
        q.check.digest === e.digest,
      'Unexpected challenge'
    )
    assert.equal(e.parentHash, approvedTests.get(e.session))
    assert.equal(e.parentHash, checks.hash(e.parentSuite))
    const report = q.initial.get(e.actor)?.challenge
    assert(report, 'Challenge needs an original report')
    const { test, extended, path } = challenges.candidate(
      report,
      e.parentSuite,
      [],
      [],
      sessionsById.get(e.session)?.interfaces
    )
    assert.deepEqual(e.test, test)
    assert.equal(checks.hash(extended), e.suiteHash)
    assert(
      e.samples.length === 3 &&
        e.samples.every(pair => challenges.reproduced(pair, test) && pair[0].error === e.samples[0][0].error),
      'Incomplete reproduction'
    )
    assert.equal(e.reviews.length, 2)
    assert.equal(new Set(e.reviews.map(x => x.actor)).size, 2)
    for (const review of e.reviews) {
      assert(
        roster.has(review.actor) &&
          review.actor !== q.maker &&
          !e.reporters.includes(review.actor) &&
          review.actor !== e.actor &&
          challenges.agrees(review.answer, test),
        'Invalid independent prediction'
      )
      const other = q.initial.get(review.actor)?.challenge
      if (other) {
        let submitted
        try {
          submitted = challenges.candidate(other, e.parentSuite, [], [], sessionsById.get(e.session)?.interfaces)
        } catch {
          // An invalid report cannot be the validated challenge.
        }
        assert.notEqual(submitted?.path, path, 'Duplicate reporter validated their own challenge')
      }
    }
    q.challenge = e
  }
  // Every executed suite was approved, by a vote, a verified challenge or a baseline.
  const guardBySession = new Map()
  function checkTests(e) {
    if (e.type === 'Repair checks') {
      const guard = guardBySession.get(e.session)
      assert(guard && guard.digest === e.baseDigest && guard.version === e.baseVersion, 'Wrong repair baseline')
      assert.equal(e.proof.suiteHash, guard.suiteHash)
      assert.equal(e.proof.digest, e.digest)
      const submitted = r.events.find(
        v => v.type === 'Submitted' && v.session === e.session && v.version === e.version && v.id < e.id
      )
      assert.equal(submitted?.digest, e.digest)
      assert.equal(submitted?.baseDigest, guard.digest)
      assert.deepEqual(
        checks.compareRepair(guard.baseline, e.proof),
        { comparison: e.comparison, passed: e.passed },
        'Incorrect repair verdict'
      )
    }
    if (e.type === 'Test verification') verifyCandidate(e)
    if (e.type === 'Tests approved' && verifiedSessions.has(e.session)) {
      // A resumed integration may reuse the previously approved regression suite.
      const inherited = r.events.some(
        v =>
          v.id < e.id &&
          v.suiteHash === e.suiteHash &&
          ((v.session === e.session && v.type === 'Baseline checks') ||
            (v.session !== e.session &&
              v.type === 'Tests approved' &&
              r.sessions.find(s => s.id === e.session)?.integrationFrom))
      )
      if (e.challenge) {
        const challenge = r.events[e.challenge - 1],
          q = rounds.get(challenge?.sourceDecision)
        assert(
          q?.challenge === challenge &&
            q.session === e.session &&
            q.accepted === false &&
            challenge.suiteHash === e.suiteHash &&
            challenge.parentHash === approvedTests.get(e.session) &&
            challenge.actor === e.actor,
          'Unapproved regression'
        )
      } else assert(e.authority || inherited, 'Missing test approval record')
      approvedTests.set(e.session, e.suiteHash)
    }
    if (['Testing', 'Test results'].includes(e.type) && verifiedSessions.has(e.session)) {
      assert(e.suiteHash && e.suiteHash === approvedTests.get(e.session), 'Execution differs from approved suite')
    }
    if (e.type === 'Tests approved' && e.authority) {
      const q = rounds.get(e.authority.question),
        proof = proofs.get(e.authority.verification)
      assert(
        q?.accepted && proof && q.session === e.session && q.check.verification === proof.id,
        'Missing approval for verified suite'
      )
      assert.equal(proof.proof.digest, e.authority.digest)
      assert.equal(proof.proof.suiteHash, e.suiteHash)
      if (e.repair) {
        const file = storage.safe(
          'projects',
          String(id),
          'artifacts',
          String(e.session),
          'repair-v' + e.version + '.json'
        )
        assert.equal(checks.hash(fs.readFileSync(file, 'utf8')), e.suiteHash, 'Repair checks changed')
        assert.equal(e.digest, proof.proof.digest)
        assert.equal(e.version, proof.version)
        assert(
          proof.proof.cases.some(c => c.basis === 'reproduction'),
          'Missing reproduced failure'
        )
        guardBySession.set(e.session, {
          digest: e.digest,
          version: e.version,
          suiteHash: e.suiteHash,
          baseline: proof.proof.cases.map(c => ({ name: c.name, passed: !c.productFailure }))
        })
      }
    }
  }
  // An incomplete resolution vote is recorded once and never counted.
  function markUnavailable(e) {
    const q = rounds.get(e.decision)
    assert(
      q?.resolutionOf === e.sourceDecision &&
        q?.resolutionOf &&
        q.session === e.session &&
        !q.unavailable &&
        !q.end &&
        q.voters.size < q.eligible.size,
      'Invalid incomplete resolution'
    )
    q.unavailable = true
  }
  // A dispute follows investigation, blocker, proposal and resolution in order.
  function checkDispute(e) {
    const q = rounds.get(e.sourceDecision)
    assert(
      q && !q.end && !q.resolutionOf && q.session === e.session && q.voters.size === q.eligible.size,
      'Invalid disputed decision'
    )
    const ballots = [...q.voters.values()]
    const verified = voting.verifiedDispute(q.disputePolicy)
    const consensus = q.policy === 'consensus'
    assert(voting.ballotRule(q.policy, ballots, q.disputePolicy).disputed, 'Dispute outside the margin')
    if (e.type === 'Disputed') {
      assert(!q.dispute && e.actor === 0 && roster.has(e.to) && e.to !== q.maker, 'Invalid independent reviewer')
      const sides = disputes.argumentsFor(ballots, voting.anonymous, consensus, verified)
      assert.deepEqual(e.supporting, sides.supporting)
      assert.deepEqual(e.opposing, sides.opposing)
      q.dispute = e
    } else {
      assert(q.dispute && !q.resolved, 'Invalid dispute sequence')
      if (e.type === 'Dispute investigation') {
        assert(!q.finding && e.actor === q.dispute.to && e.to === 0, 'Invalid investigation')
        if (verified && ballots.some(b => b.proof) && e.text !== 'The independent check was inconclusive.')
          assert(
            ballots.some(b => b.proof && voting.anonymous(b.proof) === e.text),
            'Missing investigator evidence'
          )
        q.finding = e
      } else if (e.type === 'Team blocker') {
        assert(
          q.finding && !q.blocker && e.actor === q.dispute.to && e.to === 0,
          'Blocker must reach orchestrator once'
        )
        q.blocker = e
      } else if (e.type === 'Resolution proposed') {
        assert(
          q.blocker && !q.plan && e.actor === 0 && ['revise', 'proceed'].includes(e.action),
          'Unexpected resolution'
        )
        if (verified && ballots.some(b => b.proof))
          assert(
            ballots.some(b => b.proof && voting.anonymous(b.proof) === e.text),
            'Missing resolution evidence'
          )
        q.plan = e
      } else {
        assert(e.actor === 0 && e.to === q.maker && ['proceed', 'revise'].includes(e.action))
        if (e.action === 'proceed')
          assert(q.check?.passed !== false && !ballots.some(b => !b.yes && b.proof), 'Cannot waive a verified blocker')
        if (e.source === 'checks') assert(q.check?.passed === false && e.action === 'revise' && !q.blocker)
        else if (e.source === 'evidence')
          assert(
            !consensus &&
              q.check?.passed === true &&
              q.finding?.action === 'confirmed' &&
              !q.blocker &&
              e.action === 'proceed'
          )
        else {
          assert(q.blocker && q.resolutionVote === e.resolutionVote, 'Invalid resolution vote link')
          const second = rounds.get(q.resolutionVote)
          if (e.source === 'team') assert(second?.accepted && e.action === q.plan.action && e.reason === q.plan.text)
          else {
            const direction = r.events.findLast(
              x =>
                x.id < e.id && x.id > q.blocker.id && x.type === 'Direction applied' && x.stage === 'Disputed decision'
            )
            assert(
              e.source === 'operator' &&
                direction &&
                direction.text === e.reason &&
                (!q.plan || second?.accepted === false || second?.unavailable),
              'Missing operator direction'
            )
            assert.equal(
              e.action,
              direction.text === disputes.proceed && !ballots.some(b => !b.yes && b.proof) ? 'proceed' : 'revise'
            )
          }
        }
        q.resolved = e
      }
    }
  }
  // A vote starts with the full roster. A resolution vote links to its dispute.
  function openRound(e) {
    if (e.resolutionOf) {
      const parent = rounds.get(e.resolutionOf)
      assert(
        parent?.plan &&
          parent.session === e.session &&
          parent.plan.id === e.proposalId &&
          !parent.resolutionVote &&
          !parent.resolved &&
          e.maker === 0,
        'Repeated or unlinked resolution vote'
      )
      assert(e.cards.E2.includes(parent.plan.text), 'Resolution text differs from proposal')
      parent.resolutionVote = e.id
    }
    if (voting.policyOf(sessionsById.get(e.session)?.disputePolicy).assisted) {
      const tests = e.tests || []
      if (e.resolutionOf) {
        const original = rounds.get(e.resolutionOf)
        if (voting.executionCard(original.check, original.tests || [])) {
          assert.equal(e.check?.kind, 'observation')
          assert.equal(e.check.text, original.cards.E3, 'Resolution changed the observed result')
          assert.deepEqual(tests, original.tests, 'Resolution changed executed tests')
        }
      }
      const observation = voting.executionCard(e.check, tests)
      const cards = voting.packet('', '', observation ? { text: observation } : e.check, tests)
      assert.equal(e.cards.E3, cards.E3, 'Execution evidence differs from its recorded check')
      assert.equal(e.cards.E4, cards.E4, 'Test evidence differs from its recorded cases')
    }
    if (e.check?.kind === 'suite') {
      const verified = proofs.get(e.check.verification)
      assert(
        verified && verified.session === e.session && verified.ticket === e.ticket,
        'Verification must precede the vote'
      )
      assert.equal(verified.proof.digest, e.check.digest)
      assert.equal(verified.proof.suiteHash, e.check.suiteHash)
      assert.deepEqual(
        e.tests.map(t => t.verification),
        verified.proof.cases,
        'Review evidence differs from verification'
      )
      assert.deepEqual(
        e.tests.map(({ name, steps }) => ({ name, steps })),
        JSON.parse(verified.source).map(({ name, steps }) => ({ name, steps }))
      )
    }
    // Scope questions may be followed by a sentence clarifying boundaries.
    assert(typeof e.question === 'string' && /\S\?(?:\s|$)/.test(e.question), 'Decision missing a question')
    const eligible = new Set(roster)
    const reviewed = sessionsById.get(e.session)
    if (reviewed?.authorPolicy === 'single-v1' || reviewed?.reviewPolicy === 'independent-v1') eligible.delete(e.maker)
    assert(eligible.size > 0)
    assert.equal(e.expected, eligible.size)
    assert.equal(e.protocol, sessionsById.get(e.session)?.votingProtocol, 'Protocol mismatch')
    rounds.set(e.id, {
      id: e.id,
      policy: sessionsById.get(e.session)?.votingPolicy,
      executable: sessionsById.get(e.session)?.evidencePolicy === 'executable-v1',
      disputePolicy: sessionsById.get(e.session)?.disputePolicy,
      resolutionOf: e.resolutionOf,
      session: e.session,
      question: e.question,
      voters: new Map(),
      maker: e.maker,
      start: e.time,
      protocol: e.protocol,
      check: e.check,
      cards: e.cards,
      tests: e.tests,
      submission: e.submission,
      eligible,
      phase: 'initial',
      initial: new Map(),
      discussion: new Set()
    })
  }
  // Each phase of a round receives one response per voter, in order.
  function checkDeliberation(e) {
    const q = rounds.get(e.decision)
    assert(
      [voting.protocol, 'deliberation-v1'].includes(q?.protocol) &&
        !q.end &&
        !q.unavailable &&
        q.session === e.session &&
        q.question === e.question,
      'Wrong deliberation'
    )
    if (e.type === 'Discussion') {
      assert(
        q.phase === 'initial' && q.initial.size === q.eligible.size && e.claims.length,
        'Missing initial responses or repeated discussion'
      )
      if (voting.verifiesClaims(q.disputePolicy))
        // Live voting uses Promise.all in roster order. The first duplicate claim supplies its evidence.
        assert.deepEqual(
          e.claims,
          voting.reviewClaims(
            [...q.eligible].map(id => q.initial.get(id)),
            q.cards,
            q.disputePolicy
          )
        )
      q.phase = 'discussion'
    } else if (e.type === 'Final voting') {
      assert(
        q.phase === 'discussion' &&
          q.discussion.size === (voting.policyOf(q.disputePolicy).symmetric ? 0 : q.eligible.size),
        'Incomplete or repeated exchange'
      )
      q.phase = 'final'
    } else {
      assert(q.eligible.has(e.actor) && q.phase === e.stage, 'Unexpected reviewer or phase')
      verifyMessage(e, q, e.type === 'Assessment')
      if (e.type === 'Initial ballot') {
        assert(q.phase === 'initial' && !q.initial.has(e.actor) && typeof e.yes === 'boolean')
        q.initial.set(e.actor, e)
      } else {
        assert(q.phase === 'discussion' && !q.discussion.has(e.actor) && e.yes === undefined)
        q.discussion.add(e.actor)
      }
    }
  }
  // The decision follows from the recorded ballots under the session rule.
  function closeRound(e) {
    const q = rounds.get(e.decision)
    assert(q && !q.end && !q.unavailable, 'Answer missing open question')
    assert.equal(q.session, e.session)
    assert.equal(q.question, e.question)
    if (e.type === 'Ballot') {
      assert(q.eligible.has(e.actor) && !q.voters.has(e.actor), 'Duplicate or unknown voter')
      assert.equal(typeof e.yes, 'boolean')
      if (!q.protocol) assert(e.reason?.trim())
      if (q.protocol) {
        assert(q.phase === 'final' && e.stage === 'final')
        verifyMessage(e, q)
      }
      q.voters.set(e.actor, e)
    } else {
      if (e.singleRound) {
        assert(
          q.protocol === voting.protocol &&
            q.phase === 'initial' &&
            q.initial.size === q.eligible.size &&
            !q.voters.size,
          'Invalid single round'
        )
        assert.equal(voting.reviewReason(q.policy, [...q.initial.values()], q), null, 'Required review skipped')
        q.voters = new Map(q.initial)
        q.phase = 'single'
      }
      assert.equal(q.voters.size, q.eligible.size)
      assert.equal(e.ballots.length, q.eligible.size)
      assert.equal(new Set(e.ballots.map(b => b.actor)).size, q.eligible.size)
      for (const b of e.ballots) assert.equal(q.voters.get(b.actor).yes, b.yes)
      q.yes = [...q.voters.values()].filter(x => x.yes).length
      if (q.protocol) {
        for (const b of e.ballots) {
          const response = q.voters.get(b.actor)
          for (const field of [
            'model',
            'reason',
            'correction',
            'evidence',
            'nonblocking',
            'originalVote',
            'kind',
            'required',
            'observed',
            'proof',
            'disposition'
          ])
            assert.equal(response[field], b[field])
        }
        assert.equal(e.challenge, q.challenge?.id)
        q.comparison = voting.compare(
          [...q.initial.values()],
          e.ballots,
          q.challenge ? { passed: false } : q.check,
          q.protocol,
          q.disputePolicy,
          q.challenge
        )
        assert.deepEqual(e.comparison, q.comparison)
        let expected = q.comparison.accepted
        assert.equal(e.resolutionOf, q.resolutionOf)
        const rule = voting.ballotRule(q.policy, e.ballots, q.disputePolicy)
        if (q.challenge || (voting.policyOf(q.disputePolicy).symmetric && q.comparison.blocked)) {
          assert(!e.resolution && !q.dispute)
          expected = false
        } else if (q.resolutionOf || (q.policy === 'consensus' && !rule.disputed))
          expected = rule.ratified && !q.comparison.blocked
        else if (q.dispute || (q.disputePolicy && rule.disputed)) {
          assert(q.resolved && e.resolution?.event === q.resolved.id, 'Dispute not resolved')
          for (const key of ['source', 'action', 'reason', 'resolutionVote', 'sourceDecision'])
            assert.equal(e.resolution[key], q.resolved[key])
          expected = q.resolved.action === 'proceed'
        } else assert(!e.resolution)
        assert.equal(expected, e.yes, 'Effective decision mismatch')
      } else assert.equal(e.yes, q.yes > q.eligible.size / 2, 'Majority mismatch')
      if (q.maker != null) {
        assert((q.maker === 0 || roster.has(q.maker)) && q.maker === e.maker, 'Mismatched author')
        assert.deepEqual(
          e.comments,
          e.ballots
            .filter(b => voting.isRejection(b, q.disputePolicy))
            .map(b => ({ from: b.actor, to: e.maker, text: q.protocol ? voting.message(b) : b.reason })),
          'Missing or misrouted rejection comment'
        )
        q.comments = e.comments.length
      }
      q.accepted = e.yes
      q.end = e.time
    }
  }
  // Feedback reaches the author once. Submitted and approved files match their hashes.
  const documents = new Map()
  function checkFiles(e) {
    if (e.type === 'Documentation approved') {
      const doc = fs.readFileSync(
        storage.safe('projects', String(id), 'artifacts', String(e.session), 'README.md'),
        'utf8'
      )
      const vote = [...rounds.values()].findLast(q => q.session === e.session && !q.resolutionOf)
      assert(
        vote?.accepted &&
          vote.maker === e.actor &&
          vote.cards.E2 === doc &&
          checks.hash(doc) === e.hash &&
          doc.endsWith('SHA-256 ' + e.digest + '\n'),
        'README differs from approved document'
      )
      documents.set(e.session, e)
    }
    if (e.type === 'Approved' && sessionsById.get(e.session)?.authorPolicy === 'single-v1') {
      const d = documents.get(e.session)
      assert(
        d && d.actor === e.documentAuthor && d.digest === e.digest && d.version === e.version,
        'Documentation missing for approved build'
      )
    }
    if (e.type === 'Feedback delivered') {
      const q = rounds.get(e.sourceDecision)
      assert(
        q?.end && q.session === e.session && q.comments > 0 && q.maker === e.to && !q.delivered && e.text.trim(),
        'Incorrect feedback delivery'
      )
      q.delivered = true
    }
    if (e.type === 'Submitted') {
      assert(Number.isInteger(e.session) && Number.isInteger(e.version))
      const content = fs.readFileSync(storage.artifact(id, e.session, e.version))
      assert.equal(crypto.createHash('sha256').update(content).digest('hex'), e.digest)
      files.push({ session: e.session, version: e.version, bytes: content.length, sha256: e.digest })
    }
    if (e.type === 'Approved')
      assert(files.some(f => f.session === e.session && f.version === e.version && f.sha256 === e.digest))
  }
  for (const [i, e] of r.events.entries()) {
    assert.equal(e.id, i + 1, 'Event sequence gap')
    assert(Number.isFinite(Date.parse(e.time)), 'Timestamp missing')
    checkDirection(e)
    if (e.type === 'Challenge validated') checkChallenge(e)
    checkTests(e)
    if (e.type === 'Resolution unavailable') markUnavailable(e)
    if (
      ['Disputed', 'Dispute investigation', 'Team blocker', 'Resolution proposed', 'Dispute resolved'].includes(e.type)
    )
      checkDispute(e)
    if (e.type === 'Voting') openRound(e)
    else if (['Initial ballot', 'Discussion', 'Assessment', 'Final voting'].includes(e.type)) checkDeliberation(e)
    else if (e.type === 'Ballot' || e.type === 'Decision') closeRound(e)
    checkFiles(e)
  }
  // Timing, ballots and decisions for one session.
  function reportSession(session) {
    const events = r.events.filter(e => e.session === session.id)
    const questions = [...rounds.values()].filter(q => q.session === session.id)
    const decisions = questions.filter(q => q.end)
    const phases = { voting: 0, writing: 0, sourceReview: 0, other: 0 }
    let phase = 'other',
      cursor = Date.parse(session.start)
    for (const e of events) {
      const t = Date.parse(e.time)
      phases[phase] += t - cursor
      cursor = t
      if (e.type === 'Voting') phase = 'voting'
      if (e.type === 'Working' || e.type === 'Repair') phase = 'writing'
      if (e.type === 'Submitted') phase = 'sourceReview'
      if (['Review', 'Decision'].includes(e.type)) phase = 'other'
    }
    if (session.end) phases[phase] += Date.parse(session.end) - cursor
    for (const q of questions.filter(q => !q.end))
      issues.push({
        session: session.id,
        question: q.id,
        received: q.voters.size,
        ...(q.protocol ? { phase: q.phase, initial: q.initial.size, assessments: q.discussion.size } : {})
      })
    sessions.push({
      session: session.id,
      start: session.start,
      end: session.end,
      seconds: session.end ? Math.round((Date.parse(session.end) - Date.parse(session.start)) / 1000) : null,
      model: session.model,
      events: events.length,
      ballots: questions.reduce((n, q) => n + q.voters.size, 0),
      formatRetries: events.filter(e => e.type === 'Format retry').length,
      last: events.at(-1)?.type,
      decisions: decisions.map(q => {
        const round = events.filter(e => e.decision === q.id)
        const dispatched = round.filter(e => e.type === 'Considering')
        const first = round.find(e => e.type === (q.phase === 'single' ? 'Initial ballot' : 'Ballot'))
        const counts =
          voting.policyOf(q.disputePolicy).rejects === 'no' || voting.verifiedConsensus(q.disputePolicy)
            ? voting.tally([...q.voters.values()])
            : null
        const unverified = voting.advisoryCount(q)
        const defaultApprovals = round.filter(e => e.type === 'Ballot' && e.yes && e.defaulted).length
        const complete = new Set(dispatched.map(e => e.actor)).size === q.eligible.size
        // An interruption can fall between a decision and its feedback. That also
        // holds when the operator later discarded the interruption.
        const cut =
          events.at(-1)?.type === 'Interrupted' ||
          (events.at(-1)?.type === 'Stopped' && events.at(-2)?.type === 'Interrupted')
        if (session.end && q.comments && !cut) assert(q.delivered, 'Feedback delivery missing')
        return {
          id: q.id,
          question: q.question,
          ...(q.phase === 'single' ? { singleRound: true } : {}),
          accepted: q.accepted,
          resolutionOf: q.resolutionOf,
          resolution: q.resolved && {
            source: q.resolved.source,
            action: q.resolved.action,
            vote: q.resolved.resolutionVote
          },
          comparison: q.comparison,
          author: q.maker,
          comments: q.comments,
          feedbackDelivered: q.delivered,
          yes: counts?.yes ?? q.yes,
          ...(voting.policyOf(q.disputePolicy).advisoryNoApproves
            ? { effectiveApprovals: q.comparison.effectiveApprovals, originalRejections: counts.no }
            : {}),
          explicitApprovals: counts?.yes ?? q.yes - defaultApprovals - (q.comparison?.raw?.finalUnsupported || 0),
          unverified,
          defaultApprovals,
          no: voting.verifiedConsensus(q.disputePolicy)
            ? counts.no - unverified
            : (counts?.no ?? q.eligible.size - q.yes),
          abstained: counts?.abstained ?? 0,
          seconds: Math.round((Date.parse(q.end) - Date.parse(q.start)) / 1000),
          dispatchMilliseconds: complete ? Date.parse(dispatched.at(-1).time) - Date.parse(dispatched[0].time) : null,
          allDispatchedBeforeFirstBallot: complete && dispatched.at(-1).id < first.id
        }
      })
    })
    Object.assign(sessions.at(-1), {
      discussion: voting.summary(events),
      phaseMilliseconds: phases,
      utilization: session.utilization,
      usage: session.usage,
      outputLimitWarnings: events.filter(
        e => e.type === 'Output limit' || (e.type === 'Draft retry' && /budget|incomplete draft/i.test(e.text))
      ).length
    })
  }
  for (const session of r.sessions) reportSession(session)
  return {
    project: id,
    team: r.team,
    status: r.status,
    running: r.running,
    voters: roster.size,
    completed: [...rounds.values()].filter(q => q.end).length,
    incomplete: issues,
    sessions,
    files
  }
}
module.exports = { audit }
if (require.main === module) {
  try {
    console.log(JSON.stringify(audit(Number(process.argv[2])), null, 2))
  } catch (e) {
    console.error(e.message)
    process.exitCode = 1
  }
}
