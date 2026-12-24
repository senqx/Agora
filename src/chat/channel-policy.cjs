'use strict'

// Operators are assigned by the local administrator. Never trust an operator
// name, role or team supplied in an inbound message.
const { createHash } = require('node:crypto')
const events = ['Ready for inspection', 'Waiting for input', 'Blocked', 'Stopped']

function identity(provider, config, operator = 'owner') {
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(operator)) throw Error('Invalid channel operator ID.')
  const account = provider.account?.(config) ?? config.USER ?? config.EMAIL?.toLowerCase() ?? config.CHAT
  const hash = value =>
    createHash('sha256')
      .update(JSON.stringify([provider.id, value]))
      .digest('hex')
  // A dedicated bot or chat can differ per team even for the same person.
  const principal = hash(account ?? operator)
  return { operator, principal, destination: hash([principal, config.CHAT]) }
}

function matches(state, who) {
  return state?.operator === who.operator && state.destination === who.destination
}

function primary(db, who) {
  return db.$primary?.[who.operator]?.principal === who.principal
}

function subscriptions(values = events) {
  if (!Array.isArray(values) || values.some(v => !events.includes(v))) throw Error('Invalid notification selection.')
  return events.filter(v => values.includes(v))
}

module.exports = { identity, matches, primary, subscriptions, events }
