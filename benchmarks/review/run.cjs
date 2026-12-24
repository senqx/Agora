'use strict'
const path = require('node:path'),
  fs = require('node:fs')
const args = process.argv.slice(2)
const verify = args.length === 1 && args[0] === '--verify'
const [label, model, port] = verify ? ['verify', 'dry-run', '1'] : args
const ollama = label?.startsWith('ollama-')
if (
  !verify &&
  (args.length !== 3 ||
    !/^(ollama-)?(gemma26|gemma31|qwen38)$/.test(label) ||
    !model ||
    !/^\d{1,5}$/.test(port) ||
    +port < 1 ||
    +port > 65535)
) {
  console.error('Usage: node benchmarks/review/run.cjs --verify | LABEL MODEL PORT')
  process.exit(args[0] === '--help' ? 0 : 2)
}
const input = path.join(__dirname, 'fixtures')
const dir = path.resolve(__dirname, '../../runs/review', label) + path.sep
if (!verify) fs.mkdirSync(dir, { recursive: true })
const url = 'http://127.0.0.1:' + port
const begin = Date.now()
const token = process.env.AGORA_REVIEW_TOKEN || 'local'
const wait = ms => new Promise(r => setTimeout(r, ms))
const logname = dir + 'events.log'
function note(s) {
  if (verify) return
  console.log(s)
  fs.appendFileSync(logname, new Date().toISOString() + ' ' + s + '\n')
}
async function request(body) {
  const { messages, response_format, max_tokens } = JSON.parse(body)
  const native = {
    model,
    messages,
    format: response_format.json_schema.schema,
    options: { temperature: 0, num_ctx: 1280, num_predict: max_tokens, num_thread: 3 },
    think: false,
    keep_alive: '10m',
    stream: false
  }
  const payload = ollama ? JSON.stringify(native) : body
  const data = await new Promise((resolve, reject) => {
    const req = require('node:http').request(
      url + (ollama ? '/api/chat' : '/v1/chat/completions'),
      {
        method: 'POST',
        signal: AbortSignal.timeout(1200000),
        headers: {
          ...(ollama ? {} : { authorization: 'Bearer ' + token }),
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(payload)
        }
      },
      res => {
        let text = ''
        res.setEncoding('utf8')
        res
          .on('error', reject)
          .on('data', chunk => {
            text += chunk
          })
          .on('end', () => {
            if (res.statusCode !== 200) return reject(Error('HTTP ' + res.statusCode + ' ' + text.slice(0, 350)))
            try {
              resolve(JSON.parse(text))
            } catch (e) {
              reject(e)
            }
          })
      }
    )
    req.on('error', reject).end(payload)
  })
  if (ollama) {
    const status = await (await fetch(url + '/api/ps', { redirect: 'error', signal: AbortSignal.timeout(5000) })).json()
    const info = status.models.find(x => x.name === model || x.name === model + ':latest')
    if (!info?.size_vram) throw Error('No Ollama GPU placement')
    return {
      choices: [{ message: data.message, finish_reason: data.done_reason }],
      usage: { prompt_tokens: data.prompt_eval_count, completion_tokens: data.eval_count },
      timings: {
        gpu_bytes: info.size_vram,
        prompt_ms: data.prompt_eval_duration / 1e6,
        predicted_ms: data.eval_duration / 1e6,
        load_ms: data.load_duration / 1e6
      }
    }
  }
  return data
}
async function ready() {
  for (let i = 0; i < 200; i++) {
    try {
      const r = await fetch(url + (ollama ? '/api/tags' : '/v1/models'), {
        headers: ollama ? {} : { authorization: 'Bearer ' + token },
        redirect: 'error',
        signal: AbortSignal.timeout(2500)
      })
      if (r.ok) {
        const list = await r.json()
        if (
          ollama
            ? list.models.some(x => x.name === model || x.name === model + ':latest')
            : list.data.some(x => x.id === model)
        ) {
          note('ready after ' + (Date.now() - begin))
          return
        }
      }
    } catch {}
    await wait(1000)
  }
  throw Error('server unavailable')
}

const assert = require('node:assert/strict'),
  crypto = require('crypto')
const v = require('../../src/voting/voting.cjs')
const hash = s => crypto.createHash('sha256').update(s).digest('hex')

assert.equal(
  hash(fs.readFileSync(input + '/blind.json')),
  '7083e5dccf428feb9fd18e3cd94310ea4c401f36bb13ef9f1f4641ce1f79c9b1'
)
const { cases, actors, order } = require(input + '/blind.json')

const file = dir + 'requests.jsonl',
  saved = new Map()
