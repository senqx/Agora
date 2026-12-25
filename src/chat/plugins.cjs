'use strict'
// Only operator-installed modules are loaded. The web API accepts IDs, never code or URLs.
const path = require('node:path')
const policy = require('./channel-policy.cjs')
const { failure } = require('../server/web.cjs')
const { data } = require('../paths.cjs')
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
const choices = ({ code, options }) =>
  options
    ? [
        ...options.map((label, i) => ({
          label: label.length > 34 ? 'Option ' + (i + 1) : label,
          value: 'pick ' + code + ' ' + (i + 1)
        })),
        { label: 'Other', value: 'pick ' + code + ' other' }
      ]
    : ['Approve', 'Reject'].map(label => ({ label, value: label.toLowerCase() + ' ' + code }))
const decision = /^(?:(approve|reject) [a-f0-9]{12}|pick [a-f0-9]{8} (?:[1-9]\d*|other))$/
const actionId = value => 'agora_' + (value.startsWith('pick ') ? 'pick_' + value.split(' ')[2] : value.split(' ')[0])
async function teamsCard(url, text, buttons, signal) {
  const { team } = buttons
  if (new URL(url).protocol !== 'https:') throw Error('Use an HTTPS workflow URL.')
  const card = {
    type: 'AdaptiveCard',
    version: '1.4',
    body: [{ type: 'TextBlock', wrap: true, text: text.replace(/([*_[\]])/g, '\\$1') }],
    actions: choices(buttons).map(({ label, value }) => ({
      type: 'Action.Submit',
      title: label,
      data: { reply: 'Agora ' + team + ': ' + value }
    }))
  }
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ card })
  })
  if (!response.ok) throw Error('Teams workflow unavailable.')
}

function slackBlocks(text, buttons) {
  const blocks = []
  const chars = Array.from(text)
  for (let i = 0; i < chars.length; i += 2800)
    blocks.push({ type: 'section', text: { type: 'plain_text', text: chars.slice(i, i + 2800).join('') } })
  blocks.push({
    type: 'actions',
    elements: choices(buttons).map(({ label, value }, i) => ({
      type: 'button',
      action_id: actionId(value),
      text: { type: 'plain_text', text: label },
      style: buttons.options ? undefined : i ? 'danger' : 'primary',
      value
    }))
  })
  return blocks
}

