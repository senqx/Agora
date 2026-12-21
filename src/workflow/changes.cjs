'use strict'
// Exclusive authorizations refer to immutable input. Workers never write to disk.
const { hash } = require('../browser/checks.cjs')
const { execFileSync } = require('node:child_process')
const storage = require('../storage/storage.cjs')
const fs = require('node:fs')
const path = require('node:path')
const check = (ok, message) => {
  if (!ok) throw Error(message)
}
const filename = name => /^[a-z][a-z0-9-]{0,72}\.(js|html|json|md)$/.test(name)
function reserve(file, source, requests) {
  check(filename(file) && requests.length, 'Missing or invalid target')
  const lines = source.split('\n'),
    base = hash(source)
  let last = 0
  return requests
    .slice()
    .sort((a, b) => a.start - b.start)
    .map(({ owner, start = 1, end = lines.length }) => {
      check(Number.isSafeInteger(owner) && owner > 0, 'Missing owner')
      check(
        Number.isInteger(start) && Number.isInteger(end) && start > last && end >= start && end <= lines.length,
        'Overlapping or invalid reservation'
      )
      last = end
      return Object.freeze({ file, base, owner, start, end })
    })
}
function permits(grant, file, source, actor, start, end) {
  check(grant.file === file && grant.owner === actor, 'File reserved for another task or owner')
  check(hash(source) === grant.base, 'Stale base. Read the current revision before editing.')
  check(start >= grant.start && end <= grant.end && start <= end, 'Edit outside reserved lines')
}
// One search anchor per hunk also supports files with a single minified line.
const editFormat = {
  type: 'json_schema',
  json_schema: {
    name: 'changes',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      required: ['edits'],
      properties: {
        edits: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['before', 'after'],
            properties: {
              before: { type: 'string', minLength: 1, maxLength: 2000 },
              after: { type: 'string', maxLength: 4000 }
            }
          }
        }
      }
    }
  }
}
// Line ranges address the original revision, never the result of an earlier hunk.
const lineFormat = structuredClone(editFormat)
lineFormat.json_schema.name = 'line_changes'
const item = lineFormat.json_schema.schema.properties.edits.items
item.required = ['start', 'end', 'after']
item.properties = {
  start: { type: 'integer', minimum: 1 },
  end: { type: 'integer', minimum: 1 },
  after: item.properties.after
}
const singleFormat = structuredClone(lineFormat)
singleFormat.json_schema.name = 'single_line_changes'
const singleItem = singleFormat.json_schema.schema.properties.edits.items
singleItem.required = ['line', 'after']
singleItem.properties = { line: item.properties.start, after: item.properties.after }
function applyLines(source, grant, actor, raw, single = false) {
  const lines = source.split('\n')
  const starts = [0]
  for (const line of lines) starts.push(starts.at(-1) + line.length + 1)
  return apply(source, grant, actor, raw, 'index.html', { lines, starts, single })
}
function apply(source, grant, actor, raw, file = 'index.html', numbered = null) {
  const { edits } = JSON.parse(
    raw
      .trim()
      .replace(/^\x60{3}(?:json)?\s*/i, '')
      .replace(/\s*\x60{3}$/, '')
  )
  check(Array.isArray(edits) && edits.length && edits.length <= 8, 'Supply one to eight edits')
  const spans = edits
    .map((edit, index) => {
      let { before, after } = edit
      let at
      if (numbered) {
        const start = numbered.single ? edit.line : edit.start,
          end = numbered.single ? edit.line : edit.end
        check(
          Number.isSafeInteger(start) &&
            Number.isSafeInteger(end) &&
            start >= 1 &&
            end >= start &&
            end <= numbered.lines.length,
          'Edit ' + (index + 1) + ' needs a valid inclusive line range.'
        )
        check(
          typeof after === 'string' && !/^\s*\d+\|/m.test(after),
          'Omit line number prefixes from replacement code.'
        )
        at = numbered.starts[start - 1]
        before = source.slice(at, numbered.starts[end] - 1)
        check(before.length <= 6000, 'Use a smaller range for edit ' + (index + 1))
      } else {
        at = source.indexOf(before)
        check(
          at >= 0 && at === source.lastIndexOf(before),
          'Each before string must match exactly once. Include a short unique neighbor.'
        )
      }
      check(
        typeof before === 'string' &&
          (numbered || before.length) &&
          (numbered || before.length <= 2000) &&
          typeof after === 'string' &&
          after.length <= 4000,
        'Invalid edit size'
      )
      const start = source.slice(0, at).split('\n').length
      const end = start + before.split('\n').length - 1
      permits(grant, file, source, actor, start, end)
      // Keep the original bytes for redundant context lines, including lost indentation.
      if (numbered && before.trim() === after.trim()) return null
      check(
        before.trim() !== after.trim() && !/<!doctype|<\/?html\b|^\s*\x60{3}/i.test(after),
        'Expected a local change, without a document wrapper'
      )
      return { at, start, end, before, after }
    })
    .filter(Boolean)
    .sort((a, b) => b.at - a.at)
  let previous = source.length,
    previousAt = -1,
    result = source,
    total = 0
  for (const { at, before, after } of spans) {
    check(at !== previousAt && at + before.length <= previous, 'Overlapping edits')
    previousAt = at
    previous = at
    total += before.length
    result = result.slice(0, at) + after + result.slice(at + before.length)
  }
  check(total <= source.length / 2 && total <= 6000, 'Edit is too broad. Use smaller anchors.')
  check(result !== source, 'Unchanged patch')
  return {
    html: result,
    edits: spans.map(({ start, end, before, after }) => ({ start, end, before, after, owner: actor }))
  }
}
function addScript(source, grant, actor, answer) {
  const code = answer
    .trim()
    .replace(/^\x60{3}(?:javascript|js)?\s*/i, '')
    .replace(/\s*\x60{3}$/, '')
  check(code && !/<\/?(?:script|html|body)\b/i.test(code), 'Only JavaScript statements may be appended.')
  const before = source.match(/<\/body>/i)?.[0]
  check(before, 'Missing script insertion point.')
  const after = '<script>\n' + code + '\n</script>\n' + before
  return apply(source, grant, actor, JSON.stringify({ edits: [{ before, after }] }))
}
function bounded(source, changes) {
  const lines = source.split('\n')
  let total = 0
  for (const { start, end, replacement } of changes) {
    const before = lines.slice(start - 1, end).join('\n')
    check(
      end - start < 40 && before.length <= 3200 && typeof replacement === 'string' && replacement.length <= 4800,
      'Range exceeds patch budget'
    )
    check(!/<!doctype|<\/?html\b/i.test(replacement), 'A patch may not replace a document')
    total += before.length
  }
  check(total <= source.length / 2, 'Too much source selected')
}
// Only the assembler may insert approved modules into the standalone document.
const block = m => '<script data-agora="' + m.file + '">\n' + m.source + '\n</script>'
function region(html, m) {
  const tag = block(m),
    index = html.indexOf(tag)
  check(index >= 0 && html.lastIndexOf(tag) === index, 'Missing or duplicated module ' + m.file)
  const start = html.slice(0, index).split('\n').length
  return { start, end: start + tag.split('\n').length - 1 }
}
function embed(html, modules) {
  if (!modules.length) return html
  const definitions = modules.map(block).join('\n')
  const at = html.search(/<script\b|<\/body>|<\/html>/i)
  return at < 0 ? html : html.slice(0, at) + definitions + '\n' + html.slice(at)
}
function validateModules(html, modules) {
  let page = html
  for (const m of modules) {
    check(
      page.includes(block(m)),
      'Reserved module ' + m.file + ' must stay identical. Route changes to A' + m.owner + '.'
    )
    region(page, m)
    page = page.replace(block(m), '')
  }
  // Plain text left by a broken patch is not evidence of a live call.
  const scripts = [...page.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]).join('\n')
  const roots = new Set(entryPoints(modules))
  for (const m of modules) {
    const call = new RegExp('\\b' + m.fn + '\\s*\\(')
    const shadow = new RegExp('\\b(?:function|const|let|var|class)\\s+' + m.fn + '\\b')
    check(
      !shadow.test(scripts),
      'Remove the duplicate declaration of ' + m.signature + '. Use its provided implementation without redeclaring it.'
    )
    check(!roots.has(m) || call.test(scripts), 'Call the supplied ' + m.signature + ' without redeclaring it.')
  }
}
// The repository is a local projection of reviewed files. No model text is a command,
// path, ref name, Git option, identity or script. The journal works without Git.
function repository(project, session) {
  check(
    Number.isSafeInteger(project) && project > 0 && Number.isSafeInteger(session) && session > 0,
    'Invalid project or session'
  )
  const dir = storage.dir('projects', String(project), 'history', 'changes.git')
  const env = { ...process.env }
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key]
  const nil = process.platform === 'win32' ? 'NUL' : '/dev/null'
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: nil, GIT_TERMINAL_PROMPT: '0' })
  const run = (args, input) =>
    execFileSync('git', ['--git-dir=' + dir, '-c', 'core.hooksPath=' + nil, '-c', 'gc.auto=0', ...args], {
      env,
      input,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    }).trim()
  const ref = 'refs/heads/work-' + session,
    main = 'refs/heads/main'
  const read = ref => run(['for-each-ref', '--format=%(objectname)', ref])
  try {
    if (!fs.existsSync(path.join(dir, 'HEAD')))
      run(['init', '--quiet', '--bare', '--template=', '--initial-branch=main', dir])
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
  let head = read(ref),
    approved = read(main)
  const zero = '0'.repeat(run(['rev-parse', '--show-object-format']) === 'sha256' ? 64 : 40)
  function commit(actor, files, subject, promote = false) {
    check(Number.isSafeInteger(actor) && actor >= 0, 'Invalid author')
    const entries = new Map()
    const parent = head || approved
    if (parent)
      for (const row of run(['ls-tree', parent]).split('\n')) {
        const [info, name] = row.split('\t')
        check(filename(name) && /^100644 blob [a-f0-9]+$/.test(info), 'Unexpected project tree')
        entries.set(name, info)
      }
    for (const [name, text] of Object.entries(files)) {
      check(filename(name) && typeof text === 'string', 'Invalid source file')
      entries.set(name, '100644 blob ' + run(['hash-object', '-w', '--stdin'], text))
    }
    const tree = run(['mktree'], [...entries].map(([name, info]) => info + '\t' + name + '\n').join(''))
    const author = 'A' + String(actor).padStart(2, '0')
    env.GIT_AUTHOR_NAME = env.GIT_COMMITTER_NAME = author
    env.GIT_AUTHOR_EMAIL = env.GIT_COMMITTER_EMAIL = author + '@agora.invalid'
    env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = new Date().toISOString()
    const oid = run(
      ['commit-tree', tree, ...(parent ? ['-p', parent] : [])],
      subject.replace(/[\r\n]/g, ' ').slice(0, 180) + '\n'
    )
    const updates = ['update ' + ref + ' ' + oid + ' ' + (head || zero)]
    if (promote) updates.push('update ' + main + ' ' + oid + ' ' + (approved || zero))
    run(['update-ref', '--stdin'], updates.join('\n') + '\n')
    head = oid
    if (promote) approved = oid
    return { oid, parent: parent || null, branch: promote ? 'main' : 'work-' + session }
  }
  return { commit }
}
// Modules that no other module imports.
function entryPoints(modules) {
  const internal = new Set(modules.flatMap(m => m.imports || []))
  return modules.filter(m => !internal.has(m.fn))
}
module.exports = {
  entryPoints,
  reserve,
  permits,
  editFormat,
  lineFormat,
  singleFormat,
  applyLines,
  apply,
  addScript,
  bounded,
  block,
  region,
  embed,
  validateModules,
  repository
}
