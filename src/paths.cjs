'use strict'
// An installation is the folder that holds agora.cjs. Code lives in src/ and web/.
// Workspace data (teams, projects, library, model cache, runtime lock) stays in the installation root,
// so a copy of the folder is a complete, independent workspace.
const path = require('node:path')
const root = path.resolve(__dirname, '..')
module.exports = { root, web: path.join(root, 'web'), tideglass: path.join(root, 'benchmarks', 'tideglass') }
