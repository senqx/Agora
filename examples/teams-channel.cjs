'use strict'

// Optional Agora channel: a private Microsoft Teams channel whose only member is the operator.
// Agora reads the operator's posts there and replies in the same channel through Microsoft Graph.
//
// Load it with AGORA_CHANNEL_MODULES=/absolute/path/to/examples/teams-channel.cjs and set, for team 4:
//   AGORA_TEAMS_CHANNEL_4_TEAM     ID of the Teams team (its Microsoft 365 group)
//   AGORA_TEAMS_CHANNEL_4_CHANNEL  ID of the private channel, 19:...@thread.tacv2
//   AGORA_TEAMS_CHANNEL_4_USER     Microsoft Entra object ID of the operator
//
// The delegated sign-in comes from a JSON token file with access_token, refresh_token, client_id,
// tenant_id and expires_at in Unix seconds. The default is ~/.config/microsoft-graph/token.json.
// Set AGORA_TEAMS_CHANNEL_TOKEN_FILE for another file. The token needs ChannelMessage.Read.All,
// ChannelMessage.Send and ChannelMember.Read.All.
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const graph = 'https://graph.microsoft.com/v1.0'
const tokenFile =
  process.env.AGORA_TEAMS_CHANNEL_TOKEN_FILE || path.join(os.homedir(), '.config', 'microsoft-graph', 'token.json')
// Agora posts as the operator, so its own messages come back on read. A card post has no text. Earlier text
// posts start with the marker, an optional label and the team, for example "🤖 Agora · 🧭 Menu · Team 4 · …",
// or with the label alone, and are never read as instructions.
const ownMessage =
  /^(?:🤖 Agora · )?(?:(?:🔔 Update|📌 Team question|📌 Answer question|📝 Project decision|🧭 Menu|🧭 Agora menu|💬 Orchestrator chat) · |💬 )?Team \d+ · /u
const marker = '🤖 Agora · '
// Teams shows Agora's posts under the operator's name, so each one is a full-width Adaptive Card. Its border
// shows where the message starts and ends, and a colored header names the purpose. Cards here only display
// text. You answer with an ordinary post.
const headerStyles = { '🔔': 'accent', '📌': 'warning', '📝': 'attention', '🧭': 'emphasis', '💬': 'accent' }
const posted = new Set()

async function accessToken(signal) {
  const saved = JSON.parse(fs.readFileSync(tokenFile, 'utf8'))
  if (saved.access_token && saved.expires_at * 1000 > Date.now() + 120000) return saved.access_token
  const res = await fetch('https://login.microsoftonline.com/' + saved.tenant_id + '/oauth2/v2.0/token', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    body: new URLSearchParams({
      client_id: saved.client_id,
      grant_type: 'refresh_token',
      refresh_token: saved.refresh_token,
      scope: 'https://graph.microsoft.com/.default offline_access'
    })
  })
  if (!res.ok) throw Error('The Microsoft sign-in expired. Sign in again.')
  const fresh = await res.json()
  const next = {
    ...saved,
    access_token: fresh.access_token,
    refresh_token: fresh.refresh_token || saved.refresh_token,
    expires_at: Date.now() / 1000 + fresh.expires_in - 60
  }
  // Other tools can share this file, so the rotated refresh token is written back in one step.
  const temporary = tokenFile + '.' + process.pid + '.tmp'
  fs.writeFileSync(temporary, JSON.stringify(next, null, 2), { mode: 0o600 })
  fs.renameSync(temporary, tokenFile)
  return next.access_token
}

async function request(method, route, signal, body) {
  const res = await fetch(graph + route, {
    method,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    headers: { Authorization: 'Bearer ' + (await accessToken(signal)), 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body)
  })
  if (!res.ok) throw Error('Microsoft Graph returned HTTP ' + res.status)
  return res.json()
}

const channelPath = c => '/teams/' + encodeURIComponent(c.TEAM) + '/channels/' + encodeURIComponent(c.CHANNEL)

const plain = html =>
  html
    .replace(/<br\s*\/?>|<\/p>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&')
    .trim()

// Each line is a rich text block, which shows the text exactly as written. An empty line becomes extra
// space before the next one.
function card(text) {
  const rest = text.startsWith(marker) ? text.slice(marker.length) : text
  const label = /^(?:🔔|📌|📝|🧭|💬)[^·\n]* · /u.exec(rest)?.[0] || ''
  const lines = rest.slice(label.length).split('\n')
  const header = {
    type: 'TextBlock',
    text: '🤖 Agora' + (label ? ' · ' + label.slice(0, -3) : ''),
    weight: 'Bolder',
    wrap: true
  }
  return {
    type: 'AdaptiveCard',
    version: '1.4',
    msteams: { width: 'Full' },
    body: [
      { type: 'Container', style: headerStyles[Array.from(label)[0]] || 'emphasis', bleed: true, items: [header] },
      ...lines.flatMap((line, i) =>
        line.trim()
          ? [
              {
                type: 'RichTextBlock',
                inlines: [{ type: 'TextRun', text: line }],
                spacing: i && !lines[i - 1].trim() ? 'Medium' : 'None'
              }
            ]
          : []
      )
    ]
  }
}

module.exports = {
  id: 'teams_channel',
  name: 'Teams private channel',
  fields: ['TEAM', 'CHANNEL', 'USER'],
  // Teams authenticates every sender, so this channel can answer team questions and approve projects.
  directions: true,
  async verify(c, signal) {
    const channel = await request('GET', channelPath(c) + '?$select=membershipType', signal)
    const members = await request('GET', channelPath(c) + '/members', signal)
    if (
      channel.membershipType !== 'private' ||
      members['@odata.nextLink'] ||
      members.value?.length !== 1 ||
      members.value[0].userId !== c.USER
    )
      throw Error('Use a private channel whose only member is the operator.')
  },
  async send(c, text, signal) {
    const id = crypto.randomUUID()
    const message = await request('POST', channelPath(c) + '/messages', signal, {
      body: { contentType: 'html', content: '<attachment id="' + id + '"></attachment>' },
      attachments: [{ id, contentType: 'application/vnd.microsoft.card.adaptive', content: JSON.stringify(card(text)) }]
    })
    posted.add(message.id)
    // Reads cover only the latest posts, so older IDs are no longer needed.
    if (posted.size > 500) posted.delete(posted.values().next().value)
  },
  // Every post from the operator is addressed to this team. Agora's own messages return empty text.
  async read(c, state, signal) {
    const prefix = 'Agora ' + state.team + ':'
    const page = await request('GET', channelPath(c) + '/messages?$top=10&$expand=replies', signal)
    return page.value
      .flatMap(m => [m, ...(m.replies || [])])
      .filter(m => m.messageType === 'message' && !m.deletedDateTime && m.from?.user?.id === c.USER)
      .map(m => {
        const text = plain(m.body?.content || '')
        return {
          id: m.id,
          time: Date.parse(m.createdDateTime),
          text: !text || posted.has(m.id) || ownMessage.test(text) ? '' : text.startsWith(prefix) ? text : prefix + ' ' + text
        }
      })
  }
}
