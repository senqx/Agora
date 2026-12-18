'use strict'
const models = [
  {
    id: 'qwen08',
    name: 'Qwen3.5-0.8B',
    repo: 'unsloth/Qwen3.5-0.8B-GGUF',
    file: 'Qwen3.5-0.8B-Q4_K_M.gguf',
    size: 532517120,
    hash: 'bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517',
    rev: '6ab461498e2023f6e3c1baea90a8f0fe38ab64d0'
  },
  {
    id: 'qwen2',
    name: 'Qwen3.5-2B',
    repo: 'unsloth/Qwen3.5-2B-GGUF',
    file: 'Qwen3.5-2B-Q4_K_M.gguf',
    size: 1280835840,
    hash: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223',
    rev: 'f6d5376be1edb4d416d56da11e5397a961aca8ae'
  },
  {
    id: 'coder15',
    name: 'Qwen2.5-Coder-1.5B-Instruct',
    repo: 'Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF',
    file: 'qwen2.5-coder-1.5b-instruct-q4_k_m.gguf',
    size: 1117320768,
    hash: 'cc324af070c2ecbfd324a30884d2f951a7ff756aba85cb811a6ec436933bb046',
    rev: 'f86cb2c1fa58255f8052cc32aeede1b7482d4361'
  },
  {
    id: 'gemma1',
    name: 'gemma-3-1b-it',
    repo: 'ggml-org/gemma-3-1b-it-GGUF',
    file: 'gemma-3-1b-it-Q4_K_M.gguf',
    size: 806058240,
    hash: '8ccc5cd1f1b3602548715ae25a66ed73fd5dc68a210412eea643eb20eb75a135',
    rev: 'f9c28bcd85737ffc5aef028638d3341d49869c27'
  }
]
const runtimes = {
  'win32-x64': {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-win-cpu-x64.zip',
    hash: '8faafd3b3c02daf102bfcfba21714a6299b1d71511fea34f28cf6c262e90dead',
    size: 27307322
  },
  'win32-arm64': {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-win-cpu-arm64.zip',
    hash: '9894bfa902cc1a5b773735b380eb80f76643c98ef4760b6200a26233ef5cc12d',
    size: 15245992
  },
  'linux-x64': {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-ubuntu-x64.tar.gz',
    hash: 'd7de277f65d7238fd8751d9e784e20a87e6db1b2c89204f0d042378ad310c805',
    size: 24341592
  },
  'linux-arm64': {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-ubuntu-arm64.tar.gz',
    hash: '4b7fc8c3cc08d5d9afbdc7036ad7e79e1dce1c2cfd4e0717d083b8bc7ca5a882',
    size: 19809353
  },
  'darwin-arm64': {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-macos-arm64.tar.gz',
    hash: '6c4d5ed3789979c6fc1849fea865f81e1bb3cc076eda7c2dfeb5b8a00e27f769',
    size: 17586324
  }
}
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto')
const { spawn, execFile } = require('node:child_process')
const run = require('node:util').promisify(execFile)
const root = path.join(require('../paths.cjs').data, '.agora-models')
const runtime = runtimes[process.platform + '-' + process.arch]
const registry = require('./registry.cjs')
const states = new Map(),
  children = new Map()
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const size = f => (fs.existsSync(f) ? fs.statSync(f).size : 0)
// On Windows a bare command name is looked up in the working directory before PATH.
// Use the copy that ships with the system so a file in the workspace cannot stand in for it.
function systemTool(name) {
  if (process.platform !== 'win32') return name
  const file = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', name + '.exe')
  return fs.existsSync(file) ? file : name
}
async function verify(f, spec) {
  if (size(f) !== spec.size) return false
  const hash = crypto.createHash('sha256')
  for await (const block of fs.createReadStream(f)) hash.update(block)
  return hash.digest('hex') === spec.hash
}
async function download(f, spec, progress) {
  if (await verify(f, spec)) return
  if (fs.existsSync(f)) throw Error('Cached file failed verification. Check the local model cache.')
  const part = f + '.part'
  progress.part = part
  if (size(part) > spec.size) throw Error('Invalid partial download.')
  for (let i = 0; i < 12 && size(part) < spec.size; i++) {
    const before = size(part)
    try {
      await run(
        systemTool('curl'),
        [
          '-q',
          '--proto',
          '=https',
          '--proto-redir',
          '=https',
          '--fail',
          '--silent',
          '--show-error',
          '--location',
          '--connect-timeout',
          '15',
          '--speed-limit',
          '1024',
          '--speed-time',
          '45',
          '--continue-at',
          '-',
          '--output',
          part,
          spec.url
        ],
        { windowsHide: true, timeout: 1800000 }
      )
    } catch (e) {
      if (e.code === 'ENOENT') throw Error('Install curl to download local models.')
      if (before === size(part) && i >= 2)
        throw Error('Download interrupted. Check access to GitHub and Hugging Face and retry.')
      await sleep(1000)
    }
  }
  if (size(part) < spec.size) throw Error('Partial download saved. Retry to resume.')
  if (!(await verify(part, spec))) {
    fs.renameSync(part, part + '.invalid-' + crypto.randomUUID())
    throw Error('Checksum mismatch. The file was not loaded.')
  }
  fs.renameSync(part, f)
  progress.part = null
}
async function executable(state) {
  if (process.env.AGORA_LLAMA_SERVER) {
    const f = process.env.AGORA_LLAMA_SERVER
    if (!path.isAbsolute(f) || !fs.statSync(f).isFile()) throw Error('Set AGORA_LLAMA_SERVER to a local executable.')
    return f
  }
  if (!runtime) throw Error('Provide AGORA_LLAMA_SERVER for this platform or connect another provider.')
  const file = path.join(root, path.basename(runtime.url))
  state.phase = 'Downloading runtime'
  await download(file, runtime, state)
  const dir = fs.mkdtempSync(path.join(root, 'bin-'))
  state.dir = dir
  await run(systemTool('tar'), ['-xf', file, '-C', dir], { windowsHide: true, timeout: 60000 }).catch(() => {
    throw Error('Could not unpack the verified runtime. Check tar.')
  })
  const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'
  const relative = fs.readdirSync(dir, { recursive: true }).find(f => path.basename(f) === name)
  if (!relative) throw Error('Runtime archive has no llama-server.')
  return path.join(dir, relative)
}
function list() {
  return models.map(m => {
    const s = states.get(m.id),
      loaded = children.has(m.id) && s?.phase === 'Ready'
    return {
      id: m.id,
      name: m.name,
      repo: m.repo,
      size: m.size,
      installed: size(path.join(root, m.file)) === m.size,
      loaded,
      phase: s?.phase,
      error: s?.error,
      progress: s?.part ? size(s.part) : 0,
      runtimeSize: process.env.AGORA_LLAMA_SERVER ? 0 : runtime?.size
    }
  })
}
let busy = false
function start(id) {
  const m = models.find(x => x.id === id)
  if (!m) throw Error('Unknown public model.')
  if (children.has(id)) return
  if (busy) throw Error('Another installation is running.')
  const state = { phase: 'Starting' }
  busy = true
  states.set(id, state)
  launch(m, state)
    .catch(e => {
      state.error =
        e.message.length > 190
          ? 'Could not start the local model. Check free space and runtime compatibility.'
          : e.message
      state.phase = 'Failed'
      children.get(id)?.stdin.end()
      if (!children.has(id) && state.dir) fs.rm(state.dir, { force: true, recursive: true }, () => {})
    })
    .finally(() => {
      busy = false
    })
}
async function launch(m, state) {
  const provider = 'agora_' + m.id,
    port = Number(process.env.AGORA_PUBLIC_PORT || 11920) + models.indexOf(m)
  const url = registry.local('http://127.0.0.1:' + port + '/v1')
  const portFree = await new Promise(resolve => {
    const probe = require('node:net').createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
  if (!portFree) throw Error('Port ' + port + ' is in use. Check the running provider before starting another.')
  const existing = registry.load().providers.find(p => p.name === provider)
  if (registry.auth(provider) || (existing && existing.url !== url))
    throw Error('Reserved local provider name is already in use.')
  fs.mkdirSync(root, { recursive: true })
  const exe = await executable(state)
  const weight = path.join(root, m.file)
  state.phase = 'Downloading model'
  await download(weight, { ...m, url: 'https://huggingface.co/' + m.repo + '/resolve/' + m.rev + '/' + m.file }, state)
  state.phase = 'Loading'
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^AGORA_/i.test(k)))
  const slots = Number(process.env.AGORA_PUBLIC_SLOTS || 2)
  if (!Number.isInteger(slots) || slots < 1 || slots > 8) throw Error('Set AGORA_PUBLIC_SLOTS from 1 to 8.')
  const args = [
    '-m',
    weight,
    '--host',
    '127.0.0.1',
    '--port',
    String(port),
    '--alias',
    m.name,
    '-np',
    String(slots),
    '-c',
    String(16384 * slots),
    '--no-webui',
    '--no-slots',
    '--reasoning',
    'off',
    '--no-repack',
    '-cram',
    '0',
    '--cache-prompt'
  ]
  // The guardian also tears down inference on an abrupt dashboard exit.
  const child = spawn(process.execPath, [__filename, '--guard', exe, ...args], {
    cwd: root,
    env: { ...env, AGORA_TEMP_RUNTIME: state.dir || '' },
    windowsHide: true,
    stdio: ['pipe', 'ignore', 'ignore']
  })
  children.set(m.id, child)
  let closed = false
  child.stdin.on('error', () => {})
  child.on('error', () => {
    closed = true
  })
  child.on('close', () => {
    closed = true
    children.delete(m.id)
    if (['Ready', 'Stopping'].includes(state.phase)) state.phase = 'Stopped'
    if (state.dir) fs.rm(state.dir, { force: true, recursive: true, maxRetries: 3 }, () => {})
  })
  for (let n = 0; n < 120; n++) {
    await sleep(1000)
    if (closed) break
    try {
      const res = await fetch(url + '/models', { redirect: 'error', signal: AbortSignal.timeout(1500) })
      if (!res.ok || !(await res.json()).data.some(x => x.id === m.name) || closed) continue
    } catch {
      continue
    }
    const cfg = registry.load(),
      p = cfg.providers.find(x => x.name === provider)
    if (p && p.url !== url) throw Error('Provider changed during installation.')
    if (!p) cfg.providers.push({ name: provider, url, managed: m.id })
    else if (p.managed === m.id) delete p.disabled
    if (!cfg.bindings.length) cfg.bindings.push({ provider, model: m.name, team: '*', target: '*' })
    registry.save(cfg)
    state.phase = 'Ready'
    return
  }
  throw Error('Model did not load. Check available RAM, runtime compatibility and port ' + port + '.')
}
function stop(id) {
  if (states.get(id)?.phase !== 'Ready') throw Error('Model is not running here.')
  const cfg = registry.load(),
    p = cfg.providers.find(p => p.managed === id)
  if (p) {
    p.disabled = true
    registry.save(cfg)
  }
  states.get(id).phase = 'Stopping'
  children.get(id)?.stdin.end()
}
function resume() {
  const ids = registry
    .load()
    .providers.filter(p => !p.disabled)
    .map(p => p.managed)
    .filter(id => models.some(m => m.id === id && size(path.join(root, m.file)) === m.size))
  return (async () => {
    for (const id of ids) {
      while (busy) await sleep(500)
      try {
        start(id)
      } catch {
        // A model that cannot start stays stopped. Models shows its state.
      }
    }
  })()
}
if (require.main === module && process.argv[2] === '--guard') {
  const server = spawn(process.argv[3], process.argv.slice(4), {
    cwd: path.dirname(process.argv[3]),
    windowsHide: true,
    stdio: 'ignore'
  })
  const stop = () => {
    if (server.exitCode === null) server.kill()
  }
  process.stdin.on('close', stop).on('end', stop).on('error', stop).resume()
  process.on('SIGTERM', stop).on('SIGINT', stop)
  server.on('error', () => process.exit(1))
  server.on('exit', code => {
    const dir = process.env.AGORA_TEMP_RUNTIME
    if (
      dir &&
      path.dirname(dir) === root &&
      /^bin-[a-zA-Z0-9]{6}$/.test(path.basename(dir)) &&
      process.argv[3].startsWith(dir + path.sep)
    ) {
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
      } catch {
        // Best effort. The next start retries the cleanup.
      }
    }
    process.exit(code ?? 1)
  })
}
module.exports = { list, start, stop, resume, verify }
