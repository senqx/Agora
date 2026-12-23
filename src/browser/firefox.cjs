'use strict'
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { spawn } = require('node:child_process')
const { once } = require('node:events')

// Firefox has no --dump-dom. Only the parent can POST to this one-use loopback URL.
// Submitted pages stay in opaque sandboxed frames with the original deny-all policy.
module.exports = async function collectReport(exe, dir, doc, signal, chromeArgs) {
  signal?.throwIfAborted()
  const route = '/' + randomUUID()
  const prefs = {
    'browser.shell.checkDefaultBrowser': false,
    'browser.startup.blankWindow': false,
    'browser.startup.homepage': 'about:blank',
    'browser.startup.page': 0,
    'app.update.auto': false,
    'app.update.enabled': false,
    'browser.newtabpage.enabled': false,
    'browser.startup.firstrunSkipsHomepage': true,
    'browser.startup.homepage_override.mstone': 'ignore',
    'browser.aboutwelcome.enabled': false,
    'browser.tabs.warnOnClose': false,
    'network.proxy.type': 1,
    'network.proxy.http': '127.0.0.1',
    'network.proxy.http_port': 1,
    'network.proxy.ssl': '127.0.0.1',
    'network.proxy.ssl_port': 1,
    'network.proxy.no_proxies_on': '127.0.0.1',
    'network.dns.disablePrefetch': true,
    'network.prefetch-next': false,
    'media.peerconnection.enabled': false,
    'dom.w3c_touch_events.enabled': 1,
    'dom.allow_scripts_to_close_windows': true,
    'datareporting.policy.dataSubmissionEnabled': false
  }
  if (!chromeArgs)
    fs.writeFileSync(
      path.join(dir, 'user.js'),
      Object.entries(prefs)
        .map(([k, v]) => 'user_pref(' + JSON.stringify(k) + ',' + JSON.stringify(v) + ');')
        .join('\n')
    )
  const server = http.createServer()
  let child, closed, timeout
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    signal?.throwIfAborted()
    const host = '127.0.0.1:' + server.address().port
    const origin = 'http://' + host
    const report = Promise.withResolvers()
    server.on('request', (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (req.headers.host === host && req.url === route) {
        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(doc)
          return
        }
        if (
          req.method === 'POST' &&
          req.headers.origin === origin &&
          req.headers['content-type'] === 'application/json'
        ) {
          let body = ''
          req.setEncoding('utf8')
          req.on('data', chunk => {
            body += chunk
            if (body.length > 8000000) {
              req.destroy()
              report.reject(Error('Oversized browser evidence'))
            }
          })
          req.on('end', () => {
            try {
              const rows = JSON.parse(body)
              if (!Array.isArray(rows)) throw Error('Invalid browser report')
              res.writeHead(204).end()
              report.resolve(rows)
            } catch (error) {
              res.writeHead(400).end()
              report.reject(error)
            }
          })
          return
        }
      }
      res.writeHead(404).end()
    })
    const args = chromeArgs
      ? [...chromeArgs, '--proxy-bypass-list=<-loopback>;' + host, origin + route]
      : ['-headless', '-no-remote', '-profile', dir, origin + route]
    child = spawn(exe, args, {
      windowsHide: true,
      stdio: 'ignore'
    })
    closed = new Promise(resolve => child.once('close', resolve))
    child.once('error', report.reject)
    // A missing report goes through the same bounded retry as a missing frame.
    timeout = setTimeout(() => report.resolve([]), 45000)
    const abort = () => report.reject(signal.reason)
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const rows = await Promise.race([
        report.promise,
        closed.then(() => {
          throw Error('Browser exited early')
        })
      ])
      if (!chromeArgs)
        await Promise.race([closed, require('node:timers/promises').setTimeout(1500, null, { ref: false })])
      return rows
    } finally {
      signal?.removeEventListener('abort', abort)
    }
  } finally {
    clearTimeout(timeout)
    server.close()
    server.closeAllConnections()
    if (child?.pid && child.exitCode === null && child.signalCode === null) child.kill()
    await closed
  }
}
