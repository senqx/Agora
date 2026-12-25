'use strict'
// Test contracts and Given/When/Then scenarios. docs/formats.md is the reference.
//
// A contract states how a test drives the page and what it may read back:
//   window.agora.load(object)  sets a state that matches contract.load
//   window.agora.state()       returns plain data that matches contract.state
//   keys, controls             user actions a test may perform
//   display                    visible elements a test may read
// A scenario uses only the contract, so a tester can write it without the code.
const { consistent } = require('../browser/checks.cjs')
const limits = { scenarios: 24, steps: 40, title: 120, load: 2000, path: 120, selector: 120 }
const types = ['object', 'array', 'number', 'integer', 'string', 'boolean', 'null']
const keywords = [
  'type',
  'properties',
  'required',
  'items',
  'enum',
  'minItems',
  'maxItems',
  'minimum',
  'maximum',
  'description'
]
// The reference that models receive. docs/formats.md explains the same format for people.
const guide = [
  'Contract JSON: {"load":SCHEMA,"state":SCHEMA,"keys":["ArrowLeft"],"controls":{"#new":"starts a new game"},"display":{"#score":"current score"}}.',
  'load and state describe objects. SCHEMA uses only type (object, array, number, integer, string, boolean, null), properties, required, items, enum, minItems, maxItems, minimum, maximum and description.',
  'The page exposes window.agora.load(object), which replaces the whole state and renders it, and window.agora.state(), which returns plain data.',
  'Scenario JSON: {"id":"A1","title":"short behavior","given":LOAD_OBJECT,"when":[{"key":"ArrowLeft"},{"click":"#new"},{"input":["#size","4"]}],"then":[EXPECTATION]}.',
  'EXPECTATION is one of {"state":"path","equals":VALUE}, {"state":"path","near":NUMBER,"within":TOLERANCE}, {"state":"path","unchanged":true}, {"text":"#id","equals":"text"}, {"visible":"#id","equals":true}, {"count":".tile","equals":2}.',
  'A path uses dots and array indexes, such as board.0.1. Omit given to start from the initial page. Use only keys, controls and display selectors from the contract.',
  'For a table of cases add "examples":[{"name":VALUE}] and write "$name" where a value changes, also inside a path such as cylinders.$i.stroke. Each row becomes its own scenario.'
].join('\n')
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const check = (ok, message) => {
  if (!ok) throw Error(message)
}

// A small JSON Schema subset. Every keyword it accepts is enforced by `fits`.
function checkSchema(schema, at) {
  check(plain(schema), at + ' must be a schema object.')
  for (const key of Object.keys(schema)) check(keywords.includes(key), at + ' uses unsupported keyword ' + key + '.')
  if (schema.type !== undefined) check(types.includes(schema.type), at + ' has an unknown type.')
  if (schema.enum !== undefined) check(Array.isArray(schema.enum) && schema.enum.length, at + ' needs enum values.')
  if (schema.properties !== undefined) {
    check(plain(schema.properties), at + '.properties must be an object.')
    for (const [name, child] of Object.entries(schema.properties)) checkSchema(child, at + '.' + name)
  }
  if (schema.required !== undefined)
    check(
      Array.isArray(schema.required) && schema.required.every(name => Object.hasOwn(schema.properties || {}, name)),
      at + '.required must list declared properties.'
    )
  if (schema.items !== undefined) checkSchema(schema.items, at + '[]')
}
function fits(value, schema, at = 'state') {
  if (schema.enum && !schema.enum.some(option => same(option, value)))
    return at + ' is not one of ' + JSON.stringify(schema.enum)
  const kind = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value
  if (schema.type === 'integer' ? !Number.isInteger(value) : schema.type && schema.type !== kind)
    return at + ' should be ' + schema.type
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return at + ' should be a finite number'
    if (schema.minimum !== undefined && value < schema.minimum) return at + ' is below ' + schema.minimum
    if (schema.maximum !== undefined && value > schema.maximum) return at + ' is above ' + schema.maximum
  }
  if (kind === 'array') {
    if (schema.minItems !== undefined && value.length < schema.minItems) return at + ' has too few items'
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return at + ' has too many items'
    if (schema.items)
      for (const [i, item] of value.entries()) {
        const problem = fits(item, schema.items, at + '.' + i)
        if (problem) return problem
      }
  }
  if (kind === 'object') {
    for (const name of schema.required || []) if (!Object.hasOwn(value, name)) return at + '.' + name + ' is missing'
    for (const [name, child] of Object.entries(schema.properties || {}))
      if (Object.hasOwn(value, name)) {
        const problem = fits(value[name], child, at + '.' + name)
        if (problem) return problem
      }
  }
  return ''
}
function same(a, b) {
  return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
}
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted)
  if (!plain(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, sorted(value[key])])
  )
}
// The schema of a dotted state path such as cylinders.0.pistonMm, or null.
function schemaAt(schema, path) {
  let here = schema
  for (const part of path.split('.')) {
    if (!here) return null
    if (here.type === 'array' || here.items) here = /^\d+$/.test(part) ? here.items : null
    else here = here.properties?.[part] ?? null
  }
  return here
}
function valueAt(object, path) {
  let here = object
  for (const part of path.split('.')) {
    if (here === null || typeof here !== 'object' || !Object.hasOwn(here, part)) return undefined
    here = here[part]
  }
  return here
}

