'use strict'
// Version 0.1 kept workspace data beside agora.cjs. Move it into data/ once, before
// any command reads it. A service started from the old layout must stop first.
const fs = require('node:fs'),
  path = require('node:path')
const { root, data } = require('../paths.cjs')
const folders = ['projects', 'library', '.agora-models', 'Agora-artifacts']
const files = /^(?:Agora-.+\.json|agora\.(?:models|plugins)\.json|Tideglass-\d+\.html)$/
function serviceRunning(lockFile) {
  let pid
  try {
    pid = JSON.parse(fs.readFileSync(lockFile, 'utf8')).pid
  } catch {
    throw Error('Invalid .agora-runtime.lock. Check for an active service before removing the lock.')
  }
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return err.code !== 'ESRCH'
  }
}
function moveLegacyData() {
  fs.mkdirSync(data, { recursive: true })
  const legacy = fs.readdirSync(root).filter(name => folders.includes(name) || files.test(name))
  if (!legacy.length) return
  const lockFile = path.join(root, '.agora-runtime.lock')
  if (fs.existsSync(lockFile)) {
    if (serviceRunning(lockFile)) throw Error('Stop the running Agora service, then run this command again.')
    fs.unlinkSync(lockFile)
  }
  for (const name of legacy)
    if (fs.existsSync(path.join(data, name)))
      throw Error('Both ' + name + ' and data/' + name + ' exist. Keep one copy, then run this command again.')
  for (const name of legacy) fs.renameSync(path.join(root, name), path.join(data, name))
  console.log('Moved ' + legacy.length + ' workspace entries into data/.')
}
module.exports = { moveLegacyData }
