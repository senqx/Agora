'use strict'
// Which model serves a seat for a given kind of work.
function selectRuntime(session, actor, ballot, type) {
  const writing =
    !ballot &&
    session.implementation &&
    (['Patch', 'Contribution', 'Acceptance scenarios', 'Implementation', 'Layout'].includes(type) ||
      (session.authorPolicy === 'single-v1' &&
        [
          'Delivery plan',
          'Documentation',
          'Stage plan',
          'Proposal',
          'Design',
          'Task revision',
          'Exploratory QA'
        ].includes(type)))
  const assigned = writing ? session.implementation : session.assignments.find(s => s.actor === actor)
  return { ...assigned, actor, mode: ballot ? 'vote' : writing ? 'implementation' : 'team' }
}
// The same seat can draft tests on the implementation model and then vote on
// its own smaller model. A human-readable ticket title is never a routing key.
function eventModel(session, { actor, type, workType }) {
  const writing = [
    'Submitted',
    'Working',
    'Repair',
    'Invalid tests',
    'Verifying tests',
    'Test verification',
    'Invalid contribution',
    'Invalid patch'
  ]
  return selectRuntime(session, actor, false, workType || (writing.includes(type) ? 'Implementation' : type)).model
}
module.exports = { selectRuntime, eventModel }