function validateContract(contract) {
  check(plain(contract), 'The contract must be an object.')
  for (const key of Object.keys(contract))
    check(
      ['load', 'state', 'keys', 'controls', 'display'].includes(key),
      'The contract has an unknown field ' + key + '.'
    )
  checkSchema(contract.load, 'load')
  checkSchema(contract.state, 'state')
  check(contract.load.type === 'object' && contract.state.type === 'object', 'load and state must describe objects.')
  check(Array.isArray(contract.keys ?? []), 'keys must be a list of key names.')
  for (const key of contract.keys ?? [])
    check(typeof key === 'string' && key.length <= 30, 'Use key names like ArrowLeft.')
  for (const field of ['controls', 'display']) {
    check(contract[field] === undefined || plain(contract[field]), field + ' must map selectors to descriptions.')
    for (const [selector, description] of Object.entries(contract[field] || {}))
      check(
        /^[#.]?[\w-]+$/.test(selector) && selector.length <= limits.selector && typeof description === 'string',
        field + ' needs simple selectors such as #new with a description.'
      )
  }
  return contract
}

// Replace "$name" with the value from one example row. A whole string "$name" keeps the
// value's JSON type. Inside a longer string, such as "cylinders.$i.stroke", it becomes text.
function fill(value, row) {
  if (typeof value === 'string') {
    const whole = value.match(/^\$(\w+)$/)
    if (whole && Object.hasOwn(row, whole[1])) return row[whole[1]]
    return value.replace(/\$(\w+)/g, (text, name) => (Object.hasOwn(row, name) ? String(row[name]) : text))
  }
  if (Array.isArray(value)) return value.map(item => fill(item, row))
  if (plain(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fill(item, row)]))
  return value
}
function expand(scenarios) {
  check(Array.isArray(scenarios) && scenarios.length, 'Write at least one scenario.')
  return scenarios.flatMap(s => {
    if (s?.examples === undefined) return [s]
    check(
      Array.isArray(s.examples) && s.examples.length && s.examples.every(plain),
      s?.id + ' examples must be objects.'
    )
    const { examples, ...template } = s
    return examples.map((row, i) => ({ ...fill(template, row), id: s.id + '.' + (i + 1) }))
  })
}

