const fs = require('fs'),
  path = require('path'),
  crypto = require('crypto'),
  base = path.resolve(__dirname, '../../runs/review')
const keyfile = path.join(__dirname, 'fixtures/key.json')
const assert = require('node:assert/strict')
assert.equal(
  crypto.createHash('sha256').update(fs.readFileSync(keyfile)).digest('hex'),
  '0d9f8f0458d0810065493113057b1656057af0aa5a81969e6d32a05ef92bd4e8'
)
const key = require(keyfile),
  names = ['gemma26', 'qwen38', 'gemma31']
function stats(label) {
  const d = base + '/' + label
  const rows = []
  for (const [id, { answer: truth }] of Object.entries(key)) {
    const load = arm => {
      const f = d + '/' + id + '-' + arm + '.json'
      if (fs.existsSync(f)) return require(f)
    }
    const t = load('team'),
      s = load('solo')
    if (!s || !t) continue
    assert.equal(t.votes.length, 15)
    assert.equal(new Set(t.votes.map(v => v.actor)).size, 15)
    rows.push({
      id: +id,
      truth,
      solo: s.answer,
      team: t.answer,
      individual: t.votes.filter(x => x.originalVote === truth).length
    })
  }
  const req = fs.existsSync(d + '/requests.jsonl')
    ? fs
        .readFileSync(d + '/requests.jsonl', 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(JSON.parse)
    : []
  const sum = f => req.reduce((n, x) => n + (f(x) || 0), 0)
  const n = f => rows.filter(f).length
  return {
    label,
    cases: rows.length,
    solo: n(x => x.solo === x.truth),
    team: n(x => x.team === x.truth),
    faultyApproved: n(x => x.team === 'YES' && x.truth === 'NO'),
    correctRejected: n(x => x.team === 'NO' && x.truth === 'YES'),
    uncertain: n(x => x.team === 'UNCERTAIN'),
    corrected: n(x => x.solo !== x.truth && x.team === x.truth),
    lost: n(x => x.solo === x.truth && x.team !== x.truth),
    individual: rows.reduce((a, b) => a + b.individual, 0),
    calls: req.length,
    ms: sum(x => x.ms),
    wallMs: req.length ? req.at(-1).start + req.at(-1).ms - req[0].start : 0,
    tokens: sum(x => x.usage?.completion_tokens),
    rows
  }
}
fs.mkdirSync(base, { recursive: true })
const runs = names.map(stats)
const winner = runs
  .filter(x => x.cases === 32)
  .sort((a, b) => b.team - a.team || a.faultyApproved - b.faultyApproved || b.solo - a.solo || a.ms - b.ms)[0]
if (process.argv[2] === 'best') {
  if (runs.some(x => x.cases !== 32)) process.exit(2)
  console.log(winner.label)
} else {
  for (const name of names) if (fs.existsSync(base + '/ollama-' + name)) runs.push(stats('ollama-' + name))
  fs.writeFileSync(base + '/scores.json', JSON.stringify(runs, null, 2))
  console.table(runs.map(({ rows, ...r }) => r))
}
