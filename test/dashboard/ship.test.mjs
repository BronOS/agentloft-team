// The Starship view beyond the shared contract: plates never overlap, the stars never move in reduced motion and stop when hidden, the
// infinite animations stay under the cap at 10 + lead, an idle member and the flame are still, and an envelope's
// animation frame stops when it lands or the team pauses.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import * as D from './fake-dom.mjs'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as ship from '../../views/dashboard/scenes/ship.js'

const ROOT_H = [180, 260, 360].flatMap((h) => [h - S.HUD_PX, h - S.HUD_PX - S.STRIP_PX])
const STATES = ['working', 'waiting', 'needs-permission', 'idle', 'starting', 'closed', 'unknown']
const OPTS = { timeout: 10_000 }
const css = readFileSync(new URL('../../views/dashboard/dashboard.css', import.meta.url), 'utf8')

function crew(n) {
  const out = [{ key: 'lead#0', name: 'lead', status: 'working', lead: true, stars: 0, ageMs: null }]
  for (let i = 0; i < n; i++) out.push({ key: 'dev-' + i + '#' + (i + 1), name: 'dev-' + i, status: STATES[i % STATES.length], lead: false, stars: 0, ageMs: null })
  return out
}
const model = (c, over = {}) => ({ title: 'Run', state: 'live', crew: c, ...over })

/** Web Animations on the fake elements, recorded; restore() takes them off again. */
function fakeAnimate() {
  const made = []
  D.Element.prototype.animate = function () {
    const a = { playbackRate: 1, playState: 'running', pause() { this.playState = 'paused' }, play() { this.playState = 'running' }, cancel() { this.playState = 'idle' } }
    made.push(a)
    return a
  }
  return { made, restore() { delete D.Element.prototype.animate } }
}

function mount({ reduced = false } = {}) {
  const env = D.install({ reduced })
  const api = { svg: C.svg, reduced: () => reduced, now: env.clock.now }
  const root = env.document.createElement('div')
  env.document.body.appendChild(root)
  const view = ship.createView(root, api)
  return { env, root, view, show(m, w, h) { view.build(m); view.resize(w, h); view.run(true) }, done() { try { view.destroy() } finally { env.restore() } } }
}

test('name plates never run into each other, whatever the state word, at every panel size', OPTS, () => {
  for (const status of ['waiting', 'needs-permission', 'working', 'starting']) {
    for (const n of [3, 6, 8, 10]) {
      for (const w of [800, 1100, 1400]) {
        for (const h of ROOT_H) {
          const v = mount()
          try {
            const c = crew(n).map((m, i) => (i ? { ...m, status, name: 'reviewer-' + i } : m))
            v.show(model(c), w, h)
            const boxes = v.root.querySelectorAll('.crew-tag').map((t) => {
              const tx = Number(/translate\(([-\d.]+)px/.exec(t.style.transform)[1])
              const p = t.querySelector('.plate')
              return p && [tx + Number(p.getAttribute('x')), tx + Number(p.getAttribute('x')) + Number(p.getAttribute('width'))]
            }).filter(Boolean).sort((a, b) => a[0] - b[0])
            for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1], status + ', ' + n + ' crew at ' + w + 'x' + h + ': plates ' + (i - 1) + ' and ' + i + ' overlap')
          } finally {
            v.done()
          }
        }
      }
    }
  }
})

test("an idle member's z z z is at least 9 screen px however small the ship", OPTS, () => {
  for (const [w, h] of [[800, ROOT_H[1]], [1400, ROOT_H[0]], [1400, ROOT_H[5]]]) {
    const v = mount()
    try {
      v.show(model(crew(4)), w, h)
      const s = ship.geometry(5, w, h).s
      const zz = v.root.querySelector('.zz')
      const k = Number(/scale\(([\d.]+)\)/.exec(zz.getAttribute('transform'))[1])
      const font = Number(/\.ship-svg \.zz text \{[^}]*?(\d+)px/.exec(css)[1])
      assert.ok(font * k * s >= 9 - 1e-6, 'z z z at ' + (font * k * s).toFixed(1) + ' px at ' + w + 'x' + h)
    } finally {
      v.done()
    }
  }
})