function validateScenario(s, contract) {
  const at = typeof s?.id === 'string' ? s.id : 'A scenario'
  check(plain(s), 'Each scenario must be an object.')
  for (const key of Object.keys(s))
    check(['id', 'title', 'given', 'when', 'then'].includes(key), at + ' has an unknown field ' + key + '.')
  check(/^[A-Za-z][\w.-]{0,15}$/.test(s.id || ''), 'Give each scenario a short id such as A1.')
  check(typeof s.title === 'string' && s.title.trim() && s.title.length <= limits.title, at + ' needs a short title.')
  if (s.given !== undefined) {
    check(plain(s.given), at + ' given must be an object for agora.load.')
    check(JSON.stringify(s.given).length <= limits.load, at + ' given is too large.')
    const problem = fits(s.given, contract.load, 'given')
    check(!problem, at + ': ' + problem + ' in the contract load format.')
  }
  const controls = contract.controls || {},
    display = contract.display || {}
  for (const step of s.when ?? []) {
    check(plain(step) && Object.keys(step).length === 1, at + ' when steps are single actions.')
    if ('key' in step)
      check((contract.keys || []).includes(step.key), at + ' uses key ' + step.key + ' outside the contract.')
    else if ('click' in step)
      check(Object.hasOwn(controls, step.click), at + ' clicks ' + step.click + ' outside the contract.')
    else if ('input' in step)
      check(
        Array.isArray(step.input) && step.input.length === 2 && Object.hasOwn(controls, step.input[0]),
        at + ' input needs [selector, value] with a contract control.'
      )
    else throw Error(at + ' when steps are key, click or input.')
  }
  check(Array.isArray(s.then) && s.then.length, at + ' needs at least one expected result.')
  for (const expect of s.then) {
    check(plain(expect), at + ' then entries must be objects.')
    if ('state' in expect) {
      const schema = typeof expect.state === 'string' ? schemaAt(contract.state, expect.state) : null
      check(
        schema && expect.state.length <= limits.path,
        at + ' reads ' + expect.state + ', which the contract state lacks.'
      )
      if (expect.unchanged === true) {
        check(Object.keys(expect).length === 2, at + ' unchanged takes no other fields.')
        check(
          valueAt(s.given, expect.state) !== undefined,
          at +
            ' expects ' +
            expect.state +
            ' unchanged, so given must set ' +
            expect.state +
            '. Set it in given or use equals.'
        )
      } else if ('near' in expect) {
        check(
          Object.keys(expect).length === 3 &&
            Number.isFinite(expect.near) &&
            Number.isFinite(expect.within) &&
            expect.within >= 0,
          at + ' near needs a number and a non-negative within.'
        )
      } else {
        check(
          Object.keys(expect).length === 2 && 'equals' in expect,
          at + ' state checks need equals, near or unchanged.'
        )
        const problem = fits(expect.equals, schema, expect.state)
        check(!problem, at + ' expects a value the contract does not allow: ' + problem + '.')
      }
    } else {
      const [kind] = Object.keys(expect).filter(key => key !== 'equals')
      check(
        ['text', 'visible', 'count'].includes(kind) && Object.keys(expect).length === 2,
        at + ' then needs state, text, visible or count.'
      )
      check(
        Object.hasOwn(display, expect[kind]) || Object.hasOwn(controls, expect[kind]),
        at + ' reads ' + expect[kind] + ' outside the contract.'
      )
      const valid = {
        text: typeof expect.equals === 'string',
        visible: typeof expect.equals === 'boolean',
        count: Number.isInteger(expect.equals) && expect.equals >= 0
      }
      check(
        valid[kind],
        at + ' ' + kind + ' needs a ' + { text: 'string', visible: 'boolean', count: 'whole number' }[kind] + '.'
      )
    }
  }
  check(compile(s).steps.length <= limits.steps, at + ' has too many steps.')
  return s
}
// Expand and check a list of scenarios against the contract. Ids must be unique and
// scenarios with the same actions cannot expect different results. Every problem is
// reported at once, so a model can correct its whole draft in one retry.
function validateScenarios(scenarios, contract) {
  const rows = expand(scenarios)
  const problems = []
  if (rows.length > limits.scenarios)
    problems.push(
      'The draft has ' + rows.length + ' scenarios once examples are expanded. Use at most ' + limits.scenarios + '.'
    )
  for (const s of rows) {
    try {
      validateScenario(s, contract)
    } catch (error) {
      problems.push(error.message)
    }
  }
  check(!problems.length, [...new Set(problems)].slice(0, 12).join(' '))
  check(new Set(rows.map(s => s.id)).size === rows.length, 'Scenario ids must be unique.')
  consistent(rows.map(compile))
  return rows
}
function validateSpec(spec) {
  check(plain(spec), 'Supply an object with contract and scenarios.')
  const contract = validateContract(spec.contract)
  return { contract, scenarios: validateScenarios(spec.scenarios, contract) }
}

