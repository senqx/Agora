'use strict'
// Reading one private ballot: the reply format, the vote and reason it states, and
// whether a NO cites material the voter was actually shown.
const ballotFormat = {
  type: 'json_schema',
  json_schema: {
    name: 'ballot',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['vote', 'reason', 'excerpt'],
      properties: {
        vote: { type: 'string', enum: ['YES', 'NO'] },
        reason: { type: 'string', minLength: 3, maxLength: 550 },
        excerpt: { type: 'string', maxLength: 80 }
      }
    }
  }
}
function applyEvidence(result, response, reviewData, goal) {
  if (result?.yes) return result
  let excerpt,
    explicitNo = false
  try {
    const raw = JSON.parse(response)
    explicitNo = raw?.vote === 'NO'
    if (typeof raw?.excerpt === 'string') excerpt = raw.excerpt.trim()
  } catch {
    explicitNo = /^(?:answer:\s*)?no\b/i.test(response.trim())
    excerpt = response.match(/\s*\|\s*excerpt:\s*(.+)$/i)?.[1].trim()
  }
  if (!result && !explicitNo) return
  const reason = result?.reason.replace(/\s*\|\s*excerpt:[\s\S]*$/i, '').trim()
  const fallback = code => ({
    yes: true,
    defaulted: true,
    originalVote: 'NO',
    defaultReason: code,
    reason:
      'No substantiated objection. ' +
      (code === 'missing_reason' ? 'Missing justification.' : 'No matching evidence in the review material.')
  })
  if (
    !reason ||
    reason.length < 3 ||
    /^(none|no reason|n\/a|reject|no comment|unsure|i disagree|not sure|bad|wrong)[.! ]*$/i.test(reason)
  )
    return fallback('missing_reason')
  if (
    !excerpt ||
    excerpt.length < 3 ||
    !/[\p{L}\p{N}]/u.test(excerpt) ||
    ![reviewData, goal].some(s => s.toLowerCase().includes(excerpt.toLowerCase()))
  )
    return fallback('unverified_excerpt')
  return { ...result, reason, excerpt }
}
function parseBallot(text) {
  const uncertainty =
    /^(?:i(?: am|'m)? )?(?:unsure|not sure|uncertain|cannot tell|do not know|don't know|no substantiated objection)[.! ]*$/i
  const fallback = { yes: true, reason: 'No substantiated objection. Voter expressed uncertainty.', defaulted: true }
  if (uncertainty.test(text.trim())) return fallback
  let vote, reason
  if (text.startsWith('{')) {
    let value
    try {
      value = JSON.parse(text)
    } catch {
      return
    }
    if (
      Object.keys(value).some(k => !['vote', 'reason', 'excerpt'].includes(k)) ||
      !['YES', 'NO'].includes(value.vote) ||
      typeof value.reason !== 'string'
    )
      return
    vote = value.vote
    reason = value.reason.trim()
  } else {
    const m = text.replaceAll('*', '').match(/^(?:answer:\s*)?(yes|no)\b[\s:.,—-]*(.+)$/is)
    if (!m) return
    vote = m[1].toUpperCase()
    reason = m[2].trim()
  }
  if (
    reason.length < 3 ||
    !/[\p{L}\p{N}]/u.test(reason) ||
    /^(?:yes|no|none|reject(?:ed)?|disagree|no reason|n\/a|no comment)[.! ]*$/i.test(reason)
  )
    return
  if (uncertainty.test(reason)) return fallback
  return { yes: vote === 'YES', reason: reason.slice(0, 550) }
}
const evaluateBallot = (response, evidence, goal) => applyEvidence(parseBallot(response), response, evidence, goal)
module.exports = { ballotFormat, parseBallot, applyEvidence, evaluateBallot }
