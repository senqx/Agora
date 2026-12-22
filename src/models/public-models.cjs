'use strict'
// Stable offsets keep retired providers on their original ports.
const models = [
  {
    id: 'qwen38',
    title: 'Qwen3.8 27B',
    role: 'Orchestration',
    description: 'Plan work, route tasks and review code.',
    ram: 32,
    name: 'Qwen3.8-27B',
    offset: 6,
    repo: 'ggml-org/Qwen3.8-27B-GGUF',
    file: 'Qwen3.8-27B-Q4_K_M.gguf',
    size: 19403678976,
    hash: '53c76c79094c8f908c185c12a7b341454be014f18bf43f140c4589890657c8cb',
    rev: '04022f64f79dd60cc01a1916a0021683f6bf5a06'
  },
  {
    id: 'gemma26',
    title: 'Gemma 4 26B A4B',
    role: 'Development',
    description: 'Build a pilot with a smaller active model.',
    ram: 32,
    name: 'gemma-4-26B-A4B-it',
    offset: 7,
    repo: 'unsloth/gemma-4-26B-A4B-it-GGUF',
    file: 'gemma-4-26B-A4B-it-UD-Q4_K_M.gguf',
    size: 16947541728,
    hash: 'f2c28b3dc4776931ac6f879e11f203dec637ea0f14267a86ec8f6165f63f293f',
    rev: 'c099eb48e663fd284577b04978a94ffccb261841'
  },
  {
    id: 'gemma31',
    title: 'Gemma 4 31B',
    role: 'Development',
    description: 'Implement and repair complex changes.',
    ram: 32,
    name: 'gemma-4-31B-it',
    offset: 5,
    repo: 'unsloth/gemma-4-31B-it-GGUF',
    file: 'gemma-4-31B-it-Q4_K_M.gguf',
    size: 18323733440,
    hash: '38bd64c852c4b460434cc7162fa9bdcf242faf86502581a754cb72956bb17f84',
    rev: 'c1ac76e99d5513b141e8adde7288b85c3f9c32ec'
  },
  {
    id: 'r1qa7',
    title: 'DeepSeek-R1 7B',
    name: 'DeepSeek-R1-Distill-Qwen-7B',
    role: 'Testing',
    description: 'Propose focused test cases and reproduction steps.',
    ram: 16,
    optional: true,
    offset: 8,
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF',
    file: 'DeepSeek-R1-Distill-Qwen-7B-Q4_K_M.gguf',
    size: 4683073504,
    hash: '731ece8d06dc7eda6f6572997feb9ee1258db0784827e642909d9b565641937b',
    rev: '361004151d4f4f6b446dc5e6d46fbf4422a80d5f'
  },
  {
    id: 'r1qa32',
    title: 'DeepSeek-R1 32B',
    name: 'DeepSeek-R1-Distill-Qwen-32B',
    role: 'Testing',
    description: 'Investigate complex edge cases and disputed results.',
    ram: 32,
    optional: true,
    offset: 9,
    repo: 'bartowski/DeepSeek-R1-Distill-Qwen-32B-GGUF',
    file: 'DeepSeek-R1-Distill-Qwen-32B-Q4_K_M.gguf',
    size: 19851335840,
    hash: 'bed9b0f551f5b95bf9da5888a48f0f87c37ad6b72519c4cbd775f54ac0b9fc62',
    rev: '1dc8cf9ffa5dd333057ea1b09ccf4772d8726dec'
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
const vulkan = process.platform === 'win32' &&
  process.arch === 'x64' && {
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13304/llama-b13304-bin-win-vulkan-x64.zip',
    hash: 'd1921e88a33f0d43b6a81cfd2703cecb46fa418c3a126834a6bcf7314f21f1ef',
    size: 30533185
  }
function gpuAvailable() {
  return Boolean(vulkan || process.env.AGORA_LLAMA_SERVER || (process.platform === 'darwin' && runtime))
}
function offloadedLayers(line) {
  return Number(line.match(/\bload_tensors:\s+offloaded (\d+)\/\d+ layers to GPU\b/i)?.[1] || 0)
}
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
  if (progress.cacheOnly)
    throw Error(
      'Offline startup requires a local copy of ' + path.basename(f) + '. Provision it before starting Agora.'
    )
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
  const runtime = (state.gpu && vulkan) || runtimes[process.platform + '-' + process.arch]
  if (!runtime) throw Error('Provide AGORA_LLAMA_SERVER for this platform or connect another provider.')
  const file = path.join(root, path.basename(runtime.url))
  state.phase = state.cacheOnly ? 'Checking runtime' : 'Downloading runtime'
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
  const providers = registry.load().providers
  return models.map(m => {
    const s = states.get(m.id),
      loaded = children.has(m.id) && s?.phase === 'Ready'
    const gpu = s?.gpu ?? providers.find(p => p.managed === m.id)?.gpu === true
    return {
      gpuAvailable: gpuAvailable(),
      gpu,
      gpuLayers: loaded ? s.layers : undefined,
      id: m.id,
      title: m.title,
      role: m.role,
      description: m.description,
      ram: m.ram,
      optional: !!m.optional,
      offline: process.env.AGORA_OFFLINE === '1',
      quantization: m.file.includes('UD-Q4') ? 'UD-Q4_K_M' : 'Q4_K_M',
      hostRam: Math.round(require('node:os').totalmem() / 1024 ** 3),
      name: m.name,
      repo: m.repo,
      size: m.size,
      installed: size(path.join(root, m.file)) === m.size,
      loaded,
      phase: s?.phase,
      error: s?.error,
      progress: s?.part ? size(s.part) : 0,
      runtimeSize: process.env.AGORA_LLAMA_SERVER ? 0 : ((gpu && vulkan) || runtime)?.size
    }
  })
}
let busy = false
function start(id, gpu = false, resumeOnly = false) {
  const m = models.find(x => x.id === id)
  if (!m) throw Error('Unknown public model.')
  if (children.has(id)) return
  if (busy) throw Error('Another installation is running.')
  if (typeof gpu !== 'boolean' || (gpu && !gpuAvailable()))
    throw Error('Use a GPU-enabled AGORA_LLAMA_SERVER on this platform.')
  const state = { phase: 'Starting', gpu, layers: 0, cacheOnly: resumeOnly || process.env.AGORA_OFFLINE === '1' }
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
  const slots = Number(process.env.AGORA_PUBLIC_SLOTS || 1)
  if (!Number.isInteger(slots) || slots < 1 || slots > 8) throw Error('Set AGORA_PUBLIC_SLOTS from 1 to 8.')
  if (children.size && require('node:os').totalmem() < 48 * 1024 ** 3)
    throw Error('Stop the other local model first. These two models need more memory than a 32 GB system provides.')
  const provider = 'agora_' + m.id,
    port = Number(process.env.AGORA_PUBLIC_PORT || 11920) + m.offset
  const url = registry.local('http://127.0.0.1:' + port + '/v1')
  const portFree = await new Promise(resolve => {
    const probe = require('node:net').createServer()
    probe.once('error', () => resolve(false))
    probe.listen(port, '127.0.0.1', () => probe.close(() => resolve(true)))
  })
  if (!portFree) throw Error('Port ' + port + ' is in use. Check the running provider before starting another.')
  const providers = registry.load().providers
  if (providers.some(p => p.url === url && p.name !== provider))
    throw Error('A different provider uses this local address. Check AGORA_PUBLIC_PORT.')
  const existing = providers.find(p => p.name === provider)
  if (registry.auth(provider) || (existing && existing.url !== url))
    throw Error('Reserved local provider name is already in use.')
  fs.mkdirSync(root, { recursive: true })
  const weight = path.join(root, m.file)
  if (size(weight) !== m.size) {
    if (state.cacheOnly) throw Error('Offline startup requires ' + m.file + ' in the local model cache.')
    const disk = fs.statfsSync(root)
    if (disk.bavail * disk.bsize < m.size - size(weight + '.part') + 512 * 1024 ** 2)
      throw Error('Free more disk space for the model and runtime, then retry.')
  }
  const exe = await executable(state)
  if (state.gpu) {
    state.phase = 'Checking GPU'
    const result = await run(exe, ['--list-devices'], {
      cwd: path.dirname(exe),
      windowsHide: true,
      timeout: 30000
    }).catch(() => null)
    if (
      !result ||
      !/^\s*(?:Vulkan|CUDA|Metal|ROCm|HIP|SYCL|MUSA|CANN)\d*:/im.test(result.stdout + '\n' + result.stderr)
    )
      throw Error('No supported GPU detected. Check your runtime and drivers or turn off GPU acceleration.')
  }
  state.phase = state.cacheOnly ? 'Checking model' : 'Downloading model'
  await download(weight, { ...m, url: 'https://huggingface.co/' + m.repo + '/resolve/' + m.rev + '/' + m.file }, state)
  state.phase = 'Loading'
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^AGORA_/i.test(k)))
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
    // The pinned server reports the actual layer count at verbosity 4.
    ...(state.gpu ? ['--verbosity', '4'] : []),
    '--gpu-layers',
    state.gpu ? 'auto' : '0',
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
    stdio: ['pipe', 'ignore', 'pipe']
  })
  // Consume diagnostics without retaining prompts or logging model output.
  require('node:readline')
    .createInterface({ input: child.stderr })
    .on('line', line => {
      if (state.phase === 'Loading') state.layers = Math.max(state.layers, offloadedLayers(line))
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
    if (state.gpu && !state.layers)
      throw Error(
        'GPU offload could not be verified. Turn off GPU acceleration or check the runtime and available memory.'
      )
    const cfg = registry.load(),
      p = cfg.providers.find(x => x.name === provider)
    if (p && p.url !== url) throw Error('Provider changed during installation.')
    if (!p) cfg.providers.push({ name: provider, url, managed: m.id, gpu: state.gpu })
    else if (p.managed === m.id) {
      delete p.disabled
      p.gpu = state.gpu
    }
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
    .filter(({ managed: id }) => models.some(m => m.id === id && size(path.join(root, m.file)) === m.size))
  return (async () => {
    for (const { managed: id, gpu } of ids) {
      while (busy) await sleep(500)
      try {
        // Restoring a workspace must never initiate a network download.
        start(id, gpu, true)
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
    stdio: ['ignore', 'ignore', 'inherit']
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
module.exports = { list, start, stop, resume, verify, offloadedLayers }
