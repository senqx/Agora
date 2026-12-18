'use strict'
// Requests to OpenAI-compatible model servers: one connection pool per endpoint, slot
// queues, streaming, deadlines, token usage and the fallback when a server rejects
// structured output. Recovery records every model response through `recording`.
const http = require('node:http')
const usage = require('./usage.cjs')
// Count scheduled runtime so a suspended host cannot expire every local call on wake.
function activeDeadline(ms) {
  const controller = new AbortController()
  let last = performance.now(),
    elapsed = 0
  const timer = setInterval(() => {
    const now = performance.now()
    elapsed += Math.min(now - last, 2000)
    last = now
    if (elapsed >= ms) controller.abort(new Error('Inference deadline exceeded'))
  }, 1000)
  timer.unref()
  return { signal: controller.signal, close: () => clearInterval(timer) }
}
// llama.cpp streams one JSON event per data line. Only keep the final answer,
// never forward partial votes or reasoning to the observer.
function completionStream(onToken) {
  let buffer = '',
    content = '',
    finish,
    usage,
    ended = false
  function read(line) {
    if (!line.startsWith('data:')) return
    const raw = line.slice(5).trim()
    if (raw === '[DONE]') {
      ended = true
      return
    }
    if (ended) throw Error('Unexpected model data after completion.')
    const event = JSON.parse(raw)
    if (event.error) throw Error('The model interrupted its response.')
    const choice = event.choices?.[0]
    const delta = choice?.delta
    if (delta?.content || delta?.reasoning_content || delta?.reasoning) onToken()
    if (typeof delta?.content === 'string') content += delta.content
    if (choice?.finish_reason) finish = choice.finish_reason
    if (event.usage) usage = event.usage
  }
  return {
    feed(chunk) {
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()
      for (const line of lines) read(line)
    },
    result() {
      if (buffer) read(buffer)
      if (!finish || !ended) throw Error('Incomplete streaming model response.')
      return { choices: [{ finish_reason: finish, message: { content } }], usage }
    }
  }
}
// Far above any real completion, including a long streamed reasoning trace.
const responseLimit = 32 * 2 ** 20
function exchange(url, token, body, signal, onToken) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      {
        method: body ? 'POST' : 'GET',
        signal,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }
      },
      res => {
        res.on('error', reject)
        if (res.statusCode !== 200) {
          res.resume()
          return reject(
            Object.assign(Error('Local endpoint returned HTTP ' + res.statusCode + ' for ' + url), {
              status: res.statusCode
            })
          )
        }
        const stream =
          onToken && /^text\/event-stream\b/i.test(res.headers['content-type'] || '') ? completionStream(onToken) : null
        let text = '',
          received = 0
        res.setEncoding('utf8')
        res.on('data', chunk => {
          // A faulty server must not fill memory. The limit counts everything received,
          // including streamed reasoning that is never kept.
          received += chunk.length
          if (received > responseLimit) {
            reject(Error('Response from ' + url + ' exceeds ' + responseLimit / 2 ** 20 + ' MB'))
            res.destroy()
          } else if (!stream) text += chunk
          else
            try {
              stream.feed(chunk)
            } catch {
              reject(Error('Invalid stream from ' + url))
              res.destroy()
            }
        })
        res.on('end', () => {
          try {
            resolve({ data: stream ? stream.result() : JSON.parse(text), server: res.headers.server })
          } catch (error) {
            reject(stream ? error : Error('Invalid JSON from ' + url))
          }
        })
      }
    )
    req.on('error', reject)
    req.end(body ? JSON.stringify(body) : undefined)
  })
}
function createModelClient({ session, actors, signal, gate, meter, recording, requests, auth, event }) {
  const pools = new Map()
  function request(current, path, body, cancel) {
    if (!recording || !body) return dispatch(current, path, body, cancel)
    return recording.effect('model', [current.actor, current.mode, body], async () => {
      const result = await dispatch(current, path, body, cancel)
      const choice = result.choices?.[0]
      return {
        choices: choice ? [{ finish_reason: choice.finish_reason, message: { content: choice.message?.content } }] : []
      }
    })
  }
  async function completeChat(current, body, cancel) {
    try {
      return await request(current, '/chat/completions', body, cancel)
    } catch (err) {
      if (!body.response_format || ![400, 422].includes(err.status)) throw err
      // The refusal may have another cause, such as an over-long prompt. Stop sending
      // schemas to this endpoint only once the same request succeeds without one.
      const format = body.response_format
      delete body.response_format
      try {
        const result = await request(current, '/chat/completions', body, cancel)
        pools.get(current.endpoint).structured = false
        return result
      } catch (retryError) {
        body.response_format = format
        throw retryError
      }
    }
  }
  async function dispatch(current, path, body, cancel) {
    if (gate) await gate.wait()
    if (!body) return send(current, path, body, cancel)
    // Transient provider activity is deliberately outside the deterministic
    // journal. A slot is a request limit, not evidence of token generation.
    const { actor, model, mode } = current
    const request = { actor, model, mode, state: 'Queued' }
    requests.add(request)
    try {
      return await send(current, path, body, cancel, request)
    } finally {
      requests.delete(request)
    }
  }
  async function send(current, path, body, cancel, live) {
    const { endpoint, provider, actor } = current,
      token = auth(provider)
    const pool = pools.get(endpoint)
    const start = Date.now()
    if (body) {
      if (pool.active >= pool.slots) {
        const slot = { actor, workType: current.mode === 'implementation' ? 'Implementation' : undefined }
        if (!cancel) event('Queued', 'Waiting for a model slot', slot)
        const leave = meter?.begin('queue')
        await new Promise(resolve => pool.waiters.push(resolve))
        leave?.()
        if (gate?.paused) {
          try {
            await gate.wait()
          } catch (err) {
            const next = pool.waiters.shift()
            if (next) next()
            else pool.active--
            throw err
          }
        }
        if (!cancel && !signal.aborted) event('Generating', 'Model slot acquired', slot)
      } else pool.active++
    }
    const done = body && meter?.begin('model', actor)
    let measurement
    const dispatched = Date.now()
    const ms = body ? Math.max(300000, body.max_tokens * 500, JSON.stringify(body.messages).length * 30) : 12000
    const deadline = activeDeadline(ms)
    const combined = AbortSignal.any([signal, ...(cancel ? [cancel] : []), deadline.signal])
    try {
      combined.throwIfAborted()
      if (live) {
        live.state = 'In flight'
        session.inference ??= []
        measurement = {
          actor,
          model: current.model,
          mode: current.mode,
          activity: current.activity,
          slots: pool.slots,
          queueMs: dispatched - start,
          structured: !!body.response_format,
          thinking: body.chat_template_kwargs?.enable_thinking === true
        }
        session.inference.push(measurement)
      }
      const streaming = !!live && pool.streaming
      const { data, server } = await exchange(
        endpoint + path,
        token,
        streaming ? { ...body, stream: true, stream_options: { include_usage: true } } : body,
        combined,
        streaming
          ? () => {
              live.state = 'Generating'
            }
          : undefined
      )
      if (!body && !pool) {
        const llama = server === 'llama.cpp' || data.data?.some(m => m.owned_by === 'llamacpp')
        let slots = Number(process.env.AGORA_MODEL_SLOTS)
        if (!Number.isSafeInteger(slots) || slots < 1) {
          slots = llama ? 4 : actors.length
          if (llama) {
            try {
              const props = await exchange(
                new URL('/props', endpoint),
                token,
                null,
                AbortSignal.any([signal, AbortSignal.timeout(3000)])
              )
              if (Number.isSafeInteger(props.data.total_slots) && props.data.total_slots > 0)
                slots = props.data.total_slots
            } catch {
              signal.throwIfAborted()
            }
          }
        }
        pools.set(endpoint, {
          slots,
          structured: llama || data.acceptsSchema === true,
          streaming: llama,
          active: 0,
          waiters: []
        })
      }
      if (live) Object.assign(measurement, usage.tokens(data.usage))
      return data
    } catch (err) {
      if (measurement) measurement.failed = true
      if (deadline.signal.aborted)
        throw Error(
          'A' +
            actor +
            ' timed out after ' +
            ms / 1000 +
            's at ' +
            endpoint +
            ' (queued ' +
            Math.round((dispatched - start) / 1000) +
            's before dispatch).'
        )
      if (err.code && !combined.aborted) throw Error('Local endpoint ' + endpoint + ' failed: ' + err.code)
      throw err
    } finally {
      if (measurement) measurement.requestMs = Date.now() - dispatched
      if (live) requests.delete(live)
      if (body) done?.()
      deadline.close()
      if (body) {
        const next = pool.waiters.shift()
        if (next) next()
        else pool.active--
      }
      if (gate?.paused) await gate.wait()
    }
  }
  // Every assigned model must exist on its provider before work starts.
  async function checkModels() {
    const seen = new Map()
    for (const spec of [
      ...session.assignments,
      ...(session.implementation ? [{ ...session.implementation, actor: 0 }] : [])
    ]) {
      if (!seen.has(spec.provider)) seen.set(spec.provider, await request(spec, '/models'))
      if (!seen.get(spec.provider).data?.some(m => m.id === spec.model))
        throw Error('Missing model ' + spec.model + ' on ' + spec.provider)
    }
  }
  return { pools, request, completeChat, checkModels }
}
module.exports = { createModelClient, completionStream, activeDeadline }
