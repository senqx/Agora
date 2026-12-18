'use strict'
// Shared fixtures for the suites.
const fs = require('node:fs'),
  path = require('node:path')
const repo = path.resolve(__dirname, '..')
// A throwaway installation with the same layout as a clone: modules in src/, data beside them.
// It is created inside the checkout (ignored by Git) and removed after the test.
// load('storage') finds src/storage/storage.cjs. Module file names are unique.
function installation(t) {
  const root = fs.mkdtempSync(path.join(repo, 'agora-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }))
  fs.cpSync(path.join(repo, 'src'), path.join(root, 'src'), { recursive: true })
  const modules = new Map(
    fs
      .readdirSync(path.join(root, 'src'), { recursive: true })
      .filter(file => file.endsWith('.cjs'))
      .map(file => [path.basename(file, '.cjs'), path.join(root, 'src', file)])
  )
  return { root, load: name => require(modules.get(path.basename(name))) }
}
module.exports = { repo, installation }
