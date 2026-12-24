'use strict'
const fs = require('node:fs'),
  path = require('node:path')
const { root } = require('../paths.cjs')
const label = process.env.AGORA_REVIEW_LABEL
const enabled = /^(ollama-)?(gemma26|gemma31|qwen38)$/.test(label || '')
const custom = process.env.AGORA_REVIEW_DIR
const fixtures = custom || path.join(root, 'benchmarks/review/fixtures')
const folder = path.join(custom || path.join(root, 'runs/review'), enabled ? label : '')
function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (e) {
    if (e.code === 'ENOENT' || e instanceof SyntaxError) return null
    throw e
  }
}
function snapshot() {
  const blind = read(path.join(fixtures, 'blind.json')),
    key = read(path.join(fixtures, 'key.json'))
  if (!blind?.order?.length || !Array.isArray(blind.actors) || blind.actors.length < 2 || !key) return { offline: true }
  const load = name => read(path.join(folder, name + '.json'))
  const history = []
  const active = load('live')
  const now = Date.now()
  let total = 0,
    individual = 0,
    team = 0,
    solo = 0
  let completed = new Set(),
    model
  if (fs.existsSync(path.join(folder, 'requests.jsonl'))) {
    for (const line of fs.readFileSync(path.join(folder, 'requests.jsonl'), 'utf8').split('\n')) {
      if (!line) continue
      let row
      try {
        row = JSON.parse(line)
      } catch {
        continue
      }
      total++
      completed.add(row.id + '/' + row.actor)
      model = row.model
    }
  }
  for (const id of blind.order) {
    const { goal, source } = blind.cases.find(c => c.id === id)
    const t = load(id + '-team'),
      s = load(id + '-solo')
    const item = { id, goal, source }
    history.push(item)
    // Do not reveal a partial panel or a result written before the last ballot.
    const complete = (record, voters) =>
      ['YES', 'NO'].includes(record?.answer) &&
      Array.isArray(record.votes) &&
      record.votes.length === voters.length &&
      voters.every(a => record.votes.some(v => v.actor === a.id && ['YES', 'NO'].includes(v.originalVote)))
    if (!complete(t, blind.actors.slice(1)) || !complete(s, blind.actors.slice(0, 1))) {
      item.returned = blind.actors.filter(a => completed.has(id + '/' + a.id)).map(a => a.id)
      if (active?.id === id && active.active && now - active.at < 12000 && now >= active.at) {
        item.active = active.actor
        item.elapsed = Math.round((now - active.start) / 1000)
      }
      break
    }
    const truth = key[id].answer
    const votes = [...t.votes, ...s.votes].map(({ actor, originalVote, reason }) => ({
      actor,
      vote: originalVote,
      reason
    }))
    Object.assign(item, {
      truth,
      team: t.answer,
      solo: s.answer,
      votes,
      yes: t.yes,
      no: t.no,
      expected: key[id].expected,
      actual: key[id].actual
    })
    individual += t.votes.filter(v => v.originalVote === truth).length
    team += Number(t.answer === truth)
    solo += Number(s.answer === truth)
  }
  const count = history.filter(c => c.truth).length
  let state = count === blind.order.length ? 'Complete' : history.at(-1)?.active ? 'In flight' : 'No active request'
  if (state === 'No active request' && process.env.AGORA_REVIEW_LOG) {
    const line = fs.existsSync(process.env.AGORA_REVIEW_LOG)
      ? fs.readFileSync(process.env.AGORA_REVIEW_LOG, 'utf8').trim().split('\n').at(-1)
      : ''
    if (line.includes('Cooldown waiting for power')) state = 'Paused · waiting for power or resume'
    else if (line.includes('Cooldown')) state = 'Paused · cooling or low memory'
    else if (line.includes('starting ')) state = 'Starting model'
    else if (line.includes('failed')) state = 'Worker stopped'
  }
  return {
    state,
    label,
    model,
    history,
    count,
    total,
    size: blind.order.length,
    individual,
    solo,
    team,
    actors: blind.actors.map(({ id, role, brief }) => ({ id, role, brief }))
  }
}
module.exports = { enabled, snapshot }
