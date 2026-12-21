'use strict'
// Keep usage, argument counts and command help together. Only inspection commands
// accept --json. Help and validation never touch a running workspace.
const groups = {
  'Getting started': {
    doctor: ['', 'Check files, permissions, providers and browser support.'],
    serve: ['', 'Start the local service and Team Hub.'],
    models: ['', 'List model IDs from each provider.'],
    add: ['NAME URL', 'Register a local /v1 provider.'],
    bind: [
      'NAME MODEL [TEAM [TARGET]]',
      'Set the global or team default. TARGET can be an exact role, an agent like A01, A00 for the orchestrator or Implementation for eligible distributed work.'
    ],
    unbind: [
      '[TEAM [TARGET]]',
      'Remove one binding. With no arguments this clears the global default. A team ID alone clears its default.'
    ],
    remove: ['NAME', 'Remove an unused provider.'],
    bridge: ['ADAPTER [PORT]', 'Run a trusted local adapter.'],
    public: ['[start|start-gpu|stop ID]', 'List built-in models or manage a local model process.']
  },
  'Teams and projects': {
    teams: ['', 'List teams, states and voting seats.'],
    agents: ['TEAM', 'Show agent roles and assigned models.'],
    'team-new': [
      'FILE.json [--draft]',
      'Create a team from roles and agent instructions. Use --draft to review it or run a smoke test before launch.'
    ],
    smoke: [
      'TEAM [ACTION [ARG [OPTION]]]',
      'Inspect team readiness. Use suggest, stop, assign PROVIDER MODEL or run CASES.json [--distributed|--individual]. Distributed mode shares evidence. Individual mode evaluates each agent separately.'
    ],
    launch: [
      'TEAM [--reviewed]',
      'Launch a configured team. Use --reviewed only to acknowledge a smoke result you have examined.'
    ],
    projects: ['', 'List projects, states and team IDs.'],
    'project-new': ['TEAM NAME BRIEF CRITERIA', 'Create a project. Quote arguments containing spaces.'],
    tests: [
      'PROJECT [FILE.json|--clear]',
      'Show the approved acceptance tests. FILE.json replaces them. --clear lets the orchestrator draft new ones for your approval in the next session. See docs/formats.md.'
    ],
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
      'Start work. Without options the task workflow runs. --distributed selects the legacy workflow with shared investigation. Add --interfaces FILE.json for component contracts, or --resume for legacy integration reuse and --audit-grid for the experimental grid task. Use recover to resume an interruption.',
      4
    ],
    status: ['PROJECT', 'Show progress, model requests, disputes and questions. Pipes receive the full JSON snapshot.'],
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
    stop: [
      'PROJECT',
      'Cancel the session. Use suspend to keep a recoverable checkpoint. On an interrupted project this discards the saved interruption.'
    ],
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
      'PROJECT FILE.agora.json [EVENT|latest]',
      'Save private activity, including ballots. Choose a saved event or latest for the last verified step. Existing files are protected.'
    ],
    import: [
      'FILE.agora.json [--team NAME]',
      'Preview a trusted file. Add --team NAME to restore a separate team and project, then use recover.'
    ]
  },
  'Team resources': {
    library: ['TEAM', 'List library items and assignments.'],
    publish: ['TEAM FILE [skill|note]', 'Publish a document or skill.'],
    'assign-skill': ['TEAM NAME TARGETS_JSON', 'Assign a skill to agents, groups or roles.'],
    plugins: ['TEAM [ID off|notify|chat|answer|control]', 'Inspect or configure a communication plugin.']
  }
}
const commands = Object.assign(Object.create(null), ...Object.values(groups))
const aliases = { 'save-activity': 'export', 'open-activity': 'import' }
const canonical = name => (Object.hasOwn(aliases, name) ? aliases[name] : name)
const structured = new Set(['teams', 'projects', 'agents', 'models', 'status', 'watch', 'disputes', 'tests'])
const line = text => String(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ')
const usage = op => [op, commands[op][0], structured.has(op) ? '[--json]' : ''].filter(Boolean).join(' ')
// Quoted prose from the user. It can begin with dashes and is never an option.
const prose = new Set(['TEXT', 'REPORT', 'BRIEF', 'CRITERIA'])
const fieldsOf = op => (commands[op][0] ? commands[op][0].split(' ').map(f => f.replace(/[[\]]/g, '')) : [])
function invalid(message) {
  throw Object.assign(Error(message), { exitCode: 2 })
}
function catalog() {
  return Object.entries(groups).flatMap(([group, entries]) =>
    Object.entries(entries).map(([name, [, description]]) => ({
      name,
      group,
      usage: usage(name),
      description,
      json: structured.has(name),
      aliases: Object.keys(aliases).filter(alias => aliases[alias] === name)
    }))
  )
}
function help(command, json = false) {
  const op = canonical(command)
  const items = catalog()
  if (op && !commands[op]) invalid('Unknown command "' + line(op) + '". Run node agora.cjs help.')
  const version = require('../../package.json').version
  if (json)
    return console.log(JSON.stringify({ version, commands: op ? items.filter(c => c.name === op) : items }, null, 2))
  if (op) {
    const item = items.find(x => x.name === op)
    console.log('Usage: node agora.cjs ' + item.usage + '\n\n' + item.description)
    if (item.aliases.length) console.log('Also available as ' + item.aliases.join(', ') + '.')
    if (item.json) console.log('Append --json for structured output.')
    return
  }
  console.log(
    'Agora ' +
      version +
      ' · local agent workspace\nUsage: node agora.cjs COMMAND [ARGS]\n\nStart with doctor, then serve. Open another terminal in the same installation.'
  )
  let section
  for (const item of items) {
    if (section !== item.group) {
      section = item.group
      console.log('\n' + section)
    }
    console.log('  ' + item.usage.padEnd(47) + '  ' + item.description.split('. ')[0].replace(/\.$/, ''))
  }
  console.log(
    '\nUse help COMMAND or COMMAND --help for details. Use --version or --help --json for tools.\nRead docs/user-guide.md for a walkthrough and docs/cli.md for the full reference.'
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
    if (prose.has(key)) {
      // The service accepts a project without acceptance criteria.
      if (!value.trim() && key !== 'CRITERIA') fail()
      continue
    }
    if (
      !value.trim() ||
      (value.startsWith('--') && !['run', 'team-new', 'launch', 'smoke', 'import', 'tests'].includes(op))
    )
      fail()
  }
  if (op === 'launch' && b && b !== '--reviewed') fail()
  if (op === 'team-new' && b && b !== '--draft') fail()
  if (op === 'tests' && b?.startsWith('--') && b !== '--clear') fail()
  if (op === 'publish' && c && !['note', 'skill'].includes(c)) fail()
  if (op === 'plugins' && b && !['off', 'notify', 'chat', 'answer', 'control'].includes(c)) fail()
  if (op === 'import' && b && (b !== '--team' || !c)) fail()
  if (op === 'export' && c && c !== 'latest' && (!/^[1-9]\d*$/.test(c) || !Number.isSafeInteger(+c))) fail()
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
  if (op === 'public' && a && (!['start', 'start-gpu', 'stop'].includes(a) || !b)) fail()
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
  if (!name || ['help', '-h', '--help'].includes(name)) {
    const json = values.at(-1) === '--json'
    if (json) values.pop()
    if (values.length > 1) invalid('Use node agora.cjs help [COMMAND] [--json].')
    return help(values[0], json)
  }
  if (['-V', '--version'].includes(name)) return console.log(require('../../package.json').version)
  const op = canonical(name)
  if (!commands[op]) return help(op, values.includes('--json'))
  const fields = fieldsOf(op)
  if (values.some((value, i) => ['--help', '-h'].includes(value) && !prose.has(fields[i])))
    return help(op, values.includes('--json'))
  const json = structured.has(op) && values.at(-1) === '--json'
  if (json) values.pop()
  validate(op, values)
  return { op, values, json }
}
module.exports = { parse, help, line, catalog }
