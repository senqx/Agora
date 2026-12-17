'use strict'
// Request validation and response helpers shared by the hub and every team engine.
function requireThat(ok, why = 'Invalid input') {
  if (!ok) throw Error(why)
}
// A refusal carries a message written for the operator. A filesystem error, a
// malformed body or a defect must not send paths or internals to the browser.
function failure(e) {
  if (e?.syscall || typeof e?.errno === 'number')
    return e.code === 'ENOENT' ? [404, 'Not found'] : [500, 'Storage error. Check the Agora terminal.']
  if (e instanceof SyntaxError) return [400, 'Malformed JSON']
  if (e instanceof TypeError || e instanceof RangeError) return [400, 'Invalid request']
  if (!(e instanceof Error) || e instanceof ReferenceError) return [500, 'Internal error. Check the Agora terminal.']
  return [400, e.message]
}
function reject(res, e) {
  const [status, error] = failure(e)
  if (status >= 500) console.error('Request failed:', e?.stack || e)
  if (res.headersSent || res.writableEnded) return res.destroy()
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  res.end(JSON.stringify({ error }))
}
// Pages use inline scripts and styles. The policy still confines requests, frames,
// forms and plugins to this origin, so injected markup cannot send data elsewhere.
const pagePolicy =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
const pageHeaders = html => ({
  'Content-Type': (html ? 'text/html' : 'application/json') + '; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  ...(html ? { 'Content-Security-Policy': pagePolicy } : {})
})
// Routes match the path. Only the Team Hub page reads its own query string.
function pathOf(req) {
  const at = req.url.indexOf('?')
  return at < 0 ? req.url : req.url.slice(0, at)
}
// Local panels send small JSON bodies. Refuse anything else before parsing.
async function readBody(req, limit = 4096) {
  requireThat(req.headers['content-type'] === 'application/json', 'Expected JSON')
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) {
    body += chunk
    requireThat(body.length <= limit, 'Message too large')
  }
  return JSON.parse(body)
}
module.exports = { requireThat, failure, reject, pagePolicy, pageHeaders, pathOf, readBody }