test('five crew wear five suit colours, and a hire repaints nobody', OPTS, () => {
  const v = mount()
  try {
    const suits = () => new Map(v.root.querySelectorAll('.station').map((st) => [st.getAttribute('data-hit'), st.querySelectorAll('rect.suit').find((r) => r.getAttribute('height') === '24').getAttribute('fill')]))
    const c = crew(5).map((m) => ({ ...m, status: 'working' }))
    v.show(model(c), 1400, ROOT_H[2])
    const before = suits()
    const colours = c.slice(1).map((m) => before.get(m.key))
    assert.equal(new Set(colours).size, 5, 'five colours: ' + colours.join(' '))
    assert.ok(!colours.includes(before.get('lead#0')), "the lead's own colour is not a crew one")
    const more = [...c, { key: 'dev-x#9', name: 'dev-x', status: 'working', lead: false, stars: 0, ageMs: null }]
    v.view.team(model(more))
    const after = suits()
    for (const m of c) assert.equal(after.get(m.key), before.get(m.key), m.key + ' keeps its colour')
    assert.equal(new Set(more.slice(1).map((m) => after.get(m.key))).size, 6)
  } finally {
    v.done()
  }
})

test('roster rows are kept by key across a status push, a hire and a resize', OPTS, () => {
  const v = mount()
  try {
    const c = crew(10)
    v.show(model(c), 800, ROOT_H[0])
    const rowOf = (key) => v.root.querySelectorAll('.r-row').find((r) => r.getAttribute('data-member') === key)
    const row = rowOf('dev-3#4')
    assert.ok(row, 'the roster is shown')
    const box = v.root.querySelector('.dash-roster')
    v.view.status(model(c.map((m) => (m.key === 'dev-1#2' ? { ...m, status: 'idle' } : m))), 'dev-1#2')
    assert.equal(rowOf('dev-3#4'), row, 'a status push keeps the row')
    const more = [...c, { key: 'dev-x#99', name: 'dev-x', status: 'working', lead: false, stars: 0, ageMs: null }]
    v.view.team(model(more))
    assert.equal(rowOf('dev-3#4'), row, 'a hire keeps the row')
    v.view.resize(820, ROOT_H[0])
    assert.equal(rowOf('dev-3#4'), row, 'a resize keeps the row')
    assert.equal(v.root.querySelector('.dash-roster'), box, 'and the box')
    assert.equal(v.root.querySelectorAll('.dash-roster').length, 1)
    v.view.resize(1400, ROOT_H[4])
    assert.equal(v.root.querySelectorAll('.dash-roster').length, 0, 'gone when the scene has room')
  } finally {
    v.done()
  }
})

test('names up to 10 characters are whole in the scene, else the roster shows them', OPTS, () => {
  for (const n of [4, 6, 8, 10]) {
    for (const w of [800, 1100, 1290, 1400]) {
      for (const h of ROOT_H) {
        const v = mount()
        try {
          const c = crew(n).map((m, i) => (i ? { ...m, name: 'review-a' + String(i).padStart(2, '0') } : m))
          v.show(model(c), w, h)
          const shown = v.root.querySelectorAll('.l-name').map((e) => e.firstChild.textContent).concat(v.root.querySelectorAll('.r-name').map((e) => e.textContent))
          for (const m of c) assert.ok(shown.some((t) => t === m.name || t.endsWith(' ' + m.name)), m.name + ' whole, ' + n + ' crew at ' + w + 'x' + h + ': ' + shown.join(' | '))
        } finally {
          v.done()
        }
      }
    }
  }
})

test('the lead stands at the helm, right of every crew label; 10 crew at 180 px get the roster', OPTS, () => {
  for (const w of [800, 1400]) {
    for (const h of ROOT_H) {
      const g = ship.geometry(4, w, h)
      if (g.mode === 'roster') continue
      const [lead, ...rest] = g.cells
      for (const c of rest) assert.ok(c.x + c.w <= lead.x, 'crew left of the lead at ' + w + 'x' + h)
    }
  }
  assert.equal(ship.geometry(11, 800, ROOT_H[0]).mode, 'roster')
  assert.equal(ship.geometry(4, 1400, ROOT_H[4]).mode, 'full')
})

test('reduced motion: the stars are never animated; a star and a message are outlines that go', OPTS, () => {
  const anim = fakeAnimate()
  const v = mount({ reduced: true })
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    v.view.status(m, 'dev-0#1')
    v.view.star(m, 'dev-1#2')
    v.view.fly('dev-0#1', 'dev-2#3')
    assert.equal(anim.made.length, 0, 'no star layer animated')
    assert.ok(v.root.querySelectorAll('.ship-outline').length >= 3, 'the star and both ends of the flight are outlined')
    assert.equal(v.env.clock.live().interval, 0)
    assert.equal(v.env.clock.live().raf, 0)
    v.env.clock.advance(3100)
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 0)
  } finally {
    v.done()
    anim.restore()
  }
})

