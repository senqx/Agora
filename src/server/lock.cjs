'use strict'
// One service per workspace. The lock also tells the CLI which instance it is talking to.
const fs = require('node:fs'),
  path = require('node:path')
const { data } = require('../paths.cjs')
function reserveWorkspace(port, instance) {
  fs.mkdirSync(data, { recursive: true })
  const filename = path.join(data, '.agora-runtime.lock')
  const owner = JSON.stringify({ pid: process.pid, port, instance })
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(filename, owner, { flag: 'wx', mode: 0o600 })
      process.once('exit', () => {
        try {
          if (fs.readFileSync(filename, 'utf8') === owner) fs.unlinkSync(filename)
        } catch (err) {
          if (err.code !== 'ENOENT') console.error('Cannot clear service lock:', err.message)
        }
      })
      // A signal ends the process without an exit event. Exit explicitly so the lock is released.
      for (const [signal, code] of [
        ['SIGINT', 130],
        ['SIGTERM', 143],
        ['SIGHUP', 129]
      ])
        process.once(signal, () => process.exit(code))
      return
    } catch (err) {
      if (err.code !== 'EEXIST') throw err
    }
    const current = JSON.parse(fs.readFileSync(filename, 'utf8'))
    if (!Number.isSafeInteger(current.pid) || current.pid <= 0)
      throw Error('Invalid .agora-runtime.lock. Check for an active service before removing the lock.')
    try {
      process.kill(current.pid, 0)
    } catch (err) {
      if (err.code !== 'ESRCH') throw err
      if (!attempt) {
        fs.unlinkSync(filename)
        continue
      }
    }
    throw Error('This workspace is already running at http://127.0.0.1:' + current.port + '/')
  }
}
module.exports = { reserveWorkspace }
