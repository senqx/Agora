#!/usr/bin/env node
'use strict'
// Command-line entry point. Run `node agora.cjs help`. The implementation is in src/.
if (Number(process.versions.node.split('.')[0]) < 24) {
  console.error('Agora requires Node.js 24 or newer.')
  process.exit(1)
}
require('./src/cli/cli.cjs')
  .main(process.argv.slice(2))
  .catch(e => {
    console.error('Agora: ' + require('./src/cli/commands.cjs').line(e.cause?.code || e.message))
    process.exitCode = e.exitCode || 1
  })
