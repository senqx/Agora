'use strict'
// Shared fixtures for the suites.
const fs = require('node:fs'),
  path = require('node:path')
const repo = path.resolve(__dirname, '..')
// A throwaway installation with the same layout as a clone: modules in src/, data beside them.
// It is created inside the checkout (ignored by Git) and removed after the test.
function installation(t, modules = []) {
  const root = fs.mkdtempSync(path.join(repo, 'agora-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }))
  fs.mkdirSync(path.join(root, 'src'))
  for (const name of ['paths', ...modules])
    fs.copyFileSync(path.join(repo, 'src', name + '.cjs'), path.join(root, 'src', name + '.cjs'))
  // Injected browser code is loaded by path from several modules.
  fs.cpSync(path.join(repo, 'src', 'browser'), path.join(root, 'src', 'browser'), { recursive: true })
  return { root, load: name => require(path.join(root, 'src', name + '.cjs')) }
}
module.exports = { repo, installation }
