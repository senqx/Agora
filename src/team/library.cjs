'use strict'
// Changes to a team's library: saving, proposing, approving, archiving, restoring and
// assigning documents. The hub supplies the views of the team and saves the result.
const { requireThat } = require('../server/web.cjs')
const { goodText } = require('./setup.cjs')
const storage = require('../storage/storage.cjs')
const idLabel = i => 'A' + String(i).padStart(2, '0')
function libraryCommand(t, c, { shelf, teamPeople, storeTeams }) {
  let lib = structuredClone(t.library || { revision: 0, docs: [] })
  requireThat(c.revision === lib.revision, 'Library changed. Reopen the library to see the latest version.')
  const name = typeof c.name === 'string' ? c.name.trim() : ''
  requireThat(/^[^<>:"/\\|?*\x00-\x1F]{1,110}\.md$/i.test(name), 'Choose a Markdown filename without path separators.')
  let doc = lib.docs.find(x => x.name.toLowerCase() === name.toLowerCase())
  if (!doc) {
    requireThat(['skill', 'note'].includes(c.kind) && ['save', 'propose'].includes(c.op), 'Unknown document.')
    doc = { name, kind: c.kind, versions: [] }
    lib.docs.push(doc)
  }
  const time = new Date().toISOString()
  if (c.op === 'assign') {
    requireThat(doc.kind === 'skill' && doc.versions.length && !doc.archived, 'Only published skills can be assigned.')
    const view = shelf(t)
    requireThat(
      c.meshVersion === view.meshVersion && c.policy === view.policy,
      'Team changed. Reopen the library before assigning skills.'
    )
    const valid = {
      agents: view.people.map(a => a.pet ?? a.id),
      groups: view.groups.map(g => g.id),
      roles: view.roles
    }
    const targets = {}
    for (const [key, allowed] of Object.entries(valid)) {
      const ids = c.targets?.[key]
      requireThat(
        Array.isArray(ids) && ids.length <= allowed.length && ids.every(id => allowed.includes(id)),
        'Choose valid targets from this team.'
      )
      targets[key] = [...new Set(ids)]
    }
    doc.targets = targets
  } else if (c.op === 'approve' || c.op === 'reject') {
    requireThat(doc.pending, 'No pending proposal.')
    if (c.op === 'approve') doc.versions.push({ ...doc.pending, approved: time })
    delete doc.pending
    if (!doc.versions.length) lib.docs.splice(lib.docs.indexOf(doc), 1)
  } else {
    requireThat(!doc.pending, 'Review the open proposal first.')
    if (c.op === 'archive' || c.op === 'unarchive') {
      doc.archived = c.op === 'archive'
    } else if (c.op === 'propose') {
      const a = teamPeople(t).find(x => x.id === c.agent)
      requireThat(a, 'Select a team member.')
      const author = idLabel(a.id) + ' · ' + a.role
      const text =
        c.text ||
        [
          '# ' + name.slice(0, -3),
          '',
          '## When to use',
          'Use during ' + a.role + ' work for ' + t.name + '.',
          '',
          '## Steps',
          '1. ' + (a.brief || 'Confirm the assignment and expected outcome.'),
          '2. Record a concrete example and the result you expect.',
          '3. Compare the actual result with the example. Report any difference.',
          '',
          '## Handoff',
          'Share the result and unresolved questions with the orchestrator.'
        ].join('\n')
      requireThat(goodText(text, 65536), 'Enter up to 65,536 characters.')
      doc.pending = { text, author, time, pet: a.pet || a.id, agent: a.id }
    } else if (c.op === 'save') {
      requireThat(goodText(c.text, 65536), 'Enter up to 65,536 characters.')
      doc.versions.push({ text: c.text, author: 'You', time })
    } else if (c.op === 'restore') {
      let old = doc.versions[c.version - 1]
      requireThat(Number.isInteger(c.version) && !!old, 'Unknown version.')
      doc.versions.push({ text: old.text, author: 'You · restored v' + c.version, time })
    } else throw Error('Unknown library action.')
  }
  lib.revision++
  const prev = t.library
  t.library = lib
  try {
    storage.publish(shelf(t))
    storeTeams()
  } catch (e) {
    t.library = prev
    storage.publish(shelf(t))
    throw e
  }
  return shelf(t)
}
module.exports = { libraryCommand }
