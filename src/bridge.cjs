'use strict'
// Run explicitly from a terminal. The web client cannot supply or load code.
const http = require('node:http'),
  path = require('node:path')
module.exports = async function bridge(file, portText = '11888') {
  const port = Number(portText)
  if (!file || !Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('bridge requires a trusted adapter path and a valid user port.')
  const plugin = require(path.resolve(file))
  if (typeof plugin.models !== 'function' || typeof plugin.chat !== 'function')
    throw Error('Adapter requires models() and chat(request, signal).')
  const host = '127.0.0.1:' + port
  http
    .createServer(async (req, res) => {
      function send(status, v) {
        res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(v))
      }
      if (req.headers.host !== host || req.headers.origin) return send(403, { error: 'Loopback service clients only' })
      const controller = new AbortController()
      res.on('close', () => controller.abort())
      try {
        if (req.url === '/v1/models' && req.method === 'GET') {
          const ids = await plugin.models()
          if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !id.trim()))
            throw Error('Invalid model list')
          return send(200, { data: ids.map(id => ({ id })), acceptsSchema: plugin.acceptsSchema === true })
        }
        if (req.url !== '/v1/chat/completions' || req.method !== 'POST') return send(404, { error: 'Unknown route' })
        if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'Expected JSON' })
        let body = ''
        req.setEncoding('utf8')
        for await (const s of req) {
          body += s
          if (body.length > 1000000) return send(413, { error: 'Payload too large' })
        }
        const x = JSON.parse(body)
        if (
          typeof x.model !== 'string' ||
          !Array.isArray(x.messages) ||
          !x.messages.length ||
          !(await plugin.models()).includes(x.model)
        )
          return send(400, { error: 'Invalid request' })
        const reply = await plugin.chat(x, controller.signal)
        const content = typeof reply === 'string' ? reply : reply?.content
        if (typeof content !== 'string' || !content.trim()) throw Error('Invalid content')
        send(200, {
          model: x.model,
          usage: reply?.usage,
          choices: [
            { index: 0, finish_reason: reply?.finish_reason || 'stop', message: { role: 'assistant', content } }
          ]
        })
      } catch {
        if (!res.headersSent) send(502, { error: 'Adapter failed' })
      }
    })
    .listen(port, '127.0.0.1', () => console.log('Adapter listening on http://' + host + '/v1'))
}
