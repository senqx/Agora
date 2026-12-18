'use strict'

// Serve only explicitly configured models. Each request starts a fresh CLI session.
const { execFile } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')

const providers = new Map()
for (const cli of ['codex', 'claude']) {
  const ids = process.env['AGORA_' + cli.toUpperCase() + '_MODEL'] || ''
  for (const id of ids.split(',').map(value => value.trim()).filter(Boolean)) {
    if (providers.has(id)) throw Error('Duplicate model ID: ' + id)
    providers.set(id, cli)
  }
}
if (!providers.size) throw Error('Set AGORA_CODEX_MODEL or AGORA_CLAUDE_MODEL before starting the bridge.')
exports.acceptsSchema = true
exports.models = () => [...providers.keys()]

function parseReply(cli, stdout) {
  if (cli === 'codex') {
    const events = stdout.trim().split('\n').map(line => JSON.parse(line))
    const message = events.findLast(e => e.type === 'item.completed' && e.item?.type === 'agent_message')
    const usage = events.findLast(e => e.type === 'turn.completed')?.usage
    return { content: message?.item.text, usage }
  }
  const { result, usage } = JSON.parse(stdout)
  return {
    content: result,
    usage: usage && {
      prompt_tokens: usage.input_tokens + (usage.cache_creation_input_tokens || 0) + (usage.cache_read_input_tokens || 0),
      completion_tokens: usage.output_tokens
    }
  }
}

exports.chat = async ({ model, messages, response_format, max_tokens }, signal) => {
  const cli = providers.get(model)
  if (!cli) throw Error('Unknown model')
  const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'agora-cli-'))
  try {
    const args = cli === 'codex'
      ? ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only',
        '-c', 'features.shell_tool=false', '-c', 'model_reasoning_effort="low"', '--model', model, '-']
      : ['-p', '--output-format', 'json', '--no-session-persistence', '--tools', '', '--effort', 'low', '--model', model]
    // Compact ballots already specify all fields in the prompt. The CLI accepts text only.
    const schema = response_format?.json_schema?.name === 'compact_ballot' ? undefined : response_format?.json_schema?.schema
    const reasonLimit = schema?.properties?.reason?.maxLength
    const prompt = [
      'Respond to the following chat transcript as the assistant. Return only the requested answer. Use no tools.',
      JSON.stringify(messages),
      max_tokens ? 'Output token budget: ' + max_tokens : '',
      schema ? 'Output constraints (JSON Schema): ' + JSON.stringify(schema) : '',
      reasonLimit ? 'Keep reason under ' + Math.floor(reasonLimit * 0.75) + ' characters including spaces.' : '',
      response_format ? 'Answer with one JSON instance. Fill in the requested fields. Never echo the schema or use Markdown.' : ''
    ].join('\n')
    return await new Promise((resolve, reject) => {
      const child = execFile(cli, args, { cwd, signal, timeout: 300000, maxBuffer: 4000000 }, (error, stdout) => {
        if (error) reject(Error(cli + ' request failed'))
        else {
          try {
            resolve(parseReply(cli, stdout))
          } catch {
            reject(Error(cli + ' returned invalid JSON'))
          }
        }
      })
      child.stdin.on('error', () => child.kill())
      child.stdin.end(prompt)
    })
  } finally {
    await fs.rm(cwd, { recursive: true, force: true })
  }
}
