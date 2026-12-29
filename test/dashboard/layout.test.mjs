// What QA found in a browser while the dashboard was built: labels at their members, whole names, colours apart, a kept focus.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as D from './fake-dom.mjs'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as tank from '../../views/dashboard/scenes/tank.js'
import * as atc from '../../views/dashboard/scenes/atc.js'
import * as garden from '../../views/dashboard/scenes/garden.js'
import * as metro from '../../views/dashboard/scenes/metro.js'
import * as ship from '../../views/dashboard/scenes/ship.js'

const scenes = { atc, metro, ship, tank, garden }
const OPTS = { timeout: 10_000 }
const NAMES = ['dev-tara', 'dev-milo', 'qa-ines', 'design-kai', 'review-ash', 'dev-noor', 'docs-eli', 'sec-rui', 'dev-yuki', 'qa-omar']
const man = (name, i, over = {}) => ({ key: name + '#' + (i + 2), name, status: 'working', lead: false, stars: 0, ageMs: null, ...over })
const crew = (n, over = () => ({})) => [man('lead', -1, { lead: true }), ...NAMES.slice(0, n).map((x, i) => man(x, i, over(x, i)))]
const model = (c, over = {}) => ({ title: 'Run', state: 'live', crew: c, ...over })

function mount(mod) {
  const env = D.install({})
  const api = { svg: C.svg, reduced: () => false, now: env.clock.now }
  const root = env.document.createElement('div')
  env.document.body.appendChild(root)
  const view = mod.createView(root, api)
  return { env, root, view, done() { try { view.destroy() } finally { env.restore() } } }
}
const txOf = (el) => Number(/translate\((-?[\d.]+)/.exec(el.getAttribute('transform'))[1])
/** The text a person sees: without the <title> children (the tooltip keeps a cut name in full). */
const seen = (el) => el.childNodes.map((c) => (c.nodeType === 3 ? c.textContent : c.localName === 'title' ? '' : seen(c))).join('')

/** Per aquarium member: how far (px) the fish (its badge rides on it) is from the middle of its name plate. */
function strays(root) {
  return root.descendants().filter((e) => e.getAttribute('data-member')).map((pg) => {
    const badge = pg.children.find((c) => c.classes().includes('t-badge'))
    const lbl = pg.children[pg.children.length - 1]
    const plate = lbl.descendants().find((e) => e.localName === 'rect')
    const mid = txOf(lbl) + Number(plate.getAttribute('x') || 0) + Number(plate.getAttribute('width')) / 2
    return [pg.getAttribute('data-member'), Math.round(Math.abs(txOf(badge) - mid))]
  })
}

test('aquarium: after a resize of the zone every fish is still at its name plate', OPTS, () => {
  const v = mount(tank)
  try {
    const m = model(crew(5))
    v.view.build(m)
    v.view.resize(1100, 153)
    v.view.run(true)
    v.env.clock.advance(1000)
    assert.deepEqual(strays(v.root).filter(([, d]) => d > 30), [], 'settled')
    v.view.resize(1400, 153)
    v.env.clock.advance(1000)
    assert.deepEqual(strays(v.root).filter(([, d]) => d > 30), [], 'one second after the resize')
  } finally {
    v.done()
  }
})

test('aquarium: after a hire every fish is at its name plate within a second', OPTS, () => {
  const v = mount(tank)
  try {
    v.view.build(model(crew(5)))
    v.view.resize(1100, 153)
    v.view.run(true)
    v.env.clock.advance(1000)
    v.view.layout(model(crew(6)))
    v.env.clock.advance(1000)
    assert.deepEqual(strays(v.root).filter(([, d]) => d > 30), [])
  } finally {
    v.done()
  }
})

test('metro at 800 wide: short names are not cut (the mock-up shows them whole), so two members never read the same', OPTS, () => {
  const v = mount(metro)
  try {
    // all waiting, one star on dev-milo, as seen in the harness at 800x260 with 5 and 10 crew
    const c = crew(5, (x) => ({ status: 'waiting', stars: x === 'dev-milo' ? 1 : 0 }))
    v.view.build(model(c))
    v.view.resize(800, 233)
    v.view.run(true)
    const cut = c.filter((m) => !seen(v.root.descendants().find((e) => e.getAttribute('data-member') === m.key)).includes(m.name)).map((m) => m.name)
    assert.deepEqual(cut, [])
  } finally {
    v.done()
  }
})

test('metro: five members have five line colours (the colour is how a line is followed; the mock-up never repeats one under 10)', OPTS, () => {
  const v = mount(metro)
  try {
    v.view.build(model(crew(5)))
    v.view.resize(1400, 233)
    v.view.run(true)
    const colours = v.root.querySelectorAll('.track').map((t) => t.getAttribute('stroke'))
    assert.equal(new Set(colours).size, colours.length, 'line colours: ' + colours.join(' '))
  } finally {
    v.done()
  }
})

for (const key of ['atc', 'metro', 'ship']) { // ship keeps it: the control
  test(key + ': a member that has the keyboard keeps its element when another member changes state (D12: Enter or Space on a focused member)', OPTS, () => {
    const mod = scenes[key]
    const v = mount(mod)
    try {
      const c = crew(3)
      v.view.build(model(c))
      v.view.resize(1400, 233)
      v.view.run(true)
      const of = (k) => v.root.descendants().filter((e) => e.getAttribute('data-member') === k)
      const held = of(c[1].key)[0]
      const next = model(c.map((m, i) => (i === 2 ? { ...m, status: 'needs-permission' } : m)))
      v.view.status(next, c[2].key)
      assert.ok(of(c[1].key).includes(held), 'the focused element was thrown away, so the page drops the focus to the body')
    } finally {
      v.done()
    }
  })
}

// The panel at 180 px with 10 crew and the lead: the approved mock-up (fit on .stage; 13 px rows live, 11.5 halted,
// spec review qa 10b) still draws Air traffic's strips and the Metro's lines; the build falls back to the roster.
for (const [key, state, h] of [['atc', 'live', 180 - S.HUD_PX], ['atc', 'paused', 180 - S.HUD_PX - S.STRIP_PX], ['metro', 'live', 180 - S.HUD_PX]]) {
  test(`${key} ${state} at 800 x 180 with 10 crew: rows as in the mock-up, not the roster`, OPTS, () => {
    const box = scenes[key].slots(11, 800, h, state === 'paused')[0]
    assert.notEqual(box.w, C.ROSTER.colPx, 'slot ' + JSON.stringify(box))
  })
}

// Round 2, on 01cab15.
for (const [key, w, n] of [['tank', 800, 8], ['garden', 800, 8], ['ship', 1100, 10]]) {
  test(`${key} at ${w} x 260 with ${n} crew: names are whole or the view uses the roster (the mock-up shows them whole)`, OPTS, () => {
    const mod = scenes[key]
    const v = mount(mod)
    try {
      const c = crew(n, (x) => ({ status: 'waiting', stars: x === 'dev-milo' || x === 'dev-noor' ? 1 : 0 }))
      v.view.build(model(c))
      v.view.resize(w, 260 - S.HUD_PX)
      v.view.run(true)
      const cut = c.filter((m) => !seen(v.root.descendants().find((e) => e.getAttribute('data-member') === m.key)).includes(m.name)).map((m) => m.name)
      assert.deepEqual(cut, [])
    } finally {
      v.done()
    }
  })
}

test('the roster badge of a starting member is not idle\'s twin (design 4 and 9: dashed ring with "…" inside)', OPTS, () => {
  const env = D.install({})
  try {
    const box = env.document.createElement('div')
    env.document.body.appendChild(box)
    const roster = C.roster(box, [man('ana', 0, { status: 'idle' }), man('bo', 1, { status: 'starting' })], { cols: 1, rows: 10 })
    const draw = (el) => el.localName + [...el.attrs].filter(([k]) => k !== 'data-shape').map(([k, v]) => k + '=' + v).join(',') + '(' + el.childNodes.map((c) => (c.nodeType === 3 ? c.data : draw(c))).join('') + ')'
    const [a, b] = roster.querySelectorAll('svg').map(draw)
    assert.notEqual(a, b)
  } finally {
    env.restore()
  }
})
