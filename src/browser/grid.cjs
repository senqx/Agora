'use strict'
// Browser code for grid projects in audit mode. Agora never calls these functions in Node.
// src/browser-review.cjs serializes them with Function.prototype.toString and places them in the
// generated page. Names such as SIZE, indices, transform, afterChange, outcome, createState, update,
// render and state are supplied by that page.
//
// Browser interface for collection-based apps. All content, behavior and styles come from assigned agents.
function rowAdapter(state, action) {
  const next = state.items.slice()
  let delta = 0
  const size = SIZE
  for (let k = 0; k < size; k++) {
    const keys = indices(action, k)
    if (!Array.isArray(keys) || keys.length !== size) throw Error('Invalid index mapping')
    const result = transform(keys.map(j => state.items[j]))
    if (result.values.length !== size || !Number.isFinite(result.gain)) throw Error('Invalid transform result')
    keys.forEach((j, i) => {
      next[j] = result.values[i]
    })
    delta += result.gain
  }
  if (next.some((v, i) => v !== state.items[i])) {
    state.items = next
    state.value += delta
    afterChange(state.items)
  }
  state.status = outcome(state.items)
  state.finished = !!state.status
}
function uiRuntime(config, ids) {
  const [container, , , reset, theme] = ids
  const buttons = { reset, theme }
  const actions = config.keyboard
  function bind() {
    function dispatch(action) {
      if (!actions.includes(action) || state.finished) return
      const fresh = update(state, action)
      if (fresh && Array.isArray(fresh.items)) state = fresh
      render(state)
    }
    document.addEventListener('keydown', event => {
      if (actions.includes(event.key)) {
        event.preventDefault()
        dispatch(event.key)
      }
    })
    const surface = document.getElementById(container)
    surface.style.touchAction = 'none'
    let start
    surface.addEventListener('touchstart', e => {
      start = e.touches[0]
    })
    surface.addEventListener('touchend', e => {
      if (!start) return
      const dx = e.changedTouches[0].clientX - start.clientX,
        dy = e.changedTouches[0].clientY - start.clientY
      start = null
      if (Math.max(Math.abs(dx), Math.abs(dy)) < config.threshold) return
      dispatch(config[Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'])
    })
    document.getElementById(buttons.reset).onclick = () => {
      state = createState()
      render(state)
    }
    document.getElementById(buttons.theme).onclick = () => document.body.classList.toggle(config.theme)
  }
  bind()
}
// Checks the generated functions against the fixed grid contract inside the test frame.
function probe() {
  function check(name, test) {
    let ok = false
    try {
      ok = test() === true
    } catch {}
    // A submitted module must not supply its own result node.
    for (const old of document.querySelectorAll('[id="agora-check-' + name + '"]')) old.remove()
    const node = document.createElement('output')
    node.id = 'agora-check-' + name
    node.textContent = ok ? 'passed' : 'failed'
    document.body.append(node)
  }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  check('indices', () =>
    ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].every((action, i) =>
      eq(
        indices(action, 0),
        [
          [3, 2, 1, 0],
          [0, 1, 2, 3],
          [12, 8, 4, 0],
          [0, 4, 8, 12]
        ][i]
      )
    )
  )
  check('transform', () =>
    [
      [[2, 0, 2, 4], [4, 4, 0, 0], 4],
      [[2, 2, 2, 2], [4, 4, 0, 0], 8],
      [[0, 0, 0, 2], [2, 0, 0, 0], 0],
      [[2, 4, 8, 16], [2, 4, 8, 16], 0],
      [[0, 0, 0, 0], [0, 0, 0, 0], 0]
    ].every(([a, b, g]) => {
      const r = transform(a)
      return eq(r.values, b) && r.gain === g
    })
  )
  check('afterChange', () =>
    [0, 3, 7].every(i => {
      const a = Array(16).fill(2)
      a[i] = 0
      afterChange(a)
      return a.length === 16 && a.every((x, j) => (i === j ? x > 0 : x === 2))
    })
  )
  check('outcome', () => {
    const stuck = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]
    return (
      !outcome(Array(16).fill(0)) &&
      !outcome(Array(16).fill(2)) &&
      !!outcome(stuck) &&
      !!outcome([2048, ...Array(15).fill(0)])
    )
  })
  check('createState', () => {
    const s = createState()
    return s.items.length === 16 && s.items.filter(Boolean).length === 2 && !s.finished
  })
  check('controls', () => {
    const snapshot = () => JSON.stringify(state.items)
    const original = snapshot()
    for (const key of ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'])
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    return snapshot() !== original
  })
}
module.exports = { rowAdapter, uiRuntime, probe }
