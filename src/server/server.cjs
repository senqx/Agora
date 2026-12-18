'use strict'
// Service entry point, started by `node agora.cjs serve`.
const http = require('node:http')
const pages = require('./pages.cjs')
const { reject } = require('./web.cjs')
const { reserveWorkspace } = require('./lock.cjs')
// Bind before touching persisted state. A duplicate launch must never "recover"
// another running session, even if a different port was requested.
const instance = require('node:crypto').randomUUID()
const port = require('../models/registry.cjs').dashboardPort(),
  host = '127.0.0.1:' + port
const service = http.createServer()
service.on('error', err => {
  console.error(
    err.code === 'EADDRINUSE'
      ? 'Port ' + port + ' is in use. Check http://' + host + '/ or choose another AGORA_PORT.'
      : err.message
  )
  process.exitCode = 1
})
service.listen(port, '127.0.0.1', () => {
  try {
    reserveWorkspace(port, instance)
    const hub = require('./hub.cjs').createHub({ host, instance, pages })
    const route = require('./routes.cjs').createRouter(hub)
    service.on('request', (req, res) => {
      route(req, res).catch(e => reject(res, e))
    })
    console.log('Agora Team Hub at http://' + host + '/')
  } catch (error) {
    console.error('Agora startup failed:', error.message)
    service.close()
    process.exit(1)
  }
})