// Socket Mode keeps the listener outbound-only. Use one app per team.
async function slackSocket(token, c, receive, signal) {
  const info = await json('https://slack.com/api/apps.connections.open', token, {}, signal)
  if (new URL(info.url).protocol !== 'wss:' || signal.aborted) throw Error('Invalid socket.')
  const ws = new globalThis.WebSocket(info.url)
  ws.addEventListener('error', () => ws.close())
  ws.addEventListener('message', event => {
    let data
    try {
      data = JSON.parse(event.data)
    } catch {
      return
    }
    if (data.type === 'disconnect') return ws.close()
    if (data.envelope_id) ws.send(JSON.stringify({ envelope_id: data.envelope_id }))
    const p = data.payload,
      action = p?.actions?.[0]
    if (
      data.type === 'interactive' &&
      p?.type === 'block_actions' &&
      p.channel?.id === c.CHAT &&
      p.user?.id === c.USER &&
      decision.test(action?.value) &&
      action.action_id === actionId(action.value)
    )
      receive(action.value)
  })
  return ws
}
// Self-chat shares the operator's identity with the sender. Never forward
// personal notes or the application's own messages into the model.
function selfNote(text, team) {
  const body = text.trim()
  if (body.startsWith('Agora ' + team + ':')) return body
  const addressed = /^Agora[, :]+([^\d][\s\S]*)$/i.exec(body)
  return addressed ? 'Agora ' + team + ': ' + addressed[1].trim() : ''
}
// Every channel uses the same labels, commands and replies. Each message Agora delivers starts with
// the marker, so it stands apart from the operator's own messages. A label names its purpose.
const marker = '🤖 Agora · '
const labels = {
  update: '🔔 Update · ',
  question: '📌 Team question · ',
  followup: '💬 ',
  decision: '📝 Project decision · ',
  menu: '🧭 Menu · ',
  chat: '💬 Orchestrator chat · ',
  answer: '📌 Answer question · '
}
const hasLabel = text => Object.values(labels).some(label => text.startsWith(label))
// Agora's own messages start with the marker, an optional label and the team. Some channels show them as
// sent by the operator, so they must never be read back as requests. The labels contain no regular expression syntax.
const ownMessage = new RegExp(
  '^(?:Agora \\d+:|(?:' + marker + ')?(?:' + Object.values(labels).join('|') + ')?Team \\d+ ·)',
  'iu'
)
const readOnly = '⚠️ Read-only channel. Use /status, /projects or /teams.'
const builtins = [
  {
    id: 'teams',
    name: 'Microsoft Teams',
    fields: ['TOKEN', 'CHAT', 'USER'],
    directions: true,
    async verify(c, signal) {
      const chat = await json(graph + '/chats/' + encodeURIComponent(c.CHAT), c.TOKEN, null, signal)
      if (chat.chatType !== 'oneOnOne') throw Error('Use a private conversation.')
      if (c.SELF) {
        const me = await json(graph + '/me?$select=id', c.TOKEN, null, signal)
        const members = await json(graph + '/chats/' + encodeURIComponent(c.CHAT) + '/members', c.TOKEN, null, signal)
        if (
          me.id !== c.USER ||
          members['@odata.nextLink'] ||
          members.value?.length !== 1 ||
          members.value[0].userId !== me.id
        )
          throw Error('Cannot verify a private self-chat.')
      }
    },
    async send(c, text, signal, buttons) {
      if (buttons) return teamsCard(buttons.token, text, buttons, signal)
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
          text: c.SELF
            ? selfNote(plain(m.body?.content || ''), state.team)
            : m.body.contentType === 'html'
              ? plain(m.body.content)
              : m.body.content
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
    // Telegram also shows the shared commands as buttons under each message.
    menu: true,
    fields: ['TOKEN', 'CHAT'],
    directions: true,
    async verify(c) {
      if (!/^[1-9]\d*$/.test(c.CHAT)) throw Error('Use a private chat ID.')
    },
    async send(c, text, signal, buttons) {
      const reply_markup = buttons?.menu
        ? {
            inline_keyboard: [
              [
                { text: '📊 Status', callback_data: '/status' },
                { text: '📁 Projects', callback_data: '/projects' },
                { text: '👥 Team', callback_data: '/teams' }
              ],
              ...(buttons.primary
                ? [
                    [
                      buttons.chat
                        ? { text: '🧭 Leave chat · Menu', callback_data: '/menu' }
                        : { text: '💬 Chat with Orchestrator', callback_data: '/chat' }
                    ]
                  ]
                : [])
            ]
          }
        : buttons
          ? {
              inline_keyboard: buttons.options
                ? choices(buttons).map(({ label, value }) => [{ text: label, callback_data: value }])
                : [choices(buttons).map(({ label, value }) => ({ text: label, callback_data: value }))]
            }
          : undefined
      await json(
        telegram + c.TOKEN + '/sendMessage',
        null,
        { chat_id: c.CHAT, text, reply_markup, link_preview_options: { is_disabled: true } },
        signal
      )
    },
    async read(c, state, signal) {
      const list = await json(
        telegram + c.TOKEN + '/getUpdates',
        null,
        { offset: state.offset || 0, timeout: 0, allowed_updates: ['message', 'callback_query'] },
        signal
      )
      for (const u of list.result) {
        const q = u.callback_query
        if (!q) continue
        const valid =
          q.message?.chat?.type === 'private' &&
          String(q.message.chat.id) === c.CHAT &&
          String(q.from?.id) === c.CHAT &&
          !q.from.is_bot &&
          (decision.test(q.data) || ['/status', '/projects', '/teams', '/chat', '/menu'].includes(q.data))
        await json(
          telegram + c.TOKEN + '/answerCallbackQuery',
          null,
          { callback_query_id: q.id, text: valid ? 'Checking…' : '⚠️ Unavailable' },
          signal
        ).catch(() => {})
        if (valid)
          u.message = {
            chat: q.message.chat,
            from: q.from,
            date: Date.now() / 1000,
            text: 'Agora ' + state.team + ': ' + q.data
          }
      }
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
  },
  {
    id: 'slack',
    name: 'Slack',
    fields: ['TOKEN', 'CHAT', 'USER'],
    directions: true,
    interval: 61000,
    async send(c, text, signal, buttons) {
      if (!/^D[A-Z0-9]+$/.test(c.CHAT)) throw Error('Use a direct message.')
      await json(
        'https://slack.com/api/chat.postMessage',
        c.TOKEN,
        {
          channel: c.CHAT,
          text,
          blocks: buttons ? slackBlocks(text, buttons) : undefined,
          mrkdwn: false,
          unfurl_links: false,
          unfurl_media: false
        },
        signal
      )
    },
    async read(c, state, signal) {
      if (!/^D[A-Z0-9]+$/.test(c.CHAT)) throw Error('Use a direct message.')
      const page = await json(
        'https://slack.com/api/conversations.history?limit=15&channel=' + encodeURIComponent(c.CHAT),
        c.TOKEN,
        null,
        signal
      )
      return page.messages
        .filter(m => m.type === 'message' && !m.bot_id && !m.subtype && m.user === c.USER)
        .map(m => ({
          id: m.ts,
          time: Number(m.ts) * 1000,
          text: m.text?.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
        }))
    }
  }
]
function create({
  active,
  overview = team => 'Team ' + team,
  reply,
  questions = () => [],
  atomic,
  env = process.env,
  providers = builtins,
  file = path.join(data, 'agora.plugins.json')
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
  let db = require('../storage/storage.cjs').readJson(file, {})
  const save = () => atomic(file, db),
    controllers = new Map(),
    pending = new Set()
  const config = (p, team) => {
    const c = Object.fromEntries(
      p.fields.map(k => [k, env['AGORA_' + p.id.toUpperCase() + '_' + team + '_' + k]?.trim()])
    )
    if (p.id === 'teams' && env['AGORA_TEAMS_' + team + '_SELF'] === '1') c.SELF = true
    return c
  }
  function identity(p, team) {
    return policy.identity(p, config(p, team), env['AGORA_' + p.id.toUpperCase() + '_' + team + '_OPERATOR']?.trim())
  }
  function choose(team, { id, operator, previous, confirm, clear = false }) {
    const p = plugins.get(id)
    if (!active(team) || !p?.read || confirm !== true) throw Error('Confirm a primary channel in Team Hub.')
    const who = identity(p, team)
    const current = db.$primary?.[who.operator]
    if (who.operator !== operator || (current?.revision || '') !== previous)
      throw Error('Channel settings changed. Reload before confirming.')
    if (!clear && list(team).find(row => row.id === id).missing.length)
      throw Error('Configure the channel credentials first.')
    if (clear && !policy.primary(db, who)) throw Error('This channel is not primary.')
    const next = { ...db, $primary: { ...db.$primary } }
    next.$primary[operator] = {
      id: clear ? null : id,
      principal: clear ? null : who.principal,
      revision: require('node:crypto').randomUUID()
    }
    const revoked = []
    for (const [number, channels] of Object.entries(db)) {
      if (number.startsWith('$')) continue
      for (const [channel, s] of Object.entries(channels)) {
        if (s.operator !== operator) continue
        // Object replacement invalidates every outstanding preview, answer
        // code, conversation continuation and in-flight authorization check.
        if (next[number] === channels) next[number] = { ...channels }
        next[number][channel] = {
          ...s,
          directions: false,
          control: false,
          outbox: [],
          since: Date.now(),
          status: 'Primary changed'
        }
        revoked.push([number + '/' + channel, s])
      }
    }
    atomic(file, next)
    db = next
    for (const [key, state] of revoked) {
      controllers.get(key)?.abort()
      closeSocket(state)
    }
    return list(team)
  }
  function list(team) {
    return [...plugins.values()].map(p => {
      const who = identity(p, team),
        stored = db[team]?.[p.id],
        paused = db.$preferences?.[team]?.[p.id],
        s = policy.matches(stored, who) ? stored : null,
        c = config(p, team)
      const missing = p.fields.filter(k => !c[k]).map(k => 'AGORA_' + p.id.toUpperCase() + '_' + team + '_' + k)
      return {
        id: p.id,
        name: p.name,
        operator: who.operator,
        primary: policy.primary(db, who),
        primaryId: db.$primary?.[who.operator]?.id || null,
        revision: db.$primary?.[who.operator]?.revision || '',
        events: policy.events,
        subscriptions: s?.subscriptions || (policy.matches(paused, who) ? paused.subscriptions : policy.events),
        canRead: !!p.read,
        enabled: !!s,
        inbound: !!s?.inbound,
        canDirect: !!p.directions,
        directions: !!s?.directions,
        control: !!s?.control,
        missing,
        status: stored && !s ? 'Reconnect to confirm recipient' : s?.status || '',
        queued: s?.outbox.length || 0
      }
    })
  }
  function set(team, { id, enabled, inbound = false, directions = false, control = false, subscriptions, revision }) {
    const p = plugins.get(id),
      entry = list(team).find(row => row.id === id)
    if (!active(team) || !p || typeof enabled !== 'boolean' || typeof inbound !== 'boolean' || (inbound && !p.read))
      throw Error('Invalid channel selection')
    if (typeof directions !== 'boolean' || (directions && (!p.directions || !inbound || !enabled)))
      throw Error('Select a supported private chat for remote answers.')
    if (typeof control !== 'boolean' || (control && !directions))
      throw Error('Project control requires a private answer channel.')
    if (enabled && entry.missing.length) throw Error('Set the listed environment variables and restart Agora.')
    if (revision !== undefined && revision !== entry.revision) throw Error('Primary changed. Reload before saving.')
    if (enabled && (directions || control) && !entry.primary)
      throw Error('Select this account as primary in Team Hub before granting write access.')
    const selected = policy.subscriptions(subscriptions ?? entry.subscriptions)
    const who = identity(p, team)
    const key = team + '/' + id
    if (
      enabled &&
      entry.enabled &&
      JSON.stringify(selected) === JSON.stringify(entry.subscriptions) &&
      entry.inbound === inbound &&
      entry.directions === directions &&
      entry.control === control
    )
      return list(team)
    controllers.get(key)?.abort()
    closeSocket(db[team]?.[id])
    db[team] ??= {}
    if (enabled)
      db[team][id] = {
        team,
        ...who,
        subscriptions: selected,
        inbound,
        directions,
        control,
        since: Date.now(),
        seen: entry.enabled ? db[team][id].seen : [],
        offset: entry.enabled ? db[team][id].offset : undefined,
        outbox: [],
        status: 'Enabled'
      }
    else {
      // Keep only notification choices for the same recipient, never permissions or queued data.
      if (entry.enabled) {
        db.$preferences ??= {}
        db.$preferences[team] ??= {}
        db.$preferences[team][id] = { ...who, subscriptions: entry.subscriptions }
      }
      delete db[team][id]
    }
    if (enabled && db.$preferences?.[team]) delete db.$preferences[team][id]
    save()
    return list(team)
  }
  function notify(team, text, isQuestion = false, event) {
    if (!active(team)) return
    for (const s of Object.values(db[team] || {})) {
      if (event && !s.subscriptions?.includes(event)) continue
      if (isQuestion && s.directions) continue
      s.outbox.push(('Team ' + team + ' · ' + text).slice(0, 3400))
      s.outbox = s.outbox.slice(-30)
    }
    if (db[team]) save()
  }
  // Codes belong to a single live question and channel. Never infer a binding
  // answer from conversational text, even if only one question is open.
  const prompts = new WeakMap(),
    followups = new WeakMap(),
    writing = new WeakMap()
  function pendingQuestions(team, s) {
    const items = s.directions && s.subscriptions.includes('Waiting for input') ? questions(team) : []
    const followup = followups.get(s)
    return followup ? [...items, followup] : items
  }
  async function syncQuestions(p, c, team, s, signal, alive, interactive, token) {
    const open = pendingQuestions(team, s)
    let sent = prompts.get(s)
    if (!sent) {
      sent = new Map()
      prompts.set(s, sent)
    }
    for (const q of sent.keys()) if (!open.includes(q)) sent.delete(q)
    for (const q of open) {
      if (sent.has(q)) continue
      const code = require('node:crypto').randomBytes(4).toString('hex')
      const options = q.options || []
      const body = [q.text, ...options.map((v, i) => i + 1 + '. ' + v)].join('\n')
      const subject =
        (q === followups.get(s) ? labels.followup : labels.question) +
        'Team ' +
        team +
        ' · ' +
        (q === followups.get(s) ? 'Orchestrator' : q.projectName + ' · Question #' + q.id)
      // A long question goes out in parts, so it can be read in full and answered away from Agora.
      const parts = []
      for (let rest = body; rest;) {
        const newline = rest.lastIndexOf('\n', 2900)
        const cut = rest.length <= 2900 ? rest.length : newline > 1500 ? newline : 2900
        parts.push(rest.slice(0, cut))
        rest = rest.slice(cut).replace(/^\n/, '')
      }
      const buttons = interactive && options.length <= 4
      const hint = buttons
        ? 'Choose an answer or select Other to write your own.'
        : q === followups.get(s)
          ? 'Use /chat, then reply in your own words.'
          : 'Reply with this prefix and your answer.\nAgora ' + team + ': #' + code + ' '
      for (const [i, part] of parts.entries()) {
        const last = i === parts.length - 1
        const heading = subject + (parts.length > 1 ? ' · part ' + (i + 1) + ' of ' + parts.length : '')
        await p.send(
          c,
          marker + heading + '\n\n' + part + (last ? '\n\n' + hint : ''),
          signal,
          last && buttons ? { code, team, token, options } : undefined
        )
        if (!alive()) return
      }
      sent.set(q, code)
      s.status = 'Question sent'
      save()
    }
  }
  function resolveQuestion(team, s, code) {
    return pendingQuestions(team, s).find(q => prompts.get(s)?.get(q) === code)
  }
  function answer(team, s, text) {
    if (!s.directions) return 'Remote answers are off. Use built-in chat.'
    const match = /^#([a-f0-9]{8})\s+([\s\S]+)$/i.exec(text)
    if (!match) return 'Select an answer on the current question.'
    const q = resolveQuestion(team, s, match[1].toLowerCase())
    if (!q || q === followups.get(s)) return '⚠️ This question is closed or the code is invalid. No answer was applied.'
    let value = match[2].trim()
    if (q.options?.length && /^\d+$/.test(value)) {
      value = q.options[Number(value) - 1]
      if (!value) return '⚠️ Choose a listed option number or write your instruction.'
    }
    return record(s, q, value)
  }
  function record(s, q, value) {
    if (!value || value.length > 1800) return '⚠️ Enter an answer of 1 to 1,800 characters.'
    q.answer(value)
    prompts.get(s)?.delete(q)
    return 'Answer recorded for ' + q.projectName + ' · #' + q.id + '.'
  }
  // Keep confirmation codes out of model input. A code is valid only in the
  // channel that requested the preview, for the exact saved proposal.
  // A new connection or a change of primary always starts in navigation.
  const chatting = new WeakSet()
  const previews = new WeakMap()
  const sockets = new WeakMap()
  function closeSocket(s) {
    sockets.get(s)?.close()
    sockets.delete(s)
  }
  async function converse(team, s, text, alive) {
    if (!alive()) return null
    // A command leaves chat and cancels a written answer. Only /chat forwards later text to the Orchestrator.
    if (text.startsWith('/')) {
      writing.delete(s)
      chatting.delete(s)
      if (/^\/(status|teams|projects)$/i.test(text)) return overview(team, text.toLowerCase())
      if (!policy.primary(db, s)) return readOnly
      if (/^\/chat$/i.test(text)) {
        chatting.add(s)
        return 'Your messages now go to the Orchestrator. Use /menu to leave chat.'
      }
      return 'Use /status, /projects or /teams to browse. Nothing is sent to the Orchestrator until you use /chat.'
    }
    if (!policy.primary(db, s)) return readOnly
    if (/^#[a-f0-9]{8}\s/i.test(text)) return answer(team, s, text)
    const command = /^(approve|reject)\s+([a-f0-9]{12})$/i.exec(text)
    if (command) {
      const saved = previews.get(s)
      if (!s.control || !saved || saved.code !== command[2].toLowerCase())
        return '⚠️ No matching preview. Ask for the current proposal.'
      previews.delete(s)
      closeSocket(s)
      return saved.decide(command[1].toLowerCase() === 'approve' ? 'apply' : 'reject', alive)
    }
    const pick = /^pick ([a-f0-9]{8}) (other|[1-9]\d*)$/.exec(text)
    const draft = writing.get(s)
    const target = followups.get(s)
    if (pick || draft) {
      const q = resolveQuestion(team, s, pick?.[1] || draft.code)
      writing.delete(s)
      if (!q || (!pick && (draft.expires < Date.now() || draft.q !== q)))
        return '⚠️ That question is no longer active. No answer was applied.'
      if (pick?.[2] === 'other') {
        writing.set(s, { q, code: pick[1], since: Date.now(), expires: Date.now() + 600000 })
        return 'Your next message will answer “' + q.text.slice(0, 180) + '”. Write your answer, or say Cancel.'
      }
      if (!pick && /^cancel$/i.test(text)) return 'Cancelled. The question remains open.'
      if (pick) {
        text = q.options?.[Number(pick[2]) - 1]
        if (!text) return '⚠️ That option is unavailable.'
      }
      if (q !== target) return record(s, q, text)
    }
    if (!chatting.has(s) && !pick && !draft) return '⚠️ Message not sent. Use /chat to talk to the Orchestrator first.'
    if (target) followups.delete(s)
    const result = await reply(team, text, !!s.control, target)
    if (typeof result === 'string') return result
    if (result.clarification) {
      followups.set(s, result)
      return null
    }
    if (!s.control || !alive()) return '⚠️ Project control is off.'
    const code = require('node:crypto').randomBytes(6).toString('hex')
    const prefix = 'Agora ' + team + ': '
    const preview = result.text + '\n\n' + prefix + 'approve ' + code + '\n' + prefix + 'reject ' + code
    if (preview.length + prefix.length > 3400) return '⚠️ Proposal too long to preview safely. Review it in Agora.'
    previews.set(s, { code, decide: result.decide, text: result.text, preview })
    return preview
  }
  // A reply carries the label of the state it leaves the conversation in.
  function queueReply(team, s, response) {
    const label =
      response === previews.get(s)?.preview
        ? labels.decision
        : writing.has(s)
          ? labels.answer
          : chatting.has(s)
            ? labels.chat
            : labels.menu
    s.outbox.push((label + 'Team ' + team + ' · ' + response).slice(0, 3400))
  }
  async function pump(team, id, s) {
    const p = plugins.get(id),
      key = team + '/' + id
    if (!p || pending.has(key) || !active(team) || !policy.matches(s, identity(p, team))) return
    const c = config(p, team)
    if (Object.values(c).some(x => !x) || (!s.outbox.length && !s.inbound)) return
    const controller = new AbortController(),
      signal = controller.signal
    const alive = () => !signal.aborted && db[team]?.[id] === s && active(team)
    pending.add(key)
    controllers.set(key, controller)
    try {
      if ((s.directions || c.SELF || id === 'telegram') && p.verify && !prompts.has(s)) {
        await p.verify(c, signal)
        if (!alive()) return
      }
      const preview = previews.get(s)
      const token =
        id === 'slack'
          ? env['AGORA_SLACK_' + team + '_APP_TOKEN']
          : id === 'teams'
            ? env['AGORA_TEAMS_' + team + '_FLOW_URL']
            : null
      const interactive = (id === 'telegram' || !!token) && builtins.includes(p)
      const buttons = policy.primary(db, s) && interactive && (preview || pendingQuestions(team, s).length)
      if (!buttons) closeSocket(s)
      if (buttons && id === 'slack' && !(sockets.get(s)?.readyState <= 1)) {
        const current = () => db[team]?.[id] === s && active(team)
        const ws = await slackSocket(
          token,
          c,
          async value => {
            if (!current()) return
            let result
            try {
              result = await converse(team, s, value, current)
            } catch {
              result = '⚠️ Ask for a new preview.'
            }
            if (current() && result !== null) {
              queueReply(team, s, result)
              save()
            }
          },
          signal
        )
        if (!alive()) {
          ws.close()
          return
        }
        sockets.set(s, ws)
      }
      let undelivered = false
      if (s.outbox.length) {
        const message = s.outbox[0]
        try {
          const prefix = 'Team ' + team + ' · '
          if (buttons && preview && message === labels.decision + prefix + preview.preview)
            await p.send(c, marker + labels.decision + prefix + preview.text, signal, {
              code: preview.code,
              team,
              token
            })
          else
            await p.send(
              c,
              marker + (hasLabel(message) ? message : labels.update + message),
              signal,
              p.menu && s.inbound ? { menu: true, primary: policy.primary(db, s), chat: chatting.has(s) } : undefined
            )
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
      try {
        if (policy.primary(db, s)) await syncQuestions(p, c, team, s, signal, alive, interactive, token)
      } catch {
        if (!alive()) return
        // A question the provider rejects is retried on the next pass. It must not
        // stop the inbox from being read, or the user could never answer anything.
        undelivered = true
        s.status = 'Delivery or inbox error'
        save()
      }
      if (!alive() || (s.nextRead || 0) > Date.now()) return
      if (p.interval) s.nextRead = Date.now() + p.interval
      const messages = await p.read(c, { team, offset: s.offset }, signal)
      if (!alive()) return
      // Telegram timestamps button taps at receipt. A reply in the same poll
      // can look older than its tap. The update offset preserves actual order.
      messages.sort((a, b) => (a.offset != null && b.offset != null ? a.offset - b.offset : a.time - b.time))
      for (const m of messages) {
        if (!alive()) return
        if (m.offset > (s.offset || 0)) {
          s.offset = m.offset
          save()
        }
        if (!Number.isFinite(m.time) || m.time < s.since || !m.id || s.seen.includes(m.id)) continue
        const prefix = 'Agora ' + team + ':'
        if (typeof m.text !== 'string') continue
        const addressed = m.text.startsWith(prefix)
        const privateChat =
          builtins.includes(p) && (id === 'telegram' || id === 'slack' || (id === 'teams' && s.directions))
        if (!addressed && (!privateChat || ownMessage.test(m.text))) continue
        const text = (addressed ? m.text.slice(prefix.length) : m.text).trim()
        s.seen = [...s.seen.slice(-199), m.id]
        save()
        // Slack can deliver older chat messages after a Socket Mode button tap.
        if (id === 'slack' && m.time < writing.get(s)?.since) continue
        if (!text || text.length > 2400) continue
        let response
        try {
          response = await converse(team, s, text, alive)
        } catch (error) {
          // The same reason the built-in chat shows. Internal errors stay in the Agora terminal.
          const [status, reason] = failure(error)
          if (status >= 500) console.error('Chat plugin message failed:', error?.stack || error)
          response = '⚠️ ' + reason
        }
        if (!alive()) return
        if (response === null) continue
        queueReply(team, s, response)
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
  // A quick tick reaches only channels with an open conversation, question, approval or queued reply.
  // A channel's own interval, such as Slack's, still limits how often its inbox is read.
  const engaged = state =>
    chatting.has(state) ||
    writing.has(state) ||
    previews.has(state) ||
    followups.has(state) ||
    state.outbox.length > 0 ||
    prompts.get(state)?.size > 0
  async function tick(quick = false) {
    await Promise.allSettled(
      Object.entries(db).flatMap(([team, channels]) =>
        Object.entries(team.startsWith('$') ? {} : channels)
          .filter(([, state]) => !quick || engaged(state))
          .map(([id, state]) => pump(+team, id, state))
      )
    )
  }
  function remove(team) {
    if (!db[team]) return
    for (const [id, s] of Object.entries(db[team])) {
      controllers.get(team + '/' + id)?.abort()
      closeSocket(s)
    }
    delete db[team]
    if (db.$preferences) delete db.$preferences[team]
    save()
  }
  function canForward(team, provider, address) {
    const id = provider === 'email' ? 'outlook' : provider
    const p = plugins.get(id)
    const s = db[team]?.[id]
    if (!p || !s?.inbound || !active(team)) return false
    const c = config(p, team)
    return (
      Object.values(c).every(Boolean) &&
      address === (c.USER || c.EMAIL || c.CHAT) &&
      policy.matches(s, identity(p, team)) &&
      policy.primary(db, s)
    )
  }
  return { list, set, choose, notify, tick, remove, canForward }
}
module.exports = { create, builtins }