// One browser case per scenario. Steps use the harness vocabulary in src/browser/injected/harness.cjs.
function compile(s) {
  const steps = []
  if (s.given !== undefined) steps.push(['load', 'agora', JSON.stringify(s.given)])
  for (const step of s.when ?? []) {
    if ('key' in step) steps.push(['key', 'document', step.key])
    else if ('click' in step) steps.push(['click', step.click])
    else steps.push(['input', step.input[0], String(step.input[1])])
  }
  for (const expect of s.then) {
    if (expect.unchanged) steps.push(['state', expect.state, valueAt(s.given, expect.state)])
    else if ('near' in expect) steps.push(['near', expect.state, expect.within, expect.near])
    else if ('state' in expect) steps.push(['state', expect.state, expect.equals])
    else {
      const kind = Object.keys(expect).find(key => key !== 'equals')
      steps.push([kind, expect[kind], expect.equals])
    }
  }
  return { name: (s.id + ' ' + s.title).slice(0, 170), steps }
}
// Startup and every given state must produce data that matches the contract. Each case
// checks the startup state and then loads up to 19 givens, within the 40-step limit.
function conformance(contract, scenarios) {
  const shape = JSON.stringify(contract.state)
  const givens = [...new Set(scenarios.filter(s => s.given !== undefined).map(s => JSON.stringify(s.given)))]
  const cases = []
  for (let start = 0; start === 0 || start < givens.length; start += 19) {
    const steps = [['schema', 'agora', shape]]
    for (const given of givens.slice(start, start + 19))
      steps.push(['load', 'agora', given], ['schema', 'agora', shape])
    cases.push({ name: 'Contract · state shape ' + (cases.length + 1), steps })
  }
  return cases
}
// The value a failed state, text, visible or count step observed, from the harness message
// "Step N · subject expected X got Y". Returns undefined when the message has no value.
function observed(error) {
  const value = String(error)
    .split(' | ')[0]
    .match(/ got (.+)$/)?.[1]
  try {
    return value === undefined ? undefined : JSON.parse(value)
  } catch {
    return undefined
  }
}
// The value the last expectation of a scenario requires.
function expectedValue(s) {
  const expect = s.then.at(-1)
  return expect.unchanged ? valueAt(s.given, expect.state) : 'near' in expect ? expect.near : expect.equals
}
// Do two values agree under the last expectation of a scenario? near allows its tolerance.
function matches(s, a, b) {
  const expect = s.then.at(-1)
  if ('near' in expect) return typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= expect.within
  return same(a, b)
}

const show = value => JSON.stringify(value)
// Plain text for people and prompts. With hide, the last expected value becomes "?".
function render(s, hide = false) {
  const lines = [s.id + ' · ' + s.title]
  if (s.given !== undefined)
    lines.push(
      '  Given ' +
        Object.entries(s.given)
          .map(([k, v]) => k + ' ' + show(v))
          .join(', ')
    )
  for (const step of s.when ?? [])
    lines.push(
      '  When ' +
        ('key' in step
          ? 'pressing ' + step.key
          : 'click' in step
            ? 'clicking ' + step.click
            : 'entering ' + show(step.input[1]) + ' in ' + step.input[0])
    )
  for (const [i, expect] of s.then.entries()) {
    const subject = expect.state ?? expect.text ?? expect.visible ?? expect.count
    const kind = expect.state ? '' : expect.text ? 'text of ' : expect.visible ? 'visibility of ' : 'count of '
    const value = expect.unchanged
      ? 'unchanged'
      : 'near' in expect
        ? show(expect.near) + ' ±' + expect.within
        : show(expect.equals)
    lines.push('  Then ' + kind + subject + ' is ' + (hide && i === s.then.length - 1 ? '?' : value))
  }
  return lines.join('\n')
}
function renderContract(contract) {
  const fields = schema =>
    Object.entries(schema.properties || {})
      .map(
        ([name, child]) =>
          name + (child.enum ? ' ' + child.enum.map(show).join('|') : child.type ? ' ' + child.type : '')
      )
      .join(', ')
  return [
    'window.agora.load({' + fields(contract.load) + '})',
    'window.agora.state() → {' + fields(contract.state) + '}',
    contract.keys?.length ? 'Keys: ' + contract.keys.join(', ') : '',
    Object.keys(contract.controls || {}).length
      ? 'Controls: ' +
        Object.entries(contract.controls)
          .map(([k, v]) => k + ' ' + v)
          .join(', ')
      : '',
    Object.keys(contract.display || {}).length
      ? 'Display: ' +
        Object.entries(contract.display)
          .map(([k, v]) => k + ' ' + v)
          .join(', ')
      : ''
  ]
    .filter(Boolean)
    .join('\n')
}
// The spec without one scenario. An id such as A10.4 removes the fourth examples row of A10, and
// the other rows of A10 become plain scenarios, so every remaining id stays the same.
function remove(spec, id) {
  const scenarios = spec.scenarios.flatMap(s => {
    const rows = id.startsWith(s.id + '.') ? expand([s]) : [s]
    return rows.filter(row => row.id !== id)
  })
  return { ...spec, scenarios }
}
module.exports = {
  guide,
  validateSpec,
  remove,
  validateScenarios,
  compile,
  conformance,
  render,
  renderContract,
  observed,
  expectedValue,
  matches
}