if (!verify && fs.existsSync(file))
  for (const line of fs.readFileSync(file, 'utf8').trim().split('\n')) {
    if (!line) continue
    const row = JSON.parse(line)
    assert.equal(row.model, model, 'Different model already used for this label')
    saved.set(row.key, row)
  }
const finish = Error('first ballot recorded')
const policy = 'consensus-v6'
const verified = new Set()
async function run(id, arm) {
  const c = cases.find(x => x.id === id)
  const group = arm === 'solo' ? actors.slice(0, 1) : actors.slice(1)
  const votes = [],
    attempts = {},
    events = []
  const path = dir + id + '-' + arm + '.json'
  if (!verify && fs.existsSync(path)) {
    assert.equal(JSON.parse(fs.readFileSync(path, 'utf8')).model, model)
    return
  }
  const call = async (a, system, prompt, schema, signal, stage) => {
    assert.equal(stage, 'initial')
    const attempt = (attempts[a.id] = (attempts[a.id] || 0) + 1)
    const key = [id, arm, a.id, attempt].join('/')
    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt }
      ],
      temperature: 0,
      max_tokens: 430,
      chat_template_kwargs: { enable_thinking: false },
      response_format: schema
    })
    const digest = hash(body)
    if (attempt === 1)
      assert.equal(
        hash(JSON.stringify({ ...JSON.parse(body), model: 'Qwen3.5-9B' })),
        require(input + '/digests.json')[key]
      )
    if (saved.has(key)) {
      const row = saved.get(key)
      assert.equal(row.digest, digest)
      return row
    }
    if (verify) {
      verified.add(key)
      return {
        raw: JSON.stringify({ vote: 'YES', evidence: 'E1', reason: 'The listed calls return the required values.' })
      }
    }
    const start = Date.now()
    const data = await require('./track.cjs')(dir + 'live.json', { id, arm, actor: a.id, start }, () => request(body)),
      choice = data.choices[0]
    if (choice.message.reasoning_content || choice.message.thinking) throw Error('Thinking mode differs')
    if (typeof choice.message.content !== 'string') throw Error('No model message')
    const item = {
      key,
      arm,
      id,
      actor: a.id,
      model,
      attempt,
      digest,
      raw: choice.message.content,
      truncated: choice.finish_reason === 'length',
      usage: data.usage,
      timings: data.timings,
      start,
      ms: Date.now() - start
    }
    fs.appendFileSync(file, JSON.stringify(item) + '\n')
    saved.set(key, item)
    return item
  }
  // Deliberation can absorb a failed call as an incomplete ballot. Never score that arm.
  let transportError
  let running = 0
  const queue = []
  async function slot(...args) {
    if (running >= 1) await new Promise(r => queue.push(r))
    running++
    try {
      if (transportError) throw transportError
      return await call(...args)
    } catch (error) {
      transportError = error
      throw error
    } finally {
      running--
      queue.shift()?.()
    }
  }
  try {
    await v.deliberate({
      actors: group,
      maker: { id: 0 },
      policy: 'consensus',
      disputePolicy: policy,
      executable: true,
      goal: c.goal,
      evidence: c.source,
      check: null,
      question: 'Does the submitted function satisfy this requirement on all three inputs?',
      meaning:
        'YES if this case passes. NO if this case fails. Judge only the specified behavior. Other responsibilities are outside this review.',
      signal: new AbortController().signal,
      call: slot,
      event(type, text, data) {
        const e = { id: events.length + 1, ...data }
        events.push(e)
        if (type === 'Initial ballot') {
          votes.push(e)
          if (votes.length === group.length) throw finish
        }
        return e
      }
    })
  } catch (err) {
    if (err !== finish) throw err
  }
  if (transportError) throw transportError
  assert.equal(votes.length, group.length)
  const yes = votes.filter(x => x.originalVote === 'YES').length,
    no = votes.filter(x => x.originalVote === 'NO').length
  const answer = yes > group.length / 2 ? 'YES' : no > group.length / 2 ? 'NO' : 'UNCERTAIN'
  if (verify) return
  fs.writeFileSync(path + '.tmp', JSON.stringify({ model, id, arm, policy, yes, no, answer, votes }, null, 2), {
    flag: 'w'
  })
  fs.renameSync(path + '.tmp', path)
}
;(async () => {
  if (!verify) await ready()
  for (const [i, id] of order.entries()) {
    for (const arm of i % 2 ? ['team', 'solo'] : ['solo', 'team']) await run(id, arm)
    note('completed ' + (i + 1) + ' cases, ' + saved.size + ' calls')
  }
  if (verify) {
    assert.equal(verified.size, 512)
    console.log('Verified 512 initial prompts without inference.')
  }
})().catch(e => {
  if (verify) console.error(e.stack)
  else note(e.stack)
  process.exitCode = 1
})