test('the stars run only while shown and live: paused when hidden, coasting to a stop when the team pauses', OPTS, () => {
  const anim = fakeAnimate()
  const v = mount()
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    assert.equal(anim.made.length, 3, 'three star layers')
    v.env.clock.advance(5000)
    assert.ok(anim.made.every((a) => a.playState === 'running' && a.playbackRate > 0.2))
    v.view.team({ ...m, state: 'paused' })
    v.env.clock.advance(10_000)
    assert.ok(anim.made.every((a) => a.playState === 'paused'), 'a paused ship stops its stars')
    assert.equal(v.env.clock.live().interval, 0, 'and its speed ramp')
    v.view.team(m)
    v.env.clock.advance(5000)
    v.view.run(false)
    assert.ok(anim.made.every((a) => a.playState === 'paused'), 'hidden: nothing runs')
    assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 })
  } finally {
    v.done()
    anim.restore()
  }
})

test("an envelope's animation frame stops when it lands, and at once when the team pauses", OPTS, () => {
  const v = mount()
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    v.view.fly('dev-0#1', 'dev-1#2')
    assert.equal(v.env.clock.live().raf, 1, 'one loop for every flight')
    v.env.clock.advance(1500)
    assert.equal(v.env.clock.live().raf, 0)
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 0, 'landed and gone')
    v.view.fly('dev-0#1', 'dev-1#2')
    v.view.team({ ...m, state: 'paused' })
    assert.equal(v.env.clock.live().raf, 0, 'no frame while paused')
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 0)
    v.view.fly('dev-0#1', 'dev-1#2')
    assert.equal(v.env.clock.live().raf, 0, 'and no new flight while paused')
  } finally {
    v.done()
  }
})

test('each member\'s station (figure and console) carries data-hit with its key, never an effect', OPTS, () => {
  const v = mount()
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    v.view.fly('dev-0#1', 'dev-1#2')
    const hits = v.root.querySelectorAll('[data-hit]')
    assert.deepEqual(hits.map((e) => e.getAttribute('data-hit')).sort(), m.crew.map((c) => c.key).sort())
    assert.ok(hits.every((e) => e.classList.contains('station') && e.closest('[data-fx]') === null))
  } finally {
    v.done()
  }
})

test('a redraw while hidden keeps the scene stopped', OPTS, () => {
  const v = mount()
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    v.view.run(false)
    v.view.resize(1200, ROOT_H[2])
    assert.ok(v.root.querySelector('svg').classList.contains('stopped'), 'resized while hidden')
    v.view.build(model(crew(6)))
    assert.ok(v.root.querySelector('svg').classList.contains('stopped'), 'rebuilt while hidden')
    v.view.run(true)
    assert.ok(!v.root.querySelector('svg').classList.contains('stopped'))
  } finally {
    v.done()
  }
})

test('paused or ended: the decoration stops, the needs-you bob keeps moving', OPTS, () => {
  const section = css.slice(css.indexOf('/* ---- view: ship ---- */'), css.indexOf('/* ---- view: tank ---- */'))
  const still = section.split('\n').filter((l) => l.startsWith('.ship-svg:is(.paused, .ended)') && /animation: none/.test(l)).join('\n')
  for (const part of ['.lines', '.lamp', '.arm-f', '.ls-waiting .badge-in']) assert.ok(still.includes(part), 'stops ' + part)
  assert.doesNotMatch(still, /needs-permission|badge-bob/, 'the person’s mark keeps moving')
  assert.doesNotMatch(section, /\.(?:paused|ended)[^{]*\{[^}]*animation-play-state: paused/, 'no other rule pauses the marks')
})

test('the stylesheet: idle, the flame and the stars have no infinite animation; 10 + lead stay under 30', OPTS, () => {
  const section = css.slice(css.indexOf('/* ---- view: ship ---- */'), css.indexOf('/* ---- view: tank ---- */'))
  assert.ok(section.length > 100, 'the ship section is there')
  const rules = section.split('\n').filter((l) => /\banimation:/.test(l) && /infinite/.test(l))
  const perState = {}
  let global = 0
  for (const r of rules) {
    const states = [...new Set([...r.matchAll(/\.(?:st|ls)-([a-z-]+)/g)].map((x) => x[1]))]
    assert.ok(!states.some((s) => ['idle', 'closed', 'unknown', 'starting', 'left'].includes(s)), 'a still state never loops: ' + r)
    assert.doesNotMatch(r, /flame|star/, 'steady flame, stars by WAAPI only: ' + r)
    if (states.length) for (const s of states) perState[s] = (perState[s] || 0) + 1
    else global += 1
  }
  const worst = Math.max(0, ...Object.values(perState))
  const total = 11 * worst + global + 3 // three star layers
  assert.ok(total <= 30, 'at most 30 infinite animations at 10 + lead, worst case ' + total)
})
