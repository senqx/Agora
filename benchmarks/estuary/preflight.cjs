'use strict'
const cfg = require('../../src/models/registry.cjs'),
  { team } = require('./Estuary.json')
async function main() {
  const settings = cfg.load(),
    groups = new Map()
  for (const [index, member] of [null, ...team.members].entries()) {
    const a = member ? { id: index, role: team.roles[member.role].name } : null
    const choice = cfg.resolve(1, a, settings),
      key = JSON.stringify([choice.provider, choice.model])
    if (!groups.has(key)) groups.set(key, { ...choice, agents: [] })
    groups.get(key).agents.push('A' + String(index).padStart(2, '0'))
  }
  for (const { provider, endpoint, model, agents } of groups.values()) {
    const ids = await cfg.models({ name: provider, url: endpoint })
    if (!ids.includes(model)) throw Error('Missing ' + model + ' at ' + provider)
    console.log(provider, model, agents.join(' '))
    if (process.argv.includes('--chat')) {
      const token = cfg.auth(provider)
      const r = await fetch(endpoint + '/chat/completions', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(300000),
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        body: JSON.stringify({
          model,
          temperature: 0.25,
          max_tokens: 80,
          messages: [
            { role: 'system', content: 'Reply in plain text.' },
            { role: 'user', content: 'Is two plus two four? Begin with YES or NO and give a short reason.' }
          ]
        })
      })
      if (!r.ok) throw Error(provider + ' chat failed with HTTP ' + r.status)
      const result = (await r.json()).choices?.[0]
      if (
        typeof result?.message?.content !== 'string' ||
        !/^yes\b[\s:.,—-]*.{3,}/is.test(result.message.content.trim()) ||
        result.finish_reason === 'length'
      )
        throw Error('Check short text response support for ' + model)
      console.log('Short chat passed')
    }
  }
  console.log('Ready for 21 voters and A00. Model availability does not establish accuracy.')
}
main().catch(e => {
  console.error(e.cause?.code || e.message)
  process.exitCode = 1
})
