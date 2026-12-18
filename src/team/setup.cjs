'use strict'
// Draft teams: the setup conversation, suggested roles and the admission check before launch.
const { requireThat } = require('../server/web.cjs')
const { make, methods, fullGate } = require('./simulator.cjs')
const domains = [
  [
    'Software',
    'software',
    'What should the team deliver first? You can also describe a specific feature.',
    ['A working prototype', 'A tested release', 'A performance improvement']
  ],
  [
    'Research',
    'research',
    'Which research deliverable would help you most right now?',
    ['A literature review', 'A reproducible analysis', 'A decision memo']
  ],
  [
    'Writing',
    'writing',
    'What should we write first, and who will read it?',
    ['A draft for review', 'A publication-ready article', 'A practical guide']
  ],
  [
    'Operations',
    'operations',
    'Which recurring process should the team take over first?',
    ['Triage incoming requests', 'Prepare weekly updates', 'Check a handoff']
  ],
  [
    'General',
    'general',
    'What first result would tell you that the team is useful?',
    ['A small pilot', 'An implementation plan', 'A finished deliverable']
  ]
]
function domain(text) {
  let scores = [
    /\b(?:software|game|app|html|website|code|engine|backend|frontend|python|api|application|debug|programming)\b|c\+\+/gi,
    /\b(?:research|study|data|analysis|findings|evidence|papers|dataset|experiment)\b/gi,
    /\b(?:write|writing|content|book|blog|marketing|articles?|newsletter|edit|publication)\b/gi,
    /\b(?:operations|support|requests|schedule|tickets|triage|inbox|reporting|meetings)\b/gi
  ].map(r => (text.match(r) || []).length)
  return Math.max(...scores) ? scores.indexOf(Math.max(...scores)) : 4
}
function planFor(t) {
  let a = t.answers || {},
    text = [a.goal || t.purpose, a.first, a.focus].join(' '),
    i = domains.findIndex(x => x[0] === a.kind)
  if (i < 0) i = domain(text)
  const d = domains[i],
    proposal = suggestion(d[1])
  if (i === 3) {
    const names = ['Process specialist', 'Operator', 'Quality reviewer', 'Analyst'],
      work = [
        'own the handoff and correct workflow gaps',
        'process each request against the agreed steps',
        'check exceptions and missed work',
        'track bottlenecks and trends'
      ]
    proposal.forEach((r, j) => Object.assign(r, { name: names[j], work: work[j] }))
  }
  const risk = [a.focus, a.first, a.goal || t.purpose].filter(Boolean).join(' ')
  let emphasis = 'balanced',
    why = 'The largest group produces the work. Separate reviewers check it independently.'
  if (/security|privacy|sensitive|confidential/i.test(risk)) {
    emphasis = 'audit'
    proposal[2].name = 'Privacy reviewer'
    proposal[2].work = 'check access boundaries and handling of sensitive information'
    why = 'I’ve assigned extra reviewers to check privacy and access before delivery.'
  } else if (/quality|accuracy|test|bug|correct|error|evidence|reliable|reliability|mistake|fact|source/i.test(risk)) {
    emphasis = 'quality'
    why = 'I’ve shifted two seats from production to independent checks because you emphasized quality.'
  } else if (/fast|speed|deadline|quick|delivery|performance/i.test(risk)) {
    emphasis = 'speed'
    why = 'I’ve reserved more seats for producing work while keeping a separate review group.'
  } else if (/design|experience|readability|audience|clarity|usability/i.test(risk)) {
    emphasis = 'audience'
    why = 'I’ve given more seats to the group responsible for how people use the result.'
  }
  let lean = /budget|low cost|cheap|smallest|lean|minim|cost|small team/i.test(risk)
  let large = !lean && /large|complex|enterprise|huge|multiple|scale|parallel|production|release/i.test(text)
  let n = large ? 21 : minSize
  let counts = {
    balanced: [6, 4, 3, 2],
    audit: [4, 3, 6, 2],
    quality: [4, 5, 4, 2],
    speed: [8, 3, 2, 2],
    audience: [5, 3, 2, 5]
  }[emphasis]
  let total = 0
  proposal.forEach((r, j) => {
    r.count = j === 3 ? n - total : Math.round((n * counts[j]) / 15)
    total += r.count
  })
  if (i === 0) {
    if (/database|sql|storage|persistence/i.test(text))
      proposal[0].work = 'implement the application and verify data persistence and recovery'
    if (/keyboard|screen reader|accessib/i.test(text))
      Object.assign(proposal[3], {
        name: 'Accessibility designer',
        work: 'check keyboard navigation, focus and readable labels'
      })
    else if (/\b(?:api|backend|server)\b/i.test(text) && !/frontend|interface|screen|design/i.test(text))
      Object.assign(proposal[3], { name: 'API designer', work: 'define request, response and error contracts' })
  }
  if (large) why += ' I suggest 21 voters for the broader scope.'
  else why += ' I suggest ' + n + ' voters, the smallest odd roster that passes our current simulation.'
  return { proposal, why, d }
}
function conversation(t) {
  let a =
      t.answers ||
      (t.channel
        ? { goal: t.purpose, model: t.model, contact: t.channel === 'chat' ? 'In-app chat' : 'Task inbox' }
        : {}),
    p = planFor(t)
  const scope = {
    Software: 'I’ll start with engineering and independent testing.',
    Research: 'I’ll separate research from checking the evidence.',
    Writing: 'I’ll give drafting and editing to different agents.',
    Operations: 'I’ll separate routine work from exception handling.',
    General: 'I’ll start with a general-purpose team.'
  }
  let milestone = a.first?.length > 90 ? a.first.slice(0, 87) + '…' : a.first
  let prompts = [
    ['goal', 'What would you like your team to accomplish?', [], 1200],
    ['kind', 'Which kind of work best describes the team?', domains.map(x => x[0]), 40],
    ['first', scope[p.d[0]] + ' ' + p.d[2], p.d[3], 600],
    [
      'focus',
      'For “' + (milestone || 'the first result') + '”, what should I prioritize when dividing up the work?',
      ['Accuracy and testing', 'Fast delivery', 'Low cost', 'Privacy', 'Balanced'],
      500
    ],
    [
      'model',
      p.why.split('. ')[0] + '. Which model should the agents use to start? You can decide later.',
      ['Local model', 'ChatGPT', 'Decide later'],
      60
    ],
    [
      'contact',
      'How would you like to reach me after launch? Use chat for updates and commands, or the inbox to submit tasks with priorities.',
      ['In-app chat', 'Task inbox'],
      40
    ]
  ].filter(([key]) => key !== 'kind' || domain(a.goal || '') === 4 || a.kind)
  let rows = prompts.map(([key, question, choices, limit]) => ({ key, question, choices, limit, value: a[key] || '' }))
  return { rows, why: p.why, kind: p.d[0] }
}
function answer(t, c) {
  if (c.key === 'contact' && !c.value) c = { ...c, value: 'In-app chat' }
  t.answers ??= t.channel
    ? { goal: t.purpose, model: t.model, contact: t.channel === 'chat' ? 'In-app chat' : 'Task inbox' }
    : {}
  let rows = conversation(t).rows,
    q = rows.find(x => x.key === c.key)
  if (c.key === 'kind' && !q && t.channel)
    q = { value: 'auto', key: 'kind', choices: domains.map(x => x[0]), limit: 40 }
  requireThat(
    q && (q.value || q === rows.find(x => !x.value)) && goodText(c.value, q.limit),
    'Please answer the current question.'
  )
  const value = c.value.trim()
  if (['contact', 'kind'].includes(q.key)) requireThat(q.choices.includes(value), 'Select a listed answer.')
  if (q.value !== value && t.members.length && q.key !== 'contact') t.members.forEach(x => (x.ready = false))
  if (q.key === 'goal' && q.value !== value) delete t.answers.kind
  t.answers[q.key] = value
  if (q.key === 'goal') t.purpose = value
  if (q.key === 'model') t.model = value === 'Decide later' ? 'Local model' : value
  t.channel = conversation(t).rows.some(x => !x.value) ? '' : t.answers.contact === 'In-app chat' ? 'chat' : 'inbox'
}
const goodText = (x, n) => typeof x === 'string' && x.trim().length > 0 && x.length <= n
const roleKey = x =>
  x
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
function freeRole(x) {
  return goodText(x, 36) && roleKey(x) !== 'orchestrator'
}
const palette = ['#4485ed', '#a16fe8', '#df7837', '#15a583', '#dd5985', '#bb952f']
function suggestion(goal) {
  let roles = ['Specialist', 'Reviewer', 'Tester', 'Analyst'],
    work = [
      'produce a solution',
      'check the proposed work against the brief',
      'test edge cases',
      'analyze constraints and risks'
    ]
  if (/\b(software|game|code|app|build|engine|developer|c\+\+|python|website|api)\b/i.test(goal)) {
    roles = ['Engineer', 'Tester', 'Code reviewer', 'Designer']
    work = [
      'implement a maintainable solution',
      'reproduce defects and verify fixes',
      'review correctness and regressions',
      'evaluate usability and consistency'
    ]
  } else if (/research|study|data|analysis|findings/i.test(goal)) {
    roles = ['Researcher', 'Analyst', 'Fact checker', 'Editor']
    work = [
      'develop and revise findings',
      'check data and assumptions',
      'verify claims and sources',
      'structure the results clearly'
    ]
  } else if (/writing|write|content|book|blog|marketing/i.test(goal)) {
    roles = ['Writer', 'Editor', 'Fact checker', 'Reader']
    work = ['draft and revise content', 'check clarity and structure', 'verify factual claims', 'evaluate audience fit']
  }
  return roles.map((name, i) => ({ name, color: palette[i], work: work[i] }))
}
function buildRoster(t) {
  const n = t.members.length,
    s = make(n)
  s.methodRisk = 0
  s.names = ['Base family']
  s.groups = [10]
  s.roles = t.roles.map(x => x.name)
  s.colors = t.roles.map(x => x.color)
  s.kinds = s.roles.map(x => (/test|check|quality|bug/i.test(x) ? 0 : 1))
  s.tasks = ['Delivery']
  s.task = 0
  s.agents = t.members.map((a, i) => ({
    id: i + 1,
    pet: a.pet ?? i + 1,
    role: a.role,
    g: 0,
    p: [75],
    repair: [75],
    bad: false,
    brief: a.brief,
    method: i % methods.length,
    effort: a.effort,
    model: t.model
  }))
  return {
    s,
    role: t.repairRole,
    limit: 4,
    repair: 75,
    floor: true,
    paused: false,
    jobs: [],
    messages: [],
    seq: 0,
    revision: 0
  }
}
function minimumSize() {
  for (let n = 1; n <= 101; n += 2) {
    let d = buildRoster({
      members: Array.from({ length: n }, () => ({ role: 0, brief: 'Review', effort: 0 })),
      model: 'Base',
      roles: [{ name: 'Reviewer', color: palette[0] }],
      repairRole: 0
    })
    if (fullGate(d.s, d).pass) return n
  }
}
const minSize = minimumSize()
function assessDraft(t) {
  const n = t.members.length,
    ready = t.members.filter(a => a.ready).length
  let reason = !t.channel
    ? 'Set up your orchestrator.'
    : !t.roles.length
      ? 'Choose a structure or create a role.'
      : n < minSize
        ? 'Add ' + (minSize - n) + ' more voting agents to reach the minimum.'
        : !(n % 2)
          ? 'Add or remove one voter to avoid ties.'
          : !t.members.some(a => a.role === t.repairRole)
            ? 'Assign an agent to the repair role.'
            : ready !== n
              ? 'Initialize ' + (n - ready) + ' remaining agents.'
              : ''
  let score = null
  if (!reason) {
    let d = buildRoster(t)
    let g = fullGate(d.s, d)
    score = g.worst.floor
    if (!g.pass) reason = 'Below 95% modeled reliability.'
  }
  return { minSize, n, ready, reason, score }
}
module.exports = { planFor, conversation, answer, goodText, freeRole, buildRoster, minSize, assessDraft, palette }
