'use strict'
// Browser code. Agora never calls this function in Node. src/browser/checks.cjs serializes it with
// Function.prototype.toString and injects it into the test frame, so it must be self-contained.
//
// Each case runs in its own opaque-origin frame. The page never receives shell access.
// The harness is the first script in that frame and shares a JavaScript realm with the
// code under test. It keeps private copies of every built-in it needs for assertions and
// never iterates, destructures or reads a missing index of the test data. Page code that
// later patches a prototype therefore cannot observe the steps or the expected values.
module.exports = function harness(index, key, steps, inspect, offset, invertLast) {
  'use strict'
  const call = Reflect.apply
  const send = parent.postMessage.bind(parent),
    listen = addEventListener.bind(window)
  const getter = (proto, name) => Object.getOwnPropertyDescriptor(proto, name).get
  const doc = document,
    encode = JSON.stringify,
    decode = JSON.parse,
    text = String
  // A plain record, not an Error. Stack hooks such as Error.prepareStackTrace never see a failure message.
  const Fail = message => ({ message })
  const settle = Promise.resolve.bind(Promise)
  const queryAll = Document.prototype.querySelectorAll,
    queryOne = Document.prototype.querySelector
  const listLength = getter(NodeList.prototype, 'length'),
    listItem = NodeList.prototype.item
  const textOf = getter(Node.prototype, 'textContent'),
    parentOf = getter(Node.prototype, 'parentElement')
  const attributeOf = Element.prototype.getAttribute,
    boxOf = Element.prototype.getBoundingClientRect
  const styleOf = getComputedStyle,
    styleValue = CSSStyleDeclaration.prototype.getPropertyValue
  const trim = String.prototype.trim,
    cut = String.prototype.slice
  const fire = EventTarget.prototype.dispatchEvent
  const KeyEvent = KeyboardEvent,
    PlainEvent = Event,
    TouchPoint = window.Touch,
    TouchInput = window.TouchEvent
  // Contract steps read plain data through window.agora. See src/workflow/scenarios.cjs.
  const isArray = Array.isArray,
    keysOf = Object.keys,
    owns = Object.prototype.hasOwnProperty,
    absolute = Math.abs,
    finite = Number.isFinite,
    whole = Number.isInteger,
    splitText = String.prototype.split
  const all = selector => call(queryAll, doc, [selector])
  const count = nodes => call(listLength, nodes, [])
  const first = nodes => (count(nodes) ? call(listItem, nodes, [0]) : undefined)
  const content = node => call(trim, call(textOf, node, []), [])
  const short = (value, size) => call(cut, text(value), [0, size])
  const css = (node, name) => call(styleValue, call(styleOf, window, [node]), [name])
  const isAction = op =>
    op === 'key' || op === 'input' || op === 'click' || op === 'fixture' || op === 'swipe' || op === 'load'
  function agora() {
    const api = window.agora
    if (!api || typeof api.load !== 'function' || typeof api.state !== 'function')
      throw Fail('Missing window.agora.load() and window.agora.state()')
    return api
  }
  // A copy of the reported state, so later page code cannot change what was observed.
  function snapshot() {
    const api = agora()
    return decode(encode(call(api.state, api, [])) ?? 'null')
  }
  function stateAt(path) {
    let value = snapshot()
    const parts = call(splitText, path, ['.'])
    for (let i = 0, n = parts.length; i < n; i++) {
      if (value === null || typeof value !== 'object' || !call(owns, value, [parts[i]])) return undefined
      value = value[parts[i]]
    }
    return value
  }
  function same(a, b) {
    if (a === b) return true
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
    if (isArray(a) !== isArray(b)) return false
    const names = keysOf(a)
    if (names.length !== keysOf(b).length) return false
    for (let i = 0, n = names.length; i < n; i++)
      if (!call(owns, b, [names[i]]) || !same(a[names[i]], b[names[i]])) return false
    return true
  }
  // Read only own schema fields, so a property added to Object.prototype cannot change a check.
  const own = (object, name) => (call(owns, object, [name]) ? object[name] : undefined)
  // The schema subset checked by validateContract in src/workflow/scenarios.cjs.
  function fits(value, schema, at) {
    const options = own(schema, 'enum'),
      type = own(schema, 'type'),
      minimum = own(schema, 'minimum'),
      maximum = own(schema, 'maximum'),
      minItems = own(schema, 'minItems'),
      maxItems = own(schema, 'maxItems'),
      items = own(schema, 'items')
    if (options) {
      let found = false
      for (let i = 0, n = options.length; i < n; i++) if (same(options[i], value)) found = true
      if (!found) return at + ' is not an allowed value'
    }
    const kind = isArray(value) ? 'array' : value === null ? 'null' : typeof value
    if (type === 'integer' ? !whole(value) : type && type !== kind) return at + ' should be ' + type
    if (kind === 'number') {
      if (!finite(value)) return at + ' should be a finite number'
      if (minimum !== undefined && value < minimum) return at + ' is below ' + minimum
      if (maximum !== undefined && value > maximum) return at + ' is above ' + maximum
    }
    if (kind === 'array') {
      if (minItems !== undefined && value.length < minItems) return at + ' has too few items'
      if (maxItems !== undefined && value.length > maxItems) return at + ' has too many items'
      if (items)
        for (let i = 0, n = value.length; i < n; i++) {
          const problem = fits(value[i], items, at + '.' + i)
          if (problem) return problem
        }
    }
    if (kind === 'object') {
      const required = own(schema, 'required') || []
      for (let i = 0, n = required.length; i < n; i++)
        if (!call(owns, value, [required[i]])) return at + '.' + required[i] + ' is missing'
      const declared = own(schema, 'properties') || {},
        names = keysOf(declared)
      for (let i = 0, n = names.length; i < n; i++)
        if (call(owns, value, [names[i]])) {
          const problem = fits(value[names[i]], declared[names[i]], at + '.' + names[i])
          if (problem) return problem
        }
    }
    return ''
  }
  function visible(node) {
    if (!node || css(node, 'visibility') !== 'visible') return false
    for (let el = node; el; el = call(parentOf, el, [])) {
      if (css(el, 'display') === 'none' || css(el, 'opacity') === '0') return false
    }
    return true
  }
  function anyVisible(nodes) {
    for (let i = 0, n = count(nodes); i < n; i++) if (visible(call(listItem, nodes, [i]))) return true
    return false
  }
  let loadError = ''
  listen('error', e => {
    const where = e.lineno > offset ? ' at document line ' + (e.lineno - offset) : ''
    loadError ||= (e.message || 'Script error') + where
  })
  listen('unhandledrejection', e => {
    loadError ||= e.reason?.message || 'Unhandled rejection'
  })
  document.currentScript.remove()
  // Register after the page scripts so synchronous load handlers run first.
  listen(
    'DOMContentLoaded',
    () =>
      listen(
        'load',
        async () => {
          let at = 0,
            assertionStep,
            baseline,
            trace = '',
            traced = 0
          const total = steps.length,
            last = steps[total - 1]
          try {
            if (loadError) throw Fail(loadError)
            if (inspect) {
              // Inspection reports what the page renders. Nothing here is secret.
              if (!document.body?.innerText.trim() && !document.querySelector('canvas,svg,button,input,img'))
                throw Fail('Empty pilot')
              const seen = new Map()
              for (const node of document.querySelectorAll('body,body *')) {
                if (node.matches('script,style,template,noscript')) continue
                const tag = node.localName
                const key = node.id
                  ? '#' + CSS.escape(node.id)
                  : node.classList.length
                    ? '.' + CSS.escape(node.classList[0])
                    : tag
                if (seen.has(key) || seen.size >= 60 || key.length > 100) continue
                seen.set(key, {
                  selector: key,
                  tag,
                  visible: visible(node),
                  count: document.querySelectorAll(key).length,
                  text: node.children.length ? '' : node.textContent.trim().slice(0, 55)
                })
              }
              send({ index, key, passed: true, observations: [...seen.values()] }, '*')
              return
            }
            // Observe the final assertion through the action sequence. Only failures
            // expose this short trace, so the author can localize the first wrong state.
            const kind = last[0],
              target = last[1],
              attribute = last.length > 2 ? last[2] : undefined
            function valueOf(op, nodes, attr) {
              if (op === 'count') return count(nodes)
              if (op === 'visible') return anyVisible(nodes)
              const node = first(nodes)
              if (!node) return undefined
              if (op === 'text') return content(node)
              return call(attributeOf, node, [attr])
            }
            function observe(action) {
              if (total === 1 || !(kind === 'text' || kind === 'attr' || kind === 'count' || kind === 'visible')) return
              const value = valueOf(kind, all(target), attribute)
              trace += (traced++ ? ' -> ' : '') + action + ' ' + short(encode(value ?? null), 45)
            }
            observe('load')
            for (let i = 0; i < total; i++) {
              const step = steps[i],
                size = step.length
              const op = step[0],
                selector = step[1],
                v = size > 2 ? step[2] : undefined,
                w = size > 3 ? step[3] : undefined
              // Flush pending DOM microtasks without racing the headless virtual clock.
              const prev = i ? steps[i - 1] : null
              if (prev && isAction(prev[0])) {
                await settle()
                observe(prev[0] + ' ' + prev[1] + (prev[0] === 'key' ? ' ' + prev[2] : ''))
              }
              if (loadError) throw Fail(loadError)
              at++
              // Global keyboard targets are event targets, not CSS selectors.
              if (op === 'key') {
                const target =
                  selector === 'document' ? doc : selector === 'window' ? window : call(queryOne, doc, [selector])
                if (!target) throw Fail('Missing ' + selector)
                call(fire, target, [new KeyEvent('keydown', { key: v, code: v, bubbles: true, cancelable: true })])
                continue
              }
              if (op === 'load') {
                const api = agora()
                call(api.load, api, [decode(v)])
                continue
              }
              // state compares a value, near a number within a tolerance, schema the whole state shape.
              if (op === 'state' || op === 'near' || op === 'schema') {
                let problem = ''
                if (op === 'schema') problem = fits(snapshot(), decode(v), 'state')
                else {
                  const got = stateAt(selector)
                  const passed = op === 'near' ? typeof got === 'number' && absolute(got - w) <= v : same(got, v)
                  if (!passed)
                    problem =
                      selector +
                      ' expected ' +
                      encode(op === 'near' ? w : v) +
                      (op === 'near' ? ' within ' + v : '') +
                      ' got ' +
                      short(encode(got ?? null), 130)
                }
                if (problem) {
                  assertionStep = at
                  throw Fail(problem)
                }
                continue
              }
              const nodes = all(selector),
                el = first(nodes)
              if (op !== 'count' && op !== 'visible' && !el) throw Fail('Missing ' + selector)
              if (op === 'remember' || op === 'unchanged') {
                const current = v === 'count' ? count(nodes) : content(el)
                if (op === 'remember') baseline = current
                else if (invertLast && at === total ? baseline === current : baseline !== current) {
                  assertionStep = at
                  throw Fail(selector + ' baseline ' + baseline + ' observed ' + current)
                }
                continue
              }
              if (op === 'fixture') {
                window.loadFixture(decode(v))
                continue
              }
              if (op === 'swipe') {
                const box = call(boxOf, el, []),
                  x = box.left + box.width / 2,
                  y = box.top + box.height / 2
                const phases = ['touchstart', 'touchmove', 'touchend']
                for (let n = 0; n < 3; n++) {
                  const type = phases[n],
                    shift = n ? 80 : 0
                  const clientX = x + (v === 'left' ? -shift : v === 'right' ? shift : 0)
                  const clientY = y + (v === 'up' ? -shift : v === 'down' ? shift : 0)
                  const point = new TouchPoint({
                    identifier: 1,
                    target: el,
                    clientX,
                    clientY,
                    pageX: clientX,
                    pageY: clientY
                  })
                  call(fire, el, [
                    new TouchInput(type, {
                      bubbles: true,
                      cancelable: true,
                      changedTouches: [point],
                      touches: n === 2 ? [] : [point]
                    })
                  ])
                }
                continue
              }
              if (op === 'click') {
                el.click()
                continue
              }
              if (op === 'input') {
                el.value = v
                call(fire, el, [new PlainEvent('input', { bubbles: true })])
                call(fire, el, [new PlainEvent('change', { bubbles: true })])
                continue
              }
              const got = valueOf(op, nodes, v)
              const expected = op === 'attr' ? w : v
              if (got !== expected) {
                assertionStep = at
                throw Fail(selector + ' expected ' + encode(expected) + ' got ' + short(encode(got), 130))
              }
            }
            send({ index, key, passed: true }, '*')
          } catch (e) {
            send(
              {
                index,
                key,
                passed: false,
                assertionStep,
                error:
                  (at ? 'Step ' + at : 'Startup') +
                  ' · ' +
                  short(e?.message ?? e, 220) +
                  (traced > 1 ? ' | ' + last[1] + ' trace: ' + short(trace, 270) : '')
              },
              '*'
            )
          }
        },
        { once: true }
      ),
    { once: true }
  )
}
