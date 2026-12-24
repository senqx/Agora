'use strict'
// Local HTTP API. Every route checks the Host header. Every change also requires this origin.
const fs = require('node:fs'),
  pathLib = require('node:path')
const storage = require('../storage/storage.cjs'),
  assignments = require('../team/assignments.cjs')
const { requireThat, reject, pageHeaders, pathOf, readBody } = require('./web.cjs')
function createRouter(hub) {
  const {
    host,
    instance,
    pages,
    data,
    benchDir,
    teams,
    engines,
    liveRuns,
    assistant,
    smoke,
    publicModels,
    channelsService,
    journal,
    readJournal,
    shelf,
    catalog,
    changeCatalog,
    projectRuntime,
    projectCommand,
    teamOrchestratorChat,
    runBenchmark,
    forwardChannel,
    list,
    describe,
    groupInfo,
    preferences,
    setupCommand
  } = hub
  return async function hubRoute(req, res) {
    const send = (data, status = 200, html = false) => {
      res.writeHead(status, pageHeaders(html))
      res.end(html ? data : JSON.stringify(data))
    }
    try {
      requireThat(req.headers.host === host, 'Use the printed loopback address')
      req.url = pathOf(req)
      const expected = req.headers['x-agora-instance']
      requireThat(
        expected === undefined || expected === instance,
        'Wrong Agora workspace. Check the installation folder and AGORA_PORT.'
      )
      const change = req.url.match(/^\/teams\/(\d+)\/models\/(\d+)$/)
      if (change) {
        const team = +change[1],
          id = +change[2],
          t = teams.find(x => x.id === team && x.status === 'live')
        requireThat(t && engines.has(team), 'Unknown live team.')
        requireThat(
          req.method === 'GET' || (req.method === 'POST' && req.headers.origin === 'http://' + host),
          'Local panel only'
        )
        const body = req.method === 'POST' ? await readBody(req, 10000) : null
        const busy = () =>
          t !== teams.find(x => x.id === team) ||
          assistant.isBusy(team) ||
          hub.projects().some(p => p.team === team && liveRuns.has(p.id))
        const inspect = () => ({
          view: { ...shelf(t), purpose: t.purpose },
          records: hub
            .projects()
            .filter(p => p.team === team && !p.deleted)
            .map(p => journal(p.id))
            .filter(Boolean)
        })
        return send(await assignments.update({ team, id, body, inspect, busy, complete: assistant.complete }))
      }
      const smokeRoute = req.url.match(/^\/teams\/(\d+)\/smoke$/)
      if (smokeRoute || req.url === '/public-models') {
        const get = req.method === 'GET'
        requireThat(get || (req.method === 'POST' && req.headers.origin === 'http://' + host), 'Local panel only')
        const c = get ? null : await readBody(req, 65536)
        if (smokeRoute) return send(await smoke.command(Number(smokeRoute[1]), c))
        if (!get) {
          if (c.op === 'start') publicModels.start(c.id, c.gpu)
          else if (c.op === 'stop') {
            requireThat(!liveRuns.size && !smoke.active.size, 'Wait until active work finishes.')
            publicModels.stop(c.id)
          } else throw Error('Select start or stop.')
        }
        return send(publicModels.list())
      }
      const channelRoute = req.url.match(/^\/teams\/(\d+)\/plugins$/)
      if (channelRoute) {
        const team = Number(channelRoute[1])
        requireThat(engines.has(team), 'Choose a launched team.')
        if (req.method === 'GET') return send(channelsService.list(team))
        requireThat(req.method === 'POST' && req.headers.origin === 'http://' + host, 'Local panel only')
        const body = await readBody(req, 2048)
        if (body.action === 'primary') return send(channelsService.choose(team, body))
        return send(channelsService.set(team, body))
      }
      const chatRoute = req.url.match(/^\/orchestrator\/(\d+)\/(\d+)$/)
      if (chatRoute) {
        const id = Number(chatRoute[1]),
          project = Number(chatRoute[2])
        requireThat(
          req.method === 'GET' || (req.method === 'POST' && req.headers.origin === 'http://' + host),
          'Local panel only'
        )
        const body = req.method === 'POST' ? await readBody(req, 65536) : null
        return send(await teamOrchestratorChat(id, project, body))
      }
      if (req.url === '/models') {
        if (req.method === 'GET') return send(await catalog())
        requireThat(req.method === 'POST' && req.headers.origin === 'http://' + host, 'Local panel only')
        return send(changeCatalog(await readBody(req)))
      }
      const activity = req.url.match(/^\/activity\/(\d+)(?:\/(latest|[1-9]\d*))?$/)
      if (activity && req.method === 'GET')
        return send(
          hub.exportActivity(+activity[1], activity[2] && (activity[2] === 'latest' ? 'latest' : +activity[2]))
        )
      if (req.url === '/activity' && req.method === 'POST') {
        requireThat(req.headers.origin === 'http://' + host, 'Local panel only')
        return send(hub.openActivity(await readBody(req, 64 * 1024 * 1024)))
      }
      if (req.url === '/local' && req.method === 'POST') {
        requireThat(req.headers.origin === 'http://' + host, 'Local panel only')
        const c = await readBody(req, 65536)
        requireThat(
          (['stop', 'input'].includes(c.op) || c.registry === true) &&
            ['start', 'repair', 'pause', 'resume', 'stop', 'input', 'recover', 'suspend'].includes(c.op),
          'Invalid command'
        )
        return send(await projectRuntime(c))
      }
      const blocks = req.url.match(/^\/chain\/(\d+)$/)
      if (blocks) {
        const project = hub.projects().find(x => x.id === +blocks[1] && !x.deleted)
        requireThat(project, 'Unknown project')
        return send(storage.ledger(project, journal(project.id)))
      }
      const saved = req.url.match(/^\/history\/(\d+)(?:\/([a-z]+-\d+))?$/)
      if (saved && req.method === 'GET') {
        requireThat(
          hub.projects().some(p => p.id === +saved[1] && !p.deleted),
          'Unknown project'
        )
        return send(storage.history(+saved[1], saved[2]))
      }
      const files = req.url.match(/^\/files\/(\d+)\/(\d+)(?:\/([\w.-]+))?$/)
      if (files && req.method === 'GET') {
        const id = +files[2]
        requireThat(
          hub.projects().some(p => !p.deleted && p.id === id && p.team === +files[1]),
          'Project unavailable'
        )
        const tree = require('../workflow/workspace.cjs').projectFiles(id, readJournal(id))
        return send(files[3] ? { content: tree.read(files[3]) } : tree.index())
      }
      const history = req.url.match(/^\/journal\/(\d+)$/)
      if (history && req.method === 'GET') {
        const r = readJournal(+history[1])
        // Recovery data is private and can be large. Only export it on explicit request.
        const live = liveRuns.get(+history[1])
        const requests = live && !live.restoring ? Array.from(live.requests) : []
        const savedSteps = require('../storage/handoff.cjs').savedSteps(+history[1])
        return send({ ...r, requests, savedSteps, recovery: undefined, recoveryHash: undefined })
      }
      const art = req.url.match(/^\/artifact\/(\d+)\/(\d+)\/(\d+)$/)
      if (art && req.method === 'GET') {
        const source = fs.readFileSync(storage.artifact(art[1], art[2], art[3]))
        const entry = journal(Number(art[1]))?.events.find(
          e => e.type === 'Submitted' && e.session === Number(art[2]) && e.version === Number(art[3])
        )
        requireThat(
          entry && entry.digest === require('node:crypto').createHash('sha256').update(source).digest('hex'),
          'Artifact mismatch'
        )
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="project-' + art[1] + '-v' + art[3] + '.html"',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'"
        })
        return res.end(source)
      }
      if (req.url === '/projects') {
        if (req.method === 'GET')
          return send(
            hub
              .projects()
              .filter(p => !p.deleted)
              .map(p => ({ ...p, workflow: hub.projectFlow(p.id) }))
          )
        requireThat(req.method === 'POST' && req.headers.origin === 'http://' + host, 'Local panel only')
        return send(projectCommand(await readBody(req)))
      }
      if (req.method === 'GET' && req.url === '/benchmark')
        return send(fs.readFileSync(pathLib.join(benchDir, 'index.html'), 'utf8'), 200, true)
      if (req.method === 'GET' && req.url === '/benchmark/status') return send(hub.bench() || { status: 'ready' })
      if (req.method === 'GET' && /^\/benchmark\/(game|report)\/\d+$/.test(req.url)) {
        const id = Number(req.url.split('/').at(-1)),
          report = JSON.parse(fs.readFileSync(pathLib.join(data, 'Agora-run-' + id + '.json'), 'utf8'))
        if (req.url.includes('/report/')) return send(report)
        requireThat(report.status === 'passed', 'No verified build')
        const html = fs.readFileSync(pathLib.join(data, 'Tideglass-' + id + '.html'), 'utf8')
        requireThat(
          require('node:crypto').createHash('sha256').update(html).digest('hex') === report.hash,
          'Release hash mismatch'
        )
        // A released game is project output. Run it in an opaque origin, away from the local API.
        res.writeHead(200, {
          ...pageHeaders(true),
          'Content-Security-Policy':
            "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"
        })
        return res.end(html)
      }
      if (req.method === 'POST' && req.url === '/benchmark/run') {
        requireThat(req.headers.origin === 'http://' + host, 'Local panel only')
        const c = await readBody(req)
        if (c.control) {
          requireThat(hub.bench()?.status === 'running' && hub.bench().key === c.key, 'This run has ended.')
          if (c.control === 'pause') hub.bench().paused = true
          else if (c.control === 'resume') hub.bench().paused = false
          else if (c.control === 'next') hub.bench().next = true
          else if (c.control === 'fast') {
            hub.bench().paced = false
            hub.bench().paused = false
          } else throw Error('Unknown presentation control')
          return send(hub.bench())
        }
        return send(runBenchmark(c.inject !== false, c.paced !== false))
      }
      if (req.method === 'POST' && req.url === '/bridge/message') return send(await forwardChannel(req))
      let m = req.url.match(/^\/team\/(\d+)(\/.*)$/)
      if (m) {
        let e = engines.get(+m[1])
        requireThat(e, 'Team is not launched.')
        req.url = m[2]
        return await e.handle(req, res)
      }
      if (req.method === 'GET') {
        if (pages.review && req.url === '/review') return send(pages.review, 200, true)
        if (pages.review && req.url === '/review/live') return send(require('./review.cjs').snapshot())
        const asset = pages.asset(req.url)
        if (asset) {
          res.writeHead(200, {
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'no-cache',
            'X-Content-Type-Options': 'nosniff'
          })
          return res.end(asset)
        }
        if (req.url === '/Agora.html') return send(pages.sizing, 200, true)
        if (req.url === '/Agora-Team.html') return send(pages.lab, 200, true)
        if (req.url === '/')
          return send(
            pages.home.replace('</html>', () => pages.smokeUI + '</html>'),
            200,
            true
          )
        if (req.url === '/preferences') return send(preferences())
        if (req.url === '/runtime') return send({ instance })
        if (req.url === '/teams') return send(list())
        if (req.url === '/lab') return send(pages.lab, 200, true)
        m = req.url.match(/^\/teams\/(\d+)$/)
        if (m) {
          let t = teams.find(x => x.id === +m[1])
          requireThat(t && t.status !== 'deleted', 'Unknown team')
          return send(describe(t))
        }
        m = req.url.match(/^\/teams\/(\d+)\/groups$/)
        if (m) {
          let t = teams.find(x => x.id === +m[1] && x.status !== 'deleted')
          requireThat(t, 'Unknown team')
          return send(groupInfo(t))
        }
        m = req.url.match(/^\/teams\/(\d+)\/library$/)
        if (m) {
          let t = teams.find(x => x.id === +m[1] && x.status !== 'deleted')
          requireThat(t, 'Unknown team')
          const view = shelf(t)
          return send({ ...view, profiles: storage.profiles(view) })
        }
      }
      if (req.method === 'POST' && ['/setup', '/preferences'].includes(req.url)) {
        requireThat(
          req.headers.origin === 'http://' + host && req.headers['content-type'] === 'application/json',
          'Local panel only.'
        )
        let body = ''
        req.setEncoding('utf8')
        for await (let piece of req) {
          body += piece
          requireThat(body.length <= 420000)
        }
        return send(req.url === '/preferences' ? preferences(JSON.parse(body)) : await setupCommand(JSON.parse(body)))
      }
      send({ error: 'Unknown route' }, 404)
    } catch (e) {
      reject(res, e)
    }
  }
}
module.exports = { createRouter }
