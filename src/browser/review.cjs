'use strict'
const checks = require('./checks.cjs')
// Serialized into generated pages. See src/browser/injected/grid.cjs.
const { rowAdapter, uiRuntime, probe } = require('./injected/grid.cjs')
const str = maxLength => ({ type: 'string', minLength: 1, maxLength })
const record = properties => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false
})
const schema = (name, shape) => ({ type: 'json_schema', json_schema: { name, strict: true, schema: record(shape) } })
const review = schema('review', {
  vote: { type: 'string', enum: ['YES', 'NO'] },
  reason: str(240),
  excerpt: { type: 'string', maxLength: 80 }
})
const plan = actors =>
  schema('plan', {
    plan: str(480),
    interface: record({
      container: str(24),
      itemClass: str(24),
      value: str(24),
      reset: str(24),
      theme: str(24),
      status: str(24)
    }),
    tasks: {
      type: 'array',
      minItems: Math.min(2, actors.length),
      maxItems: Math.min(2, actors.length),
      items: record({
        owner: { type: 'integer', enum: actors.map(a => a.id) },
        title: str(90),
        work: str(320),
        after: { type: 'array', maxItems: 0, items: { type: 'integer' } }
      })
    }
  })
function generalPlan(actors) {
  const format = plan(actors)
  const shape = format.json_schema.schema
  delete shape.properties.interface
  shape.required = shape.required.filter(x => x !== 'interface')
  shape.properties.tasks.items.properties.after.maxItems = Math.min(5, actors.length - 1)
  shape.properties.tasks.minItems = 1
  shape.properties.tasks.maxItems = Math.min(6, actors.length)
  return format
}
const scenario = schema('scenario', {
  name: str(48),
  clicks: { type: 'array', maxItems: 24, items: str(40) },
  assertion: { type: 'string', enum: ['text', 'count'] },
  selector: str(50),
  expected: str(80)
})
function compile(text) {
  const item = JSON.parse(text)
  if (!Array.isArray(item.clicks) || !item.clicks.every(x => typeof x === 'string'))
    throw Error('Expected a list of selectors')
  if (
    !['count', 'text'].includes(item.assertion) ||
    typeof item.expected !== 'string' ||
    (item.expected !== 'unchanged' && item.assertion === 'count' && !/^\d+$/.test(item.expected))
  )
    throw Error('Invalid assertion')
  if (
    [...item.clicks, item.selector].some(x => /^#selector(?:-?\d+)?$/i.test(x)) ||
    item.expected === 'exact text' ||
    item.name === 'case title'
  )
    throw Error('Replace example placeholders')
  if ([...item.clicks, item.selector].some(x => /\.(?:md|json|html)(?::\d+)?$/i.test(x)))
    throw Error('A workspace file is not a CSS selector')
  if (item.assertion === 'count' && /^#[\w-]+$/.test(item.selector) && Number(item.expected) > 1)
    throw Error('One unique ID cannot identify several elements. Count repeated children instead.')
  if (item.expected === 'unchanged' && item.clicks.length)
    return checks.parse(
      JSON.stringify([
        {
          name: item.name,
          steps: [
            ['remember', item.selector, item.assertion],
            ...item.clicks.map(sel => ['click', sel]),
            ['unchanged', item.selector, item.assertion]
          ]
        }
      ])
    )[0]
  const last = [item.assertion, item.selector, item.assertion === 'count' ? Number(item.expected) : item.expected]
  return checks.parse(JSON.stringify([{ name: item.name, steps: [...item.clicks.map(s => ['click', s]), last] }]))[0]
}
function interfaceSelectors(spec) {
  const used = new Set()
  function identifier(value) {
    const stem = String(value || '')
      .replace(/^[.#]/, '')
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 28)
    if (!stem) throw Error('Empty interface identifier')
    const base = /^[a-z]/i.test(stem) ? stem : 'el-' + stem
    let name = base,
      i = 2
    while (used.has(name)) name = base + i++
    used.add(name)
    return name
  }
  const id = x => '#' + identifier(x)
  const container = id(spec.container)
  return [
    container,
    container + ' .' + identifier(spec.itemClass),
    id(spec.value),
    id(spec.reset),
    id(spec.theme),
    id(spec.status)
  ]
}
function contract(selectors) {
  if (
    !Array.isArray(selectors) ||
    selectors.length < 3 ||
    selectors.length > 8 ||
    selectors.some(x => !/^#[a-zA-Z][a-zA-Z0-9_-]*(?: \.[a-zA-Z][a-zA-Z0-9_-]*)?$/.test(x)) ||
    new Set(selectors).size !== selectors.length
  )
    throw Error('Supply distinct CSS IDs and optional child classes in selectors.')
  return selectors.join(', ')
}
function rubric(question) {
  if (question.startsWith('Should the author repair'))
    return 'Decide whether another correction is warranted. A repairable defect supports a repair. Identify the broken behavior. Neither outcome authorizes release.'
  if (question.startsWith('Is this division'))
    return 'Check whether responsibilities have owners, are compatible and cover the requested behavior together. Identify a missing behavior or a specific conflict if present. This is planning, code is due later.'
  if (question.startsWith('Is the scope'))
    return 'Check only whether this one assignment is actionable and consistent with its part of the goal.'
  if (question.startsWith('Does version'))
    return 'Check actual behavior against requirements. A failed mandatory check prevents handoff.'
  return 'Check only the work requested in the question. Describe any concrete counterexample.'
}
async function authorTests(testers, ask, notes, emit, selectors = []) {
  const format = structuredClone(scenario)
  if (selectors.length) {
    contract(selectors)
    const fields = format.json_schema.schema.properties
    fields.selector = fields.clicks.items = { type: 'string', enum: selectors }
  }
  const settled = await Promise.allSettled(
    testers.slice(0, 8).map(async (a, i) => {
      const focus = [
        'initial rendered item count, include empty slots',
        'initial numeric value before interaction',
        'item count after reset',
        'theme switch preserves initial numeric value',
        'restart after a change',
        'an edge case',
        'a second normal action',
        'theme change'
      ][i]
      emit('Preparing', 'Writing an executable check for ' + focus, { actor: a.id, stage: focus })
      const instruction =
        'Write one executable browser test for ' +
        focus +
        '. Each case starts fresh. Use only selectors from the contract. Return JSON with fields name, clicks, assertion, selector and expected. Use real element IDs and literal expected values. clicks is an ordered array of CSS selectors to click, empty for load. Assertion text checks exact trimmed text, count checks how many elements match. Write expected as a string. Calculate the expected result yourself. Use no code or prose.'
      const own = structuredClone(format)
      if (selectors.length === 6 && i < 4) {
        const fields = own.json_schema.schema.properties
        const target = i % 2 === 0 ? selectors[1] : selectors[2]
        fields.assertion.enum = [i % 2 === 0 ? 'count' : 'text']
        fields.selector = { type: 'string', enum: [target] }
        fields.clicks = {
          type: 'array',
          items: { type: 'string', enum: [selectors[i === 2 ? 3 : 4]] },
          minItems: i < 2 ? 0 : 1,
          maxItems: i < 2 ? 0 : 1
        }
        fields.expected = i >= 2 ? { type: 'string', enum: ['unchanged'] } : { type: 'string', pattern: '^[0-9]{1,6}$' }
      }
      let err =
        i >= 2 && selectors.length === 6
          ? '\nCompare the state before and after the control. Use unchanged for invariant values.'
          : ''
      for (let n = 0; n < 3; n++) {
        const text = await ask(
          n === 2 ? testers[0] : a,
          instruction + '\nContract selectors: ' + selectors.join(', ') + '\n' + notes + err,
          620,
          false,
          undefined,
          false,
          0,
          { format: own, independentTest: true }
        )
        try {
          const c = compile(text)
          emit('Test drafted', JSON.stringify(c), { actor: n === 2 ? testers[0].id : a.id })
          return c
        } catch (e) {
          err = '\nFix invalid test. ' + e.message + ' Use only specified fields.'
        }
      }
      throw Error('No usable executable test from A' + a.id)
    })
  )
  const failed = settled.find(x => x.status === 'rejected')
  if (failed) throw failed.reason
  return JSON.stringify(checks.parse(JSON.stringify(settled.map(x => x.value))))
}
async function recheck(actors, source, html, signal, run, emit) {
  const suite = checks.parse(source),
    results = new Map()
  // One isolated frame per reviewer, execute in browser batches of up to eight.
  for (let start = 0; start < actors.length; start += 8) {
    signal.throwIfAborted()
    const group = actors.slice(start, start + 8)
    const tests = group.map((a, k) => suite[(start + k) % suite.length])
    const observed = await run(JSON.stringify(tests), html, signal)
    if (observed.length !== group.length) throw Error('Missing independent checks')
    group.forEach((a, k) => {
      const r = observed[k]
      results.set(a.id, r)
      emit('Verification', r.name + ' · ' + (r.passed ? 'passed' : r.error || 'failed'), { actor: a.id })
    })
  }
  return results
}
const summary = schema('draft', { output: str(680) })
function bindRequirements(proposal, criteria) {
  const list = String(criteria || '')
    .split(';')
    .map(s => s.trim())
    .filter(Boolean)
  return { ...proposal, plan: proposal.plan + '\nIntegration acceptance checklist: ' + list.join('; ') }
}
function extractSection(source, tag) {
  const text = source
    .replace(/^\x60{3}[^\n]*\n/, '')
    .replace(/\x60{3}$/, '')
    .trim()
  const marker = new RegExp('<' + tag + '\\b[^>]*>', 'i')
  let code = text
  const open = marker.exec(text)
  if (open) code = text.slice(open.index + open[0].length)
  else if (/<html\b/i.test(text) && tag !== 'body') return ''
  code = code.split(new RegExp('</' + tag + '\\s*>', 'i'))[0]
  if (tag === 'body') {
    code = code
      .replace(/<!doctype[^>]*>|<\/?(?:body|html)\b[^>]*>/gi, '')
      .replace(/<(script|style|head)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi, '')
    if (!/<[a-z]/i.test(code)) return ''
  }
  return /<\/?(script|html|body|style)\b/i.test(code) ? '' : code.trim()
}
async function assemble({ ask, author, designer, plan, suite, design, parts, last, feedback, emit }) {
  const compact =
    plan.slice(
      plan.indexOf('Integration acceptance checklist:') < 0 ? 0 : plan.indexOf('Integration acceptance checklist:')
    ) +
    '\nAcceptance checks: ' +
    suite +
    '\n' +
    design.slice(0, 700)
  const build = async (agent, tag, instruction, context, limit) => {
    emit('Preparing', 'Building ' + tag, { actor: agent.id, stage: tag })
    const previous = last
      ?.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>', 'i'))?.[1]
      ?.split('<script')[0]
    const assignment =
      tag === 'body'
        ? compact.slice(compact.indexOf('Required selectors'), compact.indexOf('Acceptance checks:'))
        : tag === 'style'
          ? design.slice(0, 300)
          : compact
    const fragment = tag === 'body'
    const shape = fragment
      ? schema('markup', {
          heading: str(140),
          output: str(180),
          controls: str(280),
          emptyContainer: str(120),
          status: str(120)
        })
      : schema('section', { source: str(tag === 'script' ? 10000 : 3000) })
    const prompt = fragment
      ? 'Return five HTML fragments as JSON fields. heading contains title, output contains numeric readout, controls contains buttons, emptyContainer contains ONLY the empty wrapper without repeated items, status contains feedback area. Use exact IDs. Repeated items are rendered by the script. ' +
        assignment
      : 'Return JSON with one field source. Its value must contain only the inner ' +
        tag +
        ' code as a string. Omit outer ' +
        tag +
        ' tags, reasoning, Markdown and explanations. ' +
        instruction +
        '\n' +
        assignment +
        '\n' +
        context +
        (previous ? '\nPrevious section:\n' + previous + '\nRepair findings: ' + feedback.slice(-1600) : '')
    let reason = ''
    for (let i = 0; i < 2; i++) {
      let text
      try {
        text = await ask(agent, prompt + reason, limit, false, undefined, false, 0, {
          section: tag,
          independentTest: true,
          format: shape
        })
      } catch (e) {
        if (!/Empty or truncated/.test(e.message) || i) throw e
        reason = '\nPrevious response was truncated. Use compact code with no comments or repetition.'
        continue
      }
      try {
        const data = JSON.parse(text)
        text = fragment
          ? ['heading', 'output', 'controls', 'emptyContainer', 'status'].map(k => data[k]).join('\n')
          : data.source || text
      } catch {
        // Use the raw text when the reply is not JSON.
      }
      const code = extractSection(text, tag)
      if (!code) {
        emit('Incomplete section', text, { actor: agent.id, section: tag })
        reason = '\nReturn only the requested section.'
        continue
      }
      emit('Contribution', code, { actor: agent.id, section: tag })
      return code
    }
    throw Error('Could not assemble ' + tag + ' section')
  }
  const body = await build(
    author,
    'body',
    'Produce semantic static HTML only. Preserve the IDs. Repeated children can be populated by JavaScript. No style, script or inline event handlers. Keep under 350 tokens.',
    '',
    1200
  )
  const jobs = await Promise.allSettled([
    build(
      designer,
      'style',
      'CSS only. Keep rules short. Target the supplied HTML. Make the UI responsive with light and dark themes. Use body.dark for dark mode. Keep under 400 tokens.',
      body,
      1100
    ),
    build(
      author,
      'script',
      'Write only classic JavaScript to make the supplied HTML fully functional. Use body.dark for dark mode. Create all repeated children dynamically using a for-loop. Never list them individually. Initialize on load. Keep under 1800 tokens.',
      'HTML:\n' + body + '\nEngineering notes:\n' + parts.slice(0, 1400),
      3500
    )
  ])
  for (const job of jobs) if (job.status === 'rejected') throw job.reason
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
    jobs[0].value +
    '</style></head><body>' +
    body +
    '<script>' +
    jobs[1].value +
    '</script></body></html>'
  )
}
function approvedScope(r, session, actors, verifiedStop = false) {
  const prev = r.sessions.at(-2)
  if (
    !prev ||
    prev.objective !== session.objective ||
    !prev.distributed ||
    prev.id === session.id ||
    JSON.stringify(prev.assignments) !== JSON.stringify(session.assignments) ||
    JSON.stringify(prev.mesh) !== JSON.stringify(session.mesh)
  )
    return
  const log = r.events.filter(e => e.session === prev.id)
  if (!verifiedStop && !['Stopped', 'Blocked'].includes(log.at(-1)?.type)) return
  const proposal = log.findLast(e => e.type === 'Proposal')
  if (!proposal) return
  const decisions = log.filter(e => e.type === 'Decision' && e.id > proposal.id)
  const valid = (d, q) =>
    d?.yes &&
    d.question === q &&
    d.ballots?.length === actors.length &&
    actors.every(a => d.ballots.filter(x => x.actor === a.id).length === 1) &&
    d.ballots.filter(b => b.yes === true).length > actors.length / 2
  if (!valid(decisions[0], 'Is this division of work suitable for starting the project?')) return
  const { tasks, selectors } = JSON.parse(proposal.text)
  if (selectors?.length !== 6 || !tasks.length || tasks.length + 1 !== decisions.length) return
  for (const [i, t] of tasks.entries()) {
    const q = 'Is the scope of ' + t.title + ' appropriate for this component? Other components are separate.'
    if (
      !valid(decisions[i + 1], q) ||
      !r.tickets.some(
        x => x.session === prev.id && x.title === t.title && x.description === t.work && x.owner === t.owner
      )
    )
      return
  }
  return { draft: proposal.text, creator: proposal.actor, decisions: decisions.map(d => d.id), session: prev.id }
}
function restoreIntegration(r, session, actors) {
  const prev = r.sessions.at(-2)
  if (
    !prev ||
    prev.objective !== session.objective ||
    !prev.distributed ||
    JSON.stringify(prev.assignments) !== JSON.stringify(session.assignments) ||
    JSON.stringify(prev.mesh) !== JSON.stringify(session.mesh)
  )
    return
  const latest = r.events.filter(e => e.session === prev.id)
  if (
    !['Stopped', 'Blocked'].includes(latest.at(-1)?.type) &&
    !(session.auditGrid && latest.at(-1)?.type === 'Ready for inspection')
  )
    return
  const source = prev.integrationFrom || prev.id
  const work = r.sessions.find(s => s.id === source)
  if (
    !work ||
    work.objective !== session.objective ||
    JSON.stringify(work.assignments) !== JSON.stringify(session.assignments) ||
    JSON.stringify(work.mesh) !== JSON.stringify(session.mesh)
  )
    return
  const root = r.sessions.find(s => s.id === (work.resumedFrom || work.id))
  if (!root) return
  const rootEvents = r.events.filter(e => e.session === root.id)
  const stamp = rootEvents.find(e => e.type === 'Assigned' && e.text.startsWith('Interface design'))
  if (!stamp) return
  const events = rootEvents.filter(e => e.id < stamp.id)
  const saved = approvedScope({ ...r, sessions: [root, session], events }, session, actors, true)
  if (!saved) return
  const scope = r.tickets.filter(t => t.session === source)
  const integration = scope.find(t => t.dependsOn?.length && !t.done)
  if (
    !integration ||
    !integration.dependsOn.length ||
    integration.dependsOn.length !== JSON.parse(saved.draft).tasks.length + 2
  )
    return
  const items = []
  for (const id of integration.dependsOn) {
    const t = scope.find(x => x.id === id)
    const decision = r.events.findLast(e => e.session === source && e.type === 'Decision' && e.ticket === id)
    const draft = r.events.findLast(
      e =>
        e.session === source &&
        e.ticket === id &&
        ['Contribution', 'Design', 'Acceptance scenarios'].includes(e.type) &&
        e.id < decision?.id
    )
    if (
      !t?.done ||
      !draft ||
      draft.text !== t.output ||
      !decision?.yes ||
      decision.ballots?.length !== actors.length ||
      !actors.every(a => decision.ballots.filter(b => b.actor === a.id).length === 1) ||
      decision.ballots.filter(b => b.yes === true).length <= actors.length / 2
    )
      return
    const agent = actors.find(a => a.id === t.owner)
    if (!agent) return
    items.push([agent, draft.type, '', '', '', 0, t])
    saved.decisions.push(decision.id)
  }
  if (!items.some(i => i[1] === 'Design') || !items.some(i => i[1] === 'Acceptance scenarios')) return
  return { saved, items, source }
}
async function assembleComponents({
  ask,
  author,
  designer,
  actors,
  selectors,
  goal,
  suite,
  emit,
  feedback,
  previous = {},
  reuse = {},
  cycle = 0,
  corrections = {}
}) {
  const vm = require('node:vm')
  const ids = selectors.map(x => x.split(' ').at(-1).slice(1))
  const [container, item, value, reset, theme, status] = ids
  const engineers = actors.filter(a => /engineer|developer/i.test(a.role))
  const who = i => engineers[i] || author
  const interfaceText =
    'DOM contract: container #' +
    container +
    ' starts empty, every repeated child must keep class ' +
    item +
    ', numeric output #' +
    value +
    ', reset #' +
    reset +
    ', theme #' +
    theme +
    ', feedback #' +
    status +
    '. The CSS uses body.dark for dark mode.'
  const contract =
    'Action is a string ArrowUp, ArrowLeft, ArrowDown or ArrowRight. Use only the state object {items: flat numeric array in display order, value: number, status: string, finished: boolean}. Zero represents an empty slot. Functions available: createState() returns a fresh state, update(state,action) mutates it for one action, render(state) redraws everything, bind() installs controls. Global variable state starts as createState().'
  const parts = {}
  async function generate(a, key, shape, job, validate, limit = 1500) {
    if (corrections[key] && !reuse[key] && cycle > 0) {
      const available = [
        author,
        who(1),
        designer,
        who(2),
        ...actors.filter(x => /test|review/i.test(x.role)),
        ...engineers.slice(3)
      ]
      if (['transform', 'indices', 'afterChange', 'outcome'].includes(key))
        a = available[(cycle - 1 + ['transform', 'indices', 'afterChange', 'outcome'].indexOf(key)) % available.length]
      const counterexamples = {
        indices: 'For row-major storage, test all four results at line zero against the requested index sequences.',
        transform:
          'A line [2,2,2,2] must return {values:[4,4,0,0],gain:8}. Reject double merging. Each value may merge only once. All-zero input must return all zeros and gain 0.',
        afterChange:
          'Test an array of positive numbers with a single zero at index 7. Only index 7 may change. Return nothing.',
        outcome:
          'Tests include an all-zero array and an all-equal array. Both must return the empty string. A target tile wins even if empty slots remain.'
      }
      job +=
        '\\nA previous candidate failed. Independently solve from the specification. ' + (counterexamples[key] || '')
    }
    if (reuse[key]) {
      parts[key] = reuse[key]
      return reuse[key]
    }
    emit('Preparing', 'Building ' + key, { actor: a.id, stage: key })
    let issues = ''
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const prompt =
          job +
          '\n' +
          (previous[key] && !reuse[key] && !cycle && feedback
            ? 'Your last draft as data:\n' + previous[key] + '\nFindings to address: ' + feedback.slice(0, 1300)
            : '') +
          issues
        const raw = await ask(a, prompt, limit, false, undefined, false, 0, {
          independentTest: true,
          section: key,
          component: true,
          variation: 0.08 + 0.11 * attempt + (cycle % 4) * 0.08,
          format: schema(key, shape)
        })
        const src = validate(JSON.parse(raw))
        parts[key] = src
        emit('Contribution', src, { actor: a.id, section: key, module: true })
        return src
      } catch (err) {
        if (!/Unexpected|JSON|invalid|syntax|truncated|Missing|Expected|Empty/i.test(err.message)) throw err
        if (attempt === 3) {
          if (previous[key]) {
            parts[key] = previous[key]
            return previous[key]
          }
          throw err
        }
        issues = '\nLast attempt failed. ' + err.message.slice(0, 180) + ' Be concise. Use a different approach.'
        emit('Draft retry', key + ' · ' + err.message.slice(0, 140), { actor: a.id })
      }
    }
  }
  function escape(x) {
    return String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  }
  const markup = generate(
    who(5),
    'body',
    { title: str(48), instructions: str(130), label: str(22), reset: str(22), theme: str(22) },
    'Write brief, complete interface labels only. Never truncate words. Use instructions for how to play. ' + goal,
    data => {
      const [title, hint, label, resetText, themeText] = ['title', 'instructions', 'label', 'reset', 'theme'].map(k =>
        escape(data[k])
      )
      return (
        '<main><h1>' +
        title +
        '</h1><p>' +
        hint +
        '</p><header>' +
        label +
        ' <output id="' +
        value +
        '"></output><button id="' +
        reset +
        '">' +
        resetText +
        '</button><button id="' +
        theme +
        '">' +
        themeText +
        '</button></header><div id="' +
        container +
        '"></div><div id="' +
        status +
        '" role="status"></div></main>'
      )
    },
    450
  )
  const color = { type: 'string', pattern: '^#[0-9A-Fa-f]{6}$' }
  const style = generate(
    designer,
    'style',
    {
      columns: { type: 'integer', minimum: 1, maximum: 16 },
      background: color,
      foreground: color,
      accent: color,
      nightBackground: color,
      nightForeground: color,
      nightAccent: color,
      radius: { type: 'integer', minimum: 1, maximum: 50 },
      gap: { type: 'integer', minimum: 2, maximum: 14 }
    },
    'Design a responsive CSS grid. Infer the number of columns from the user brief. Pick light and night colors with strong contrast. Use six-digit hex colors. Radius is percent, gap is pixels. ' +
      goal,
    data => {
      const { columns, background, foreground, accent, nightBackground, nightForeground, nightAccent, radius, gap } =
        data
      if (
        !Number.isInteger(columns) ||
        columns < 1 ||
        columns > 16 ||
        ![background, foreground, accent, nightBackground, nightForeground, nightAccent].every(x =>
          /^#[0-9a-f]{6}$/i.test(x)
        )
      )
        throw Error('Invalid style tokens')
      return (
        'body{--bg:' +
        background +
        ';--ink:' +
        foreground +
        ';--accent:' +
        accent +
        ';margin:0;background:var(--bg);color:var(--ink);font:16px system-ui}body.dark{--bg:' +
        nightBackground +
        ';--ink:' +
        nightForeground +
        ';--accent:' +
        nightAccent +
        '}main{max-width:min(92vw,60vh,520px);margin:4vh auto}header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}output{margin-right:auto;font-weight:bold}button{border:1px solid var(--accent);padding:10px;border-radius:9px;background:var(--bg);color:inherit;cursor:pointer}#' +
        container +
        '{display:grid;grid-template-columns:repeat(' +
        columns +
        ',minmax(0,1fr));gap:' +
        gap +
        'px;margin:16px 0}.' +
        item +
        '{aspect-ratio:1;border-radius:' +
        radius +
        '%;background:color-mix(in srgb,var(--accent) 15%,var(--bg));display:grid;place-items:center;font-size:clamp(14px,4vmin,30px);font-weight:700}.' +
        item +
        ':not(:empty){outline:2px solid var(--accent)}'
      )
    },
    460
  )
  function routine(a, name, signature, task, limit = 1250) {
    return generate(
      a,
      name,
      { source: str(limit * 3) },
      'Implement only ' +
        signature +
        '. ' +
        task +
        '\n' +
        contract +
        '\nProject brief: ' +
        (name === 'render' ? 'Output the full list and both readouts.' : goal) +
        '\nReturn one JS function beginning with function ' +
        name +
        ' in source. No setup, Markdown, examples or comments. Use standard JavaScript.',
      data => {
        let code = extractSection(data.source, 'script').replace(/^use strict;\s*/, '')
        if (/implementation details|your code here|TODO|placeholder|\.\.\.\s*\(implementation/i.test(code))
          throw Error('Missing implementation. Write complete runnable statements.')
        if (name === 'update' && (!code.includes('.items') || !code.includes('.value') || code.length < 300))
          throw Error('Missing updates to state.items and state.value.')
        if (
          name === 'render' &&
          (/addEventListener|disabled/.test(code) || !code.includes(item) || !code.includes(value))
        )
          throw Error('Invalid registration in render. Do not add any event handlers.')
        if (name === 'bind' && (!code.includes('render(') || !code.includes('update(')))
          throw Error('Missing render or update call.')
        if (!code.includes('function ' + name + '(') && !code.includes('function ' + name + ' ('))
          throw Error('Missing ' + signature)
        try {
          new vm.Script(code)
        } catch (e) {
          throw Error('Syntax error: ' + e.message)
        }
        return code
      },
      limit
    )
  }
  const cases = JSON.parse(suite)
  const length = cases.flatMap(c => c.steps).find(s => s[0] === 'count' && s[1] === selectors[1])?.[2]
  const initial = cases.flatMap(c => c.steps).find(s => s[0] === 'text' && s[1] === selectors[2])?.[2]
  const setup = generate(
    who(2),
    'createState',
    {
      items: { type: 'array', minItems: length || 1, maxItems: length || 80, items: { type: 'integer', minimum: 0 } },
      status: str(36)
    },
    'Supply the exact initial state in display order. Zero is empty. Include only the requested number of non-empty values. Do not use indexes as data. Short initial status. ' +
      goal,
    data => {
      if (!data.items.some(Boolean)) throw Error('Missing populated items. Include the starting items from the brief.')
      return (
        'function createState(){return ' +
        JSON.stringify({ ...data, value: Number(initial) || 0, finished: false }) +
        '}'
      )
    },
    350
  )
  const grid = goal.match(/(\d+)\s*(?:x|×|by)\s*(\d+)/i)
  const useRows = grid && Number(grid[1]) === Number(grid[2]) && /arrow/i.test(goal)
  const behavior = useRows
    ? gridModules()
    : routine(
        author,
        'update',
        'function update(state,action)',
        'Implement the requested behavior on one action. Mutate state.items, state.value and state.status. No DOM or setup.',
        1500
      )
  async function gridModules() {
    const n = Number(grid[1])
    const prompt =
      'Pure JavaScript function. No project context or other code. No comments. All variables must be declared locally. Use bounded for loops, no while. '
    const module = (agent, name, signature, task, limit = 800) =>
      generate(
        agent,
        name,
        { source: str(2700) },
        prompt +
          'Write ' +
          signature +
          '. ' +
          task +
          ' Only one function, under 220 tokens. Use plain JS. No external names. Return JSON {source: function as a string}.',
        data => {
          let src = extractSection(data.source, 'script').replace(/^use strict;/, '')
          const start = src.indexOf('function ' + name + '(')
          if (start >= 0) {
            src = src.slice(start)
            let depth = 0
            for (let i = src.indexOf('{'); i >= 0 && i < src.length; i++) {
              if (src[i] === '{') depth++
              if (src[i] === '}' && !--depth) {
                src = src.slice(0, i + 1)
                break
              }
            }
          }
          if (
            !new RegExp('function\\s+' + name + '\\s*\\(').test(src) ||
            /TODO|placeholder|\.\.\. \(implementation/i.test(src) ||
            src.length < 65 ||
            /document\.|window\./.test(src)
          )
            throw Error('Missing complete self-contained ' + signature)
          if (/while\s*\(/.test(src)) throw Error('Invalid unbounded loop. Use a bounded for loop.')
          try {
            new vm.Script(src)
          } catch (e) {
            throw Error('Invalid syntax: ' + e.message)
          }
          return src
        },
        limit
      )
    const direction = record({
      axis: { type: 'string', enum: cycle % 2 ? ['column', 'row'] : ['row', 'column'] },
      order: { type: 'string', enum: cycle % 3 ? ['ascending', 'descending'] : ['descending', 'ascending'] }
    })
    const axes = generate(
      who(1),
      'indices',
      { ArrowLeft: direction, ArrowUp: direction, ArrowRight: direction, ArrowDown: direction },
      'Use these required unit-test index sequences: ArrowLeft [0,1,2,3]; ArrowRight [3,2,1,0]; ArrowUp [0,4,8,12]; ArrowDown [12,8,4,0]. Choose which line a cursor moves along and the order of coordinates for reading each line, beginning at the edge towards which it travels. Origin is upper left. For left the destination has the smallest column index. For right it has the largest. For up it has the smallest row index. For down the largest.',
      data => {
        const pairs = Object.values(data).map(x => x.axis + x.order)
        if (new Set(pairs).size !== 4) throw Error('Invalid repetitions. Every key needs a distinct axis and order.')
        return (
          'function indices(action,k){const config=' +
          JSON.stringify(data) +
          '[action],n=' +
          n +
          ';const line=Array.from({length:n},(_,j)=>config.axis==="row"?k*n+j:j*n+k);return config.order==="ascending"?line:line.reverse()}'
        )
      },
      320
    )
    const tasks = [
      axes,
      module(
        author,
        'transform',
        'function transform(values)',
        'Preserve the exact array length. Count gain for merged numbers ONLY. Test [0,0,0,2] yields {values:[2,0,0,0],gain:0}. Tests: [2,0,2,4] gives {values:[4,4,0,0],gain:4}; [2,2,2,2] gives {values:[4,4,0,0],gain:8}. No nested result wrapper. Input is a list of ' +
          n +
          ' numbers. Zero is a gap. Slide numbers towards the start. Neighboring equal values combine once per move into their sum. Gain is the sum of new combined values. Return {values: array of same length with trailing zeros, gain: number}.',
        1150
      ),
      module(
        actors.find(x => /tester/i.test(x.role)) || who(2),
        'afterChange',
        'function afterChange(items)',
        'Replace exactly one randomly selected zero entry with a small positive integer. Array length must stay identical. Never use splice or push on items. Zero means empty. Modify the array directly. No other behavior.',
        600
      ),
      module(
        designer,
        'outcome',
        'function outcome(items)',
        'Check the winning value BEFORE checking remaining moves. This is NOT a nested array. Use a simple linear scan. Use the literal empty string for ongoing play. Flat array of ' +
          n * n +
          ' numbers in row major order. Return a win message if a number reaches the goal ' +
          (goal.match(/win at ([0-9]+)/i)?.[1] || 'in the brief') +
          '. Return empty string if any zero or any equal orthogonal neighbors in the ' +
          n +
          ' by ' +
          n +
          ' array. Otherwise return a game over message.',
        850
      )
    ]
    const done = await Promise.allSettled(tasks)
    for (const x of done) if (x.status === 'rejected') throw x.reason
    return (
      done.map(x => x.value).join('\n') +
      '\n' +
      rowAdapter.toString().replace('rowAdapter', 'update').replace('SIZE', String(n))
    )
  }
  const view = routine(
    who(4),
    'render',
    'function render(state)',
    'Only render state.items in a loop. Set .textContent on the numeric and status readouts. Never handle any inputs. Keep under 300 tokens. ' +
      interfaceText,
    750
  )
  const key = { type: 'string', enum: ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] }
  const handlers = generate(
    who(3),
    'bind',
    {
      left: key,
      right: key,
      up: key,
      down: key,
      threshold: { type: 'integer', minimum: 8, maximum: 90 },
      theme: { type: 'string', enum: ['dark'] }
    },
    'Configure the standard browser input adapter. Map each swipe direction to a keyboard key. Set a touch threshold in pixels and the theme class name. ' +
      goal,
    config => {
      config.keyboard = [config.left, config.right, config.up, config.down]
      if (new Set(config.keyboard).size !== 4) throw Error('Invalid mapping. Give every direction its own key.')
      return (
        'function bind(){(' + uiRuntime.toString() + ')(' + JSON.stringify(config) + ',' + JSON.stringify(ids) + ')}'
      )
    },
    260
  )
  const results = await Promise.allSettled([markup, style, setup, behavior, view, handlers])
  for (const job of results) if (job.status === 'rejected') throw job.reason
  const [body, css, ...sources] = results.map(x => x.value)
  const js = sources.join('\n') + '\nlet state=createState();render(state);bind();'
  return {
    parts,
    html:
      '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>' +
      css +
      '</style></head><body>' +
      body +
      '<script>' +
      js +
      '</script></body></html>'
  }
}
async function validateModules(html, signal, run = checks.run) {
  // Probe the runtime contract in the existing opaque browser frame. Do not execute submitted source on the host.
  const names = ['indices', 'transform', 'afterChange', 'outcome', 'createState', 'controls']
  const tests = names.map(name => ({ name, steps: [['text', '#agora-check-' + name, 'passed']] }))
  const guarded = html
    .replace(/<script>/i, '<script>let __agoraTicks=0;')
    .replace(
      /\b(?:for|while)\s*\([^{}\n]*?\)\s*\{/g,
      loop => loop + 'if(++__agoraTicks>50000)throw Error("Operation limit");'
    )
  return run(JSON.stringify(tests), guarded + '<script>(' + probe.toString() + ')()</script>', signal)
}
async function correctedAssembly(opts) {
  const { emit, signal, runChecks } = opts
  let reuse = { ...opts.previous },
    problems = [],
    result,
    priorParts = {}
  for (const k of Object.keys(reuse)) if (/while\s*\(/.test(reuse[k])) delete reuse[k]
  for (let i = 0; i < 8; i++) {
    signal.throwIfAborted()
    result = await assembleComponents({ ...opts, reuse, cycle: i, corrections: priorParts })
    emit('Testing', 'Independent benchmark checks · candidate ' + (i + 1), { actor: 0 })
    const observations = await validateModules(result.html, signal, runChecks).catch(err => {
      signal.throwIfAborted()
      throw Error('Sandbox check did not complete. No handoff authorized.')
    })
    problems = observations.filter(x => !x.passed).map(x => x.name)
    result.benchmark = observations
    emit(
      'Test results',
      'Independent benchmark · ' + observations.map(x => x.name + ' ' + (x.passed ? 'passed' : 'failed')).join(', '),
      { actor: 0, results: observations }
    )
    if (!problems.length) break
    priorParts = result.parts
    reuse = { ...result.parts }
    for (const name of problems) delete reuse[name]
    if (problems.includes('controls') && problems.length === 1) {
      delete reuse.bind
      delete reuse.render
    }
  }
  return result
}
module.exports = {
  generalPlan,
  correctedAssembly,
  validateModules,
  assembleComponents,
  extractSection,
  restoreIntegration,
  approvedScope,
  assemble,
  interfaceSelectors,
  summary,
  bindRequirements,
  contract,
  rubric,
  review,
  plan,
  scenario,
  compile,
  authorTests,
  recheck
}
