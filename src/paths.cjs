'use strict'
// An installation is the folder that holds agora.cjs. Code lives in src/ and web/.
// Workspace data (teams, projects, library, model cache, runtime lock) lives in data/,
// so a copy of the folder is a complete, independent workspace.
const path = require('node:path')
const root = path.resolve(__dirname, '..')
module.exports = {
  root,
  data: path.join(root, 'data'),
  web: path.join(root, 'web'),
  tideglass: path.join(root, 'benchmarks', 'tideglass')
}
