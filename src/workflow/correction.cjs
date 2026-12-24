'use strict'

// Maps use stable scenario identities. Missing or inconclusive results cannot prove a repair.
function checkCorrection(before, after, targets) {
  const required = [...targets]
  const unresolved = required.filter(id => before.get(id) !== false || after.get(id) !== true)
  const regressions = []
  for (const [id, passed] of before) {
    if (passed && after.get(id) !== true) regressions.push(id)
  }
  return { accepted: required.length > 0 && !unresolved.length && !regressions.length, unresolved, regressions }
}

// The diagnosis is advice. Only executable checks can promote the resulting edit.
const investigation = [
  'Investigate independently before proposing edits. Trace one concrete scenario from input through state to the failing observation.',
  'Give expected and observed values separately. Mark simulated observations as predictions.',
  'Identify the first divergent operation and cite an exact source fragment. Give a probe that could disprove the cause.',
  'If evidence is insufficient, say unknown. Never infer success from a plausible explanation.'
].join(' ')

function validateDiagnosis(value, html) {
  const result = {}
  for (const key of ['expected', 'observed', 'cause', 'source', 'probe']) {
    const text = value?.[key]
    if (typeof text !== 'string' || !text.trim() || text.length > 240) throw Error('Missing or oversized ' + key)
    result[key] = text.trim()
  }
  if (result.source !== 'unknown' && !html.includes(result.source))
    throw Error('Source fragment absent from this version')
  return result
}

module.exports = { checkCorrection, investigation, validateDiagnosis }
