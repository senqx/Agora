'use strict'
// Keep usage, argument counts and command help together. Only inspection commands
// accept --json. Help and validation never touch a running workspace.
const groups = {
  'Getting started': {
    doctor: ['', 'Check files, permissions, providers and browser support.'],
    serve: ['', 'Start the local service and Team Hub.'],
    models: ['', 'List model IDs from each provider.'],
    add: ['NAME URL', 'Register a local /v1 provider.'],
    bind: ['NAME MODEL [TEAM [TARGET]]', 'Set the default model or override a role or agent such as A01.'],
    unbind: ['[TEAM [TARGET]]', 'Remove one binding. With no arguments this clears the global default.'],
    remove: ['NAME', 'Remove an unused provider.'],
    bridge: ['ADAPTER [PORT]', 'Run a trusted local adapter.'],
    public: ['[start|stop ID]', 'List built-in models or manage a local model process.']
  },
  'Teams and projects': {
    teams: ['', 'List teams, states and voting seats.'],
    agents: ['TEAM', 'Show agent roles and assigned models.'],
    'team-new': ['FILE.json [--draft]', 'Create a team from roles and agent instructions.'],
    smoke: [
      'TEAM [ACTION [ARG [OPTION]]]',
      'Inspect readiness. Use suggest, stop, assign PROVIDER MODEL or run CASES.json [--distributed|--individual].'
    ],
    launch: ['TEAM [--reviewed]', 'Launch a configured team after review.'],
    projects: ['', 'List projects, states and team IDs.'],
    'project-new': ['TEAM NAME BRIEF CRITERIA', 'Create a project. Quote arguments containing spaces.'],
    chat: ['TEAM TEXT [PROJECT]', 'Message the orchestrator.'],
    apply: ['TEAM TOKEN [PROJECT]', 'Approve an orchestrator action.'],
    reject: ['TEAM TOKEN [PROJECT]', 'Decline an orchestrator action.'],
    answer: ['PROJECT REQUEST TEXT', 'Reply to a pending question. Use its request ID from status or watch.'],
    finish: ['PROJECT', 'Mark the project finished.'],
    archive: ['PROJECT', 'Archive the project.'],
    continue: ['PROJECT', 'Reopen the project.'],
    'delete-project': ['PROJECT NAME', 'Delete a project by confirming its exact name.']
  },
  'Work and review': {
    run: [
      'PROJECT [--distributed [OPTIONS]]',
      'Start work. With --distributed use --interfaces FILE.json or legacy [--resume] [--audit-grid]. For interrupted work use recover.',
      4
    ],
    status: ['PROJECT', 'Show progress, disputes and questions. Pipes receive the full JSON snapshot.'],
    watch: [
      'PROJECT',
      'Follow progress until the session ends. Ctrl+C only stops watching. --json prints one object per update.'
    ],
    disputes: [
      'PROJECT',
      'Show decisions resolved independently, by a team-approved orchestrator proposal, by you, or still pending.'
    ],
    pause: ['PROJECT', 'Pause in memory. Use resume in the same process.'],
    resume: ['PROJECT', 'Continue a paused session.'],
    stop: ['PROJECT', 'Cancel the session. Use suspend to keep a recoverable checkpoint.'],
    repair: ['PROJECT REPORT', 'Submit a quoted bug report.'],
    chain: ['PROJECT', 'Inspect the activity chain.'],
    history: ['PROJECT [KEY]', 'List or open archived activity.'],
    check: ['PROJECT [SESSION [VERSION]]', 'Rerun the approved tests locally.'],
    audit: ['PROJECT', 'Verify ballots, decisions and file hashes.']
  },
  'Recovery and transfer': {
    suspend: ['PROJECT', 'Save an interruption point and release the running session.'],
    recover: ['PROJECT', 'Verify and resume an interruption with the current team.'],
    export: [
      'PROJECT FILE.agora.json',
      'Save private activity, including ballots. Does not overwrite files or suspend the team. Alias: save-activity.'
    ],
    import: [
      'FILE.agora.json [--team NAME]',
      'Preview a trusted file. Add --team NAME to restore a separate team and project, then use recover. Alias: open-activity.'
    ]
  },
  'Team resources': {
    library: ['TEAM', 'List library items and assignments.'],
    publish: ['TEAM FILE [skill|note]', 'Publish a document or skill.'],
    'assign-skill': ['TEAM NAME TARGETS_JSON', 'Assign a skill to agents, groups or roles.'],
    plugins: ['TEAM [ID off|notify|chat]', 'Inspect or configure a communication plugin.']
  }
}
const commands = Object.assign(Object.create(null), ...Object.values(groups))
const canonical = name => (name === 'save-activity' ? 'export' : name === 'open-activity' ? 'import' : name)
const structured = new Set(['teams', 'projects', 'agents', 'models', 'status', 'watch', 'disputes'])
const line = text => String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
const usage = op => [op, commands[op][0], structured.has(op) ? '[--json]' : ''].filter(Boolean).join(' ')
function invalid(message) {
  throw Object.assign(Error(message), { exitCode: 2 })
}
function help(command) {
  const op = canonical(command)
  if (op) {
    if (!commands[op]) invalid('Unknown command "' + line(op) + '". Run node agora.cjs help.')
    return console.log('Usage: node agora.cjs ' + usage(op) + '\n\n' + commands[op][1])
  }
  console.log(
    'Agora · local agent workspace\nUsage: node agora.cjs COMMAND [ARGS]\n\nStart with doctor, then serve. Open another terminal in the same installation.'
  )
  for (const [group, entries] of Object.entries(groups)) {
    console.log('\n' + group)
    for (const name of Object.keys(entries)) console.log('  ' + usage(name))
  }
  console.log(
    '\nRun node agora.cjs help COMMAND or COMMAND --help for details.\nUse --version for the installed version. See docs/operator-guide.md.'
  )
}
function validate(op, values) {
  const [a, b, c, d] = values
  const [syntax, , max] = commands[op]
  const fields = syntax ? syntax.split(' ') : []
  const min = syntax.split('[')[0].trim().split(' ').filter(Boolean).length
  const fail = () => invalid('Invalid ' + op + ' options. Use node agora.cjs ' + usage(op))
  if (values.length < min || values.length > (max ?? fields.length)) fail()
  for (const [i, value] of values.entries()) {
    const key = fields[i]?.replace(/[[\]]/g, '')
    if (['PROJECT', 'TEAM', 'REQUEST', 'SESSION', 'VERSION'].includes(key)) {
      if (key === 'TEAM' && ['bind', 'unbind'].includes(op) && value === '*') continue
      if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(+value) || (key !== 'TEAM' && +value === 0)) fail()
    }
    if (!value.trim() || (value.startsWith('--') && !['run', 'team-new', 'launch', 'smoke', 'import'].includes(op)))
      fail()
  }
  if (op === 'launch' && b && b !== '--reviewed') fail()
  if (op === 'team-new' && b && b !== '--draft') fail()
  if (op === 'publish' && c && !['note', 'skill'].includes(c)) fail()
  if (op === 'plugins' && b && !['off', 'notify', 'chat'].includes(c)) fail()
  if (op === 'import' && b && (b !== '--team' || !c)) fail()
  if (
    op === 'smoke' &&
    b &&
    !(
      (b === 'run' && c && (!d || ['--distributed', '--individual'].includes(d))) ||
      (b === 'assign' && c && d) ||
      (['suggest', 'stop'].includes(b) && !c)
    )
  )
    fail()
  if (op === 'public' && a && (!['start', 'stop'].includes(a) || !b)) fail()
  if (
    op === 'run' &&
    b &&
    !(
      b === '--distributed' &&
      (!c ||
        (c === '--interfaces' && d) ||
        (c === '--resume' && (!d || d === '--audit-grid')) ||
        (c === '--audit-grid' && !d))
    )
  )
    fail()
}
function parse(argv) {
  const [name, ...values] = argv
  if (!name || ['help', '-h', '--help'].includes(name)) return help(values[0])
  if (['-V', '--version'].includes(name)) return console.log(require('../package.json').version)
  const op = canonical(name)
  if (!commands[op] || values.includes('--help') || values.includes('-h')) return help(op)
  const json = structured.has(op) && values.at(-1) === '--json'
  if (json) values.pop()
  validate(op, values)
  return { op, values, json }
}
module.exports = { parse, help, line }
