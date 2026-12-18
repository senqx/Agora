'use strict'
// Only operator-installed modules are loaded. The web API accepts IDs, never code or URLs.
const path = require('node:path')
const { root } = require('./paths.cjs')
const graph = 'https://graph.microsoft.com/v1.0'
const telegram = 'https://api.telegram.org/bot'
async function json(url, token, body, signal, headers = {}) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined
  })
  if (!res.ok) throw Error('HTTP ' + res.status)
  if ([202, 204].includes(res.status)) return {}
  const data = await res.json()
  if (data.ok === false) throw Error('Delivery failed')
  return data
}
const plain = s =>
  String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim()
const builtins = [
  {
    id: 'teams',
    name: 'Microsoft Teams',
    fields: ['TOKEN', 'CHAT', 'USER'],
    async send(c, text, signal) {
      await json(
        graph + '/chats/' + encodeURIComponent(c.CHAT) + '/messages',
        c.TOKEN,
        { body: { contentType: 'text', content: text } },
        signal
      )
    },
    async read(c, state, signal) {
      const list = await json(
        graph + '/chats/' + encodeURIComponent(c.CHAT) + '/messages?$top=50',
        c.TOKEN,
        null,
        signal
      )
      return list.value
        .filter(m => m.from?.user?.id === c.USER && m.messageType === 'message')
        .map(m => ({
          id: m.id,
          time: Date.parse(m.createdDateTime),
          text: m.body.contentType === 'html' ? plain(m.body.content) : m.body.content
        }))
    }
  },
  {
    id: 'outlook',
    name: 'Microsoft Outlook',
    fields: ['TOKEN', 'EMAIL'],
    async send(c, text, signal) {
      await json(
        graph + '/me/sendMail',
        c.TOKEN,
        {
          message: {
            subject: 'Agora team update',
            body: { contentType: 'Text', content: text },
            toRecipients: [{ emailAddress: { address: c.EMAIL } }]
          }
        },
        signal
      )
    },
    async read(c, state, signal) {
      const list = await json(
        graph +
          '/me/mailFolders/inbox/messages?$top=25&$orderby=receivedDateTime%20desc&$select=id,receivedDateTime,from,subject,body',
        c.TOKEN,
        null,
        signal,
        { Prefer: 'outlook.body-content-type="text"' }
      )
      return list.value
        .filter(
          m =>
            m.from?.emailAddress?.address?.toLowerCase() === c.EMAIL.toLowerCase() &&
            m.subject?.trim() === 'Agora ' + state.team
        )
        .map(m => ({
          id: m.id,
          time: Date.parse(m.receivedDateTime),
          text: 'Agora ' + state.team + ': ' + m.body.content.trim()
        }))
    }
  },
  {
    id: 'telegram',
    name: 'Telegram',
    fields: ['TOKEN', 'CHAT'],
    async send(c, text, signal) {
      await json(
        telegram + c.TOKEN + '/sendMessage',
        null,
        { chat_id: c.CHAT, text, link_preview_options: { is_disabled: true } },
        signal
      )
    },
    async read(c, state, signal) {
      const list = await json(
        telegram + c.TOKEN + '/getUpdates',
        null,
        { offset: state.offset || 0, timeout: 0, allowed_updates: ['message'] },
        signal
      )
      return list.result.map(u => {
        const m = u.message,
          valid =
            m?.chat?.type === 'private' &&
            String(m.chat.id) === c.CHAT &&
            String(m.from?.id) === c.CHAT &&
            !m.from.is_bot
        return {
          id: String(u.update_id),
          offset: u.update_id + 1,
          time: (m?.date || 0) * 1000,
          text: valid ? m.text : ''
        }
      })
    }
  }
]
function create({
  active,
  reply,
  atomic,
  env = process.env,
  providers = builtins,
  file = path.join(root, 'agora.plugins.json')
}) {
  const modules = [...providers]
  for (const filename of (env.AGORA_CHANNEL_MODULES || '').split(path.delimiter).filter(Boolean)) {
    if (!path.isAbsolute(filename)) throw Error('Use absolute channel module paths')
    modules.push(require(filename))
  }
  const plugins = new Map()
  for (const p of modules) {
    if (
      !/^[a-z][a-z0-9_]{1,30}$/.test(p.id) ||
      plugins.has(p.id) ||
      !Array.isArray(p.fields) ||
      !p.fields.every(f => /^[A-Z][A-Z_0-9]*$/.test(f)) ||
      typeof p.send !== 'function'
    )
      throw Error('Invalid channel module')
    plugins.set(p.id, p)
  }
  const db = require('./storage.cjs').readJson(file, {})
  const save = () => atomic(file, db),
    controllers = new Map(),
    pending = new Set()
  const config = (p, team) =>
    Object.fromEntries(p.fields.map(k => [k, env['AGORA_' + p.id.toUpperCase() + '_' + team + '_' + k]?.trim()]))
  function list(team) {
    return [...plugins.values()].map(p => {
      const s = db[team]?.[p.id],
        c = config(p, team)
      const missing = p.fields.filter(k => !c[k]).map(k => 'AGORA_' + p.id.toUpperCase() + '_' + team + '_' + k)
      return {
        id: p.id,
        name: p.name,
        canRead: !!p.read,
        enabled: !!s,
        inbound: !!s?.inbound,
        missing,
        status: s?.status || '',
        queued: s?.outbox.length || 0
      }
    })
  }
  function set(team, { id, enabled, inbound = false }) {
    const p = plugins.get(id),
      entry = list(team).find(row => row.id === id)
    if (!active(team) || !p || typeof enabled !== 'boolean' || typeof inbound !== 'boolean' || (inbound && !p.read))
      throw Error('Invalid channel selection')
    if (enabled && entry.missing.length) throw Error('Set the listed environment variables and restart Agora.')
    const key = team + '/' + id
    if (enabled && entry.enabled && entry.inbound === inbound) return list(team)
    controllers.get(key)?.abort()
    db[team] ??= {}
    if (enabled) db[team][id] = { team, inbound, since: Date.now(), seen: [], outbox: [], status: 'Enabled' }
    else delete db[team][id]
    save()
    return list(team)
  }
  function notify(team, text) {
    if (!active(team)) return
    for (const s of Object.values(db[team] || {})) {
      s.outbox.push(('Team ' + team + ' · ' + text).slice(0, 3400))
      s.outbox = s.outbox.slice(-30)
    }
    if (db[team]) save()
  }
  async function pump(team, id, s) {
    const p = plugins.get(id),
      key = team + '/' + id
    if (!p || pending.has(key) || !active(team)) return
    const c = config(p, team)
    if (Object.values(c).some(x => !x) || (!s.outbox.length && !s.inbound)) return
    const controller = new AbortController(),
      signal = controller.signal
    const alive = () => !signal.aborted && db[team]?.[id] === s && active(team)
    pending.add(key)
    controllers.set(key, controller)
    try {
      let undelivered = false
      if (s.outbox.length) {
        const message = s.outbox[0]
        try {
          await p.send(c, message, signal)
          if (!alive()) return
          if (s.outbox[0] === message) s.outbox.shift()
          s.sendFailures = 0
          s.status = 'Delivered'
          save()
        } catch {
          if (!alive()) return
          // One message the provider keeps rejecting must not block later messages
          // or the inbox. Keep retrying through a short outage, then drop it.
          undelivered = true
          s.sendFailures = (s.sendFailures || 0) + 1
          if (s.sendFailures >= 20 && s.outbox[0] === message) {
            s.outbox.shift()
            s.sendFailures = 0
          }
          s.status = 'Delivery or inbox error'
          save()
        }
      }
      if (!s.inbound) return
      const messages = await p.read(c, { team, offset: s.offset }, signal)
      if (!alive()) return
      for (const m of messages.sort((a, b) => a.time - b.time)) {
        if (!alive()) return
        if (m.offset > (s.offset || 0)) {
          s.offset = m.offset
          save()
        }
        if (!Number.isFinite(m.time) || m.time < s.since || !m.id || s.seen.includes(m.id)) continue
        const prefix = 'Agora ' + team + ':'
        if (typeof m.text !== 'string' || !m.text.startsWith(prefix)) continue
        const text = m.text.slice(prefix.length).trim()
        s.seen = [...s.seen.slice(-199), m.id]
        save()
        if (!text || text.length > 2400) continue
        let response
        try {
          response = await reply(team, text)
        } catch {
          response = 'Please open Agora to continue this conversation.'
        }
        if (!alive()) return
        s.outbox.push(('Team ' + team + ' · ' + response).slice(0, 3400))
        s.status = 'Reply queued'
        save()
      }
      if (!undelivered && s.status === 'Delivery or inbox error') {
        s.status = 'Enabled'
        save()
      }
    } catch {
      if (alive()) {
        s.status = 'Delivery or inbox error'
        save()
      }
    } finally {
      pending.delete(key)
      controllers.delete(key)
    }
  }
  async function tick() {
    await Promise.allSettled(
      Object.entries(db).flatMap(([team, channels]) =>
        Object.entries(channels).map(([id, state]) => pump(+team, id, state))
      )
    )
  }
  function remove(team) {
    if (!db[team]) return
    for (const id of Object.keys(db[team])) controllers.get(team + '/' + id)?.abort()
    delete db[team]
    save()
  }
  return { list, set, notify, tick, remove }
}
module.exports = { create, builtins }
