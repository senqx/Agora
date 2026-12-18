'use strict'
const fs = require('fs')
const path = require('path'),
  { execFileSync } = require('child_process')
const root = fs.realpathSync(path.resolve(__dirname, '../..'))
process.chdir(root)
const registry = require('../../src/models/registry.cjs')
const api = registry.connect()
const cli = (...args) => execFileSync(process.execPath, ['agora.cjs', ...args], { encoding: 'utf8', windowsHide: true })
const spec = require('./team.json')
async function main() {
  const lock = JSON.parse(fs.readFileSync('data/.agora-runtime.lock', 'utf8'))
  if (!lock.instance || lock.instance !== (await api('/runtime')).instance)
    throw Error('Start Agora from this installation and check AGORA_PORT before resetting fixtures.')
  const [teams, projects] = await Promise.all([api('/teams'), api('/projects')])
  if (teams.some(t => t.running || t.name !== spec.name) || projects.some(p => p.name !== 'Orbit Lab'))
    throw Error('Only idle Orbit benchmark fixtures can be reset.')
  const ids = new Set(teams.map(t => t.id))
  if (projects.some(p => !ids.has(p.team) || p.brief !== spec.purpose)) throw Error('Unrelated project detected')
  const old = teams.length ? JSON.parse(fs.readFileSync('data/Agora-teams.json')).filter(t => ids.has(t.id)) : []
  if (old.length !== teams.length || old.some(t => t.purpose !== spec.purpose)) throw Error('Unrelated team detected')
  const checkDir = dir => {
    if (!fs.existsSync(dir)) return
    if (fs.lstatSync(dir).isSymbolicLink() || fs.realpathSync(dir) !== dir) throw Error('Unsafe library folder')
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) throw Error('Unexpected link')
      if (e.isDirectory()) checkDir(path.join(dir, e.name))
    }
  }
  const libraries = old.map(t => {
    if (!Number.isSafeInteger(t.id) || t.id < 0) throw Error('Invalid team ID')
    const dir = path.join(root, 'data', 'library', 'team-' + t.id)
    checkDir(dir)
    return dir
  })
  for (const p of projects)
    await api('/projects', { action: 'delete', id: p.id, revision: p.revision, confirm: p.name })
  for (const t of old) {
    const deleted = await api('/setup', { action: 'delete', id: t.id, version: t.version, confirm: t.name })
    if (deleted.libraryBackup) {
      if (!/^\.removed-[0-9a-f-]{36}$/.test(deleted.libraryBackup)) throw Error('Invalid library backup')
      const dir = path.join(root, 'data', 'library', deleted.libraryBackup)
      checkDir(dir)
      fs.rmSync(dir, { recursive: true })
    }
  }
  for (const dir of libraries)
    if (fs.existsSync(dir)) {
      checkDir(dir)
      fs.rmSync(dir, { recursive: true })
    }
  const cfg = registry.load()
  cfg.bindings = cfg.bindings.filter(b => !old.some(t => String(t.id) === b.team))
  registry.save(cfg)
  if ((await api('/teams')).length || (await api('/projects')).length) throw Error('Reset failed')
  console.log(JSON.stringify(old.map(t => t.id)))
  if (process.argv[2] === 'reset') return
  cli('team-new', path.join(__dirname, 'team.json'))
  const team = (await api('/teams')).find(x => x.name === spec.name)
  const id = team.id
  let info = await api('/teams/' + id + '/groups')
  async function connect(body) {
    info = await api('/setup', { action: 'channels', id, revision: info.revision, version: info.mesh.version, ...body })
  }
  for (const [name, ids] of Object.entries(spec.clusters)) await connect({ op: 'roster', name, group: 0, ids })
  for (const [a, b] of spec.links) await connect({ op: 'links', a, b, enabled: true })
  const next = registry.load()
  for (const [target, provider, model] of spec.models) next.bindings.push({ team: String(id), target, provider, model })
  registry.save(next)
  const p = await api('/projects', {
    action: 'create',
    name: 'Orbit Lab',
    team: id,
    brief: spec.purpose,
    criteria: spec.criteria
  })
  const profiles = fs
    .readdirSync('data/library/team-' + id + '/agents')
    .map(x => fs.readFileSync('data/library/team-' + id + '/agents/' + x + '/init.md', 'utf8'))
  if (profiles.length !== 16 || new Set(profiles).size !== 16) throw Error('Check profiles')
  console.log({
    team: id,
    project: p.id,
    groups: info.mesh.groups.map(g => [g.name, g.lead, g.members.length]),
    profiles: profiles.length,
    links: info.mesh.links
  })
}
if (process.argv.length !== 3 || !['reset', 'setup'].includes(process.argv[2]))
  throw Error('Pass reset or setup explicitly')
main().catch(e => {
  console.error(e.message)
  process.exitCode = 1
})
