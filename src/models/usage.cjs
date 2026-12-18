'use strict'

const valid = n => Number.isSafeInteger(n) && n >= 0

function tokens(usage = {}) {
  const inputTokens = usage?.prompt_tokens ?? usage?.input_tokens
  const outputTokens = usage?.completion_tokens ?? usage?.output_tokens
  const totalTokens =
    usage?.total_tokens ?? (valid(inputTokens) && valid(outputTokens) ? inputTokens + outputTokens : undefined)
  return { inputTokens, outputTokens, totalTokens }
}

function report(requests = []) {
  const groups = { model: new Map(), activity: new Map() }
  const empty = () => ({ calls: 0, input: 0, output: 0, total: 0, missing: 0 })
  const summary = empty()
  function add(row, request) {
    row.calls++
    if (valid(request.inputTokens)) row.input += request.inputTokens
    if (valid(request.outputTokens)) row.output += request.outputTokens
    if (valid(request.totalTokens)) row.total += request.totalTokens
    else row.missing++
  }
  for (const request of requests) {
    add(summary, request)
    for (const [field, group] of Object.entries(groups)) {
      const key = request[field] || 'Unknown'
      if (!group.has(key)) group.set(key, empty())
      add(group.get(key), request)
    }
  }
  return { ...summary, models: Object.fromEntries(groups.model), activities: Object.fromEntries(groups.activity) }
}

module.exports = { tokens, report }
