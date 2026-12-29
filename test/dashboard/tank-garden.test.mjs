// The Aquarium and the Greenhouse beyond the scenes' contract: the Aquarium's moving labels never pile up (its pure
// placement fuzzed, and the real view run through every state while its fish swim), the Greenhouse stays under the
// node cap with no hidden decoration, plant height is the member's time in the team, and both stop all motion when
// the team is paused or ended, hidden, or motion is reduced.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as D from './fake-dom.mjs'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as tank from '../../views/dashboard/scenes/tank.js'
import * as garden from '../../views/dashboard/scenes/garden.js'

const ROOT_H = [180, 260, 360].flatMap((h) => [h - S.HUD_PX, h - S.HUD_PX - S.STRIP_PX])
const WIDTHS = [800, 1400]
const STATES = ['working', 'waiting', 'needs-permission', 'idle', 'starting', 'closed', 'unknown', 'left']
const LONG = 'dev-' + 'x'.repeat(27)
const T = { timeout: 20_000 }

/** A seeded random source, so a failing case can be replayed. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function crew(n, { names = [], ageMs = (i) => i * 10_000 } = {}) {
  const out = [{ key: 'lead#0', name: 'lead', status: 'working', lead: true, stars: 2, ageMs: 60_000 }]
  for (let i = 0; i < n; i++) {
    const name = names[i] || 'dev-' + String.fromCharCode(97 + i)
    out.push({ key: name + '#' + (i + 1), name, status: STATES[i % STATES.length], lead: false, stars: i % 3 === 1 ? 9 : 0, ageMs: ageMs(i) })
  }
  return out
}
const model = (c, over = {}) => ({ title: 'Run', state: 'live', crew: c, ...over })
const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
const inside = (r, lane) => r.x >= lane.x - 0.01 && r.y >= lane.y - 0.01 && r.x + r.w <= lane.x + lane.w + 0.01 && r.y + r.h <= lane.y + lane.h + 0.01

function mount(mod, { reduced = false } = {}) {
  const env = D.install({ reduced })
  const root = env.document.createElement('div')
  env.document.body.appendChild(root)
  const api = { svg: C.svg, reduced: () => reduced, now: env.clock.now }
  let view
  try {
    view = mod.createView(root, api)
  } catch (err) {
    env.restore()
    throw err
  }
  return {
    env, root, view,
    show(m, w, h) { view.build(m); view.resize(w, h); view.run(true) },
    done() { try { view.destroy() } finally { env.restore() } },
  }
}
/** Each drawn member label's box in px: its plate's rectangle moved by the label group's translate. */
function labelBoxes(root) {
  const out = []
  for (const el of root.querySelectorAll('[data-member]')) {
    if (el.namespaceURI !== D.SVG_NS) continue
    const lbl = el.children.find((c) => (c.getAttribute('class') || '').split(' ').includes('lbl'))
    const plate = lbl && lbl.children.find((c) => c.localName === 'rect')
    assert.ok(plate, 'a label with a plate for ' + el.getAttribute('data-member'))
    const m = /translate\(([-\d.]+) ([-\d.]+)\)/.exec(lbl.getAttribute('transform') || '')
    const [tx, ty] = m ? [Number(m[1]), Number(m[2])] : [0, 0]
    out.push({
      key: el.getAttribute('data-member'),
      lane: { x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')), w: Number(el.getAttribute('width')), h: Number(el.getAttribute('height')) },
      box: { x: tx + Number(plate.getAttribute('x')), y: ty + Number(plate.getAttribute('y')), w: Number(plate.getAttribute('width')), h: Number(plate.getAttribute('height')) },
    })
  }
  return out
}
function assertLabelsApart(root, where) {
  const b = labelBoxes(root)
  for (const r of b) assert.ok(inside(r.box, r.lane), r.key + "'s label leaves its lane " + where + ': ' + JSON.stringify(r))
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) assert.ok(!overlap(b[i].box, b[j].box), b[i].key + ' and ' + b[j].key + ' overlap ' + where)
  return b.length
}

// ---------------------------------------------------------------- Aquarium

test('tank: placeLabel keeps any label in its lane, so labels never overlap (fuzzed: 3, 5, 10 crew, 800 / 1400 x every root height)', T, () => {
  const rand = rng(0x7a9c)
  let checked = 0
  for (const crewN of [3, 5, 10]) {
    for (const w of WIDTHS) {
      for (const h of ROOT_H) {
        const g = tank.geometry(crewN + 1, w, h)
        if (g.mode === 'roster') continue
        for (let round = 0; round < 300; round++) {
          const boxes = g.boxes.map((lane) => {
            // Anywhere, even far outside the view (a fish swimming out); any size up to the lane's.
            const anchor = { x: -300 + rand() * (w + 600), y: -300 + rand() * (h + 600) }
            const size = { w: 1 + rand() * lane.w, h: 1 + rand() * Math.min(lane.h, 40) }
            const r = tank.placeLabel(lane, anchor, size)
            assert.ok(inside(r, lane), 'inside its lane')
            return r
          })
          for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), 'labels ' + i + ' and ' + j + ' overlap at ' + crewN + ' crew ' + w + 'x' + h)
          checked++
        }
      }
    }
  }
  assert.ok(checked > 3000, 'the fuzz ran (' + checked + ' rounds)')
})

test('tank: a label bigger than its lane is held to the lane', T, () => {
  const lane = { x: 10, y: 20, w: 60, h: 100 }
  const r = tank.placeLabel(lane, { x: 500, y: -50 }, { w: 90, h: 140 })
  assert.deepEqual(r, { x: 10, y: 20, w: 60, h: 100 })
})

test('tank: the real view, fish swimming through every state, keeps each label in its lane and apart from the others', T, () => {
  for (const n of [3, 5, 10]) {
    for (const w of WIDTHS) {
      for (const h of [ROOT_H[1], ROOT_H[4]]) {
        const v = mount(tank)
        try {
          let m = model(crew(n, { names: n === 3 ? [LONG, '<b>x</b>'] : [] }))
          v.show(m, w, h)
          const rand = rng(n * 1000 + w + h)
          let seen = 0
          for (let t = 0; t < 120; t++) {
            v.env.clock.advance(50)
            if (t % 10 === 5) {
              // Someone changes state mid-swim (a fish heading for the surface, the glass or the sand).
              const c = m.crew[1 + Math.floor(rand() * n)]
              m = { ...m, crew: m.crew.map((x) => (x === c ? { ...x, status: STATES[Math.floor(rand() * 7)] } : x)) }
              v.view.status(m, c.key)
            }
            if (t % 25 === 0) v.view.fly(m.crew[0].key, m.crew[n].key)
            seen += assertLabelsApart(v.root, 'at ' + n + ' crew ' + w + 'x' + h + ' frame ' + t)
          }
          if (seen === 0) assert.equal(v.root.querySelectorAll('.r-row').length, n + 1, 'no scene labels: the roster stands for them')
        } finally {
          v.done()
        }
      }
    }
  }
})

test('tank: a leaving fish swims away, but its label stays in its own lane until the member is dropped', T, () => {
  const v = mount(tank)
  try {
    let m = model(crew(4))
    v.show(m, 1400, ROOT_H[4])
    m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-b#2' ? { ...c, status: 'left' } : c)) }
    v.view.status(m, 'dev-b#2')
    for (let t = 0; t < 40; t++) {
      v.env.clock.advance(50)
      assertLabelsApart(v.root, 'while leaving, frame ' + t)
    }
  } finally {
    v.done()
  }
})

test('tank: a leaving fish goes on from where it is on a rebuild, never back into its lane', T, () => {
  const v = mount(tank)
  try {
    let m = model(crew(4))
    v.show(m, 1400, ROOT_H[4])
    m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-b#2' ? { ...c, status: 'left' } : c)) }
    v.view.status(m, 'dev-b#2')
    v.env.clock.advance(1500)
    const xOf = () => {
      const g = v.root.querySelectorAll('[data-hit]').find((e) => e.getAttribute('data-hit') === 'dev-b#2')
      return Number(/translate\((-?[\d.]+)/.exec(g.getAttribute('transform'))[1])
    }
    const before = xOf()
    v.view.resize(1400, ROOT_H[4]) // a rebuild at the same size
    assert.ok(Math.abs(xOf() - before) < 1, 'the fish stayed at ' + before + ', not ' + xOf())
  } finally {
    v.done()
  }
})

test('tank: the loop runs only while the team is live, shown and motion is allowed', T, () => {
  const v = mount(tank)
  try {
    let m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    v.env.clock.advance(100)
    assert.equal(v.env.clock.live().raf, 1, 'live: one loop')
    m = { ...m, state: 'paused' }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 0, 'paused: no frame')
    v.view.fly('dev-a#1', 'dev-b#2')
    assert.equal(v.env.clock.live().raf, 0, 'a message while paused starts no loop')
    assert.ok(v.root.querySelectorAll('[data-fx]').length > 0, 'it shows as outlines instead')
    m = { ...m, state: 'live' }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 1, 'resumed')
    m = { ...m, state: 'ended', crew: m.crew.map((c) => ({ ...c, status: 'idle' })) }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 0, 'ended: no frame')
    v.env.clock.advance(10_000)
    assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 }, 'nothing left once ended')
  } finally {
    v.done()
  }
})

test('tank: at most 30 frames a second', T, () => {
  const v = mount(tank)
  try {
    v.show(model(crew(3)), 1400, ROOT_H[2])
    const f = [...v.root.querySelectorAll('.t-fishg')][1]
    let moves = 0
    let last = f.getAttribute('transform')
    for (let i = 0; i < 60; i++) {
      v.env.clock.advance(16) // the fake requestAnimationFrame runs every 16 ms
      const now = f.getAttribute('transform')
      if (now !== last) moves++
      last = now
    }
    assert.ok(moves > 10 && moves <= 31, 'about 30 steps in ~1 s, got ' + moves)
  } finally {
    v.done()
  }
})

test('tank: reduced motion puts every fish at its state\'s spot and a message is an outline on both ends', T, () => {
  const v = mount(tank, { reduced: true })
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    const before = [...v.root.querySelectorAll('.t-fishg')].map((e) => e.getAttribute('transform'))
    v.env.clock.advance(2000)
    assert.deepEqual([...v.root.querySelectorAll('.t-fishg')].map((e) => e.getAttribute('transform')), before, 'nothing moved')
    v.view.fly('dev-a#1', 'dev-b#2')
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 2, 'two outlines')
    assert.deepEqual(v.env.clock.live(), { timeout: 2, interval: 0, raf: 0 }, 'one timer per outline, nothing else')
    assertLabelsApart(v.root, 'reduced')
  } finally {
    v.done()
  }
})

test('tank: stars are starfish on the sand (five at most a member), the same after a rebuild', T, () => {
  const v = mount(tank)
  try {
    const m = model(crew(5))
    v.show(m, 1400, ROOT_H[2])
    const want = m.crew.reduce((s, c) => s + Math.min(5, c.stars), 0)
    assert.equal(v.root.querySelectorAll('.t-starfish').length, want)
    const m2 = { ...m, crew: m.crew.map((c) => (c.key === 'dev-a#1' ? { ...c, stars: 1 } : c)) }
    v.view.star(m2, 'dev-a#1')
    assert.equal(v.root.querySelectorAll('.t-starfish').length, want + 1)
    assert.equal(v.root.querySelectorAll('.t-starfish.sink').length, 1, 'the new one sinks')
  } finally {
    v.done()
  }
})

// ---------------------------------------------------------------- Greenhouse

test('garden: at most 1000 SVG nodes at 10 + lead, in every state, size and with every star, and no hidden decoration', T, () => {
  for (const state of ['live', 'paused', 'ended']) {
    for (const w of WIDTHS) {
      for (const h of ROOT_H) {
        const v = mount(garden)
        try {
          const c = crew(10).map((x) => ({ ...x, stars: 9 }))
          v.show(model(c, { state }), w, h)
          v.view.fly('dev-a#1', 'dev-b#2')
          const nodes = v.root.descendants().filter((e) => e.namespaceURI === D.SVG_NS)
          assert.ok(nodes.length <= 1000, state + ' ' + w + 'x' + h + ': ' + nodes.length + ' SVG nodes')
          assert.equal(v.root.querySelectorAll('.g-spark').length, 0, 'no spark circles')
          assert.equal(v.root.querySelectorAll('.g-snow').length, state === 'ended' ? 3 : 0, 'snow only once ended')
          assert.equal(v.root.querySelectorAll('.g-nstar').length, state === 'paused' ? 5 : 0, 'night stars only while paused')
        } finally {
          v.done()
        }
      }
    }
  }
})

test('garden: labels sit in their own slots on the board, apart, at 3, 5 and 10 crew', T, () => {
  for (const n of [3, 5, 10]) {
    for (const w of WIDTHS) {
      for (const h of ROOT_H) {
        const v = mount(garden)
        try {
          v.show(model(crew(n, { names: n === 3 ? [LONG] : [] })), w, h)
          const k = assertLabelsApart(v.root, n + ' crew ' + w + 'x' + h)
          if (!k) assert.equal(v.root.querySelectorAll('.r-row').length, n + 1, 'the roster stands for the labels')
        } finally {
          v.done()
        }
      }
    }
  }
})

test("garden: a plant's height is its time in the team against the longest; equal when unknown; a sprout when new", T, () => {
  const grows = (v) => [...v.root.querySelectorAll('.g-grow')].map((g) => Number(/translateY\(([-\d.]+)px\)/.exec(g.style.transform)[1]))
  const v = mount(garden)
  try {
    const c = [
      { key: 'lead#0', name: 'lead', status: 'working', lead: true, stars: 0, ageMs: 100_000 },
      { key: 'a#1', name: 'a', status: 'working', lead: false, stars: 0, ageMs: 50_000 },
      { key: 'b#2', name: 'b', status: 'idle', lead: false, stars: 0, ageMs: 0 },
      { key: 'c#3', name: 'c', status: 'starting', lead: false, stars: 0, ageMs: null },
    ]
    v.show(model(c), 1400, ROOT_H[4])
    const [lead, a, b, cc] = grows(v)
    assert.equal(lead, 0, 'the longest in the team is full height')
    assert.equal(a, 25, 'half the time, half the growth (50 units of stem range)')
    assert.equal(b, 50, 'just in: the shortest')
    assert.equal(cc, 50, 'a new hire is a sprout')
    v.view.layout(model(c.map((x) => ({ ...x, ageMs: null }))))
    assert.deepEqual(grows(v).slice(0, 3), [25, 25, 25], 'unknown: all equal')
  } finally {
    v.done()
  }
})

test('garden: no loop at all; a flight is the only animation frame, and only while it is in the air', T, () => {
  const v = mount(garden)
  try {
    v.show(model(crew(5)), 1400, ROOT_H[2])
    assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 }, 'a still greenhouse runs nothing')
    v.view.fly('dev-a#1', 'dev-b#2')
    assert.equal(v.env.clock.live().raf, 1)
    v.env.clock.advance(1500)
    assert.equal(v.env.clock.live().raf, 0, 'landed')
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 0)
  } finally {
    v.done()
  }
})

test('garden: hidden mid-sow, the new plant is up and nothing is left running', T, () => {
  const v = mount(garden)
  try {
    let m = model(crew(4))
    v.show(m, 1400, ROOT_H[2])
    m = { ...m, crew: [...m.crew, { key: 'new#9', name: 'new', status: 'starting', lead: false, stars: 0, ageMs: null }] }
    v.view.layout(m)
    v.env.clock.advance(400)
    assert.ok(v.root.querySelectorAll('[data-fx]').length > 0, 'the seed falls')
    v.view.run(false)
    assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 })
    assert.equal(v.root.querySelectorAll('[data-fx]').length, 0)
    assert.equal(v.root.querySelectorAll('.fresh').length, 0)
    const badge = v.root.querySelectorAll('[data-member]').find((e) => e.getAttribute('data-member') === 'new#9').querySelector('.g-badge')
    assert.equal(badge.style.visibility, '', 'the sprout is up (its badge shows)')
  } finally {
    v.done()
  }
})

test('garden: permission given waters the plant (motion only), reduced shows outlines and moves nothing', T, () => {
  const v = mount(garden)
  try {
    let m = model(crew(4).map((c) => (c.key === 'dev-c#3' ? { ...c, status: 'needs-permission' } : c)))
    v.show(m, 1400, ROOT_H[2])
    m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-c#3' ? { ...c, status: 'working' } : c)) }
    v.view.status(m, 'dev-c#3')
    assert.equal(v.root.querySelectorAll('.g-shower').length, 1)
    v.env.clock.advance(2000)
    assert.equal(v.root.querySelectorAll('.g-shower').length, 0)
  } finally {
    v.done()
  }
  const r = mount(garden, { reduced: true })
  try {
    r.show(model(crew(4)), 1400, ROOT_H[2])
    r.view.fly('dev-a#1', 'dev-b#2')
    assert.equal(r.root.querySelectorAll('[data-fx]').length, 2)
    assert.deepEqual(r.env.clock.live(), { timeout: 2, interval: 0, raf: 0 }, 'one timer per outline, nothing else')
  } finally {
    r.done()
  }
})

test('tank and garden: each member\'s moving art carries data-hit with its key, never an effect', T, () => {
  for (const mod of [tank, garden]) {
    const v = mount(mod)
    try {
      const m = model(crew(5))
      v.show(m, 1400, ROOT_H[2])
      v.view.fly('dev-a#1', 'dev-b#2')
      const hits = v.root.querySelectorAll('[data-hit]')
      assert.deepEqual(hits.map((e) => e.getAttribute('data-hit')).sort(), m.crew.map((c) => c.key).sort())
      assert.ok(hits.every((e) => !e.hasAttribute('data-fx') && !e.closest('[data-fx]')))
    } finally {
      v.done()
    }
  }
})

test('tank and garden: run(false) marks the scene stopped (held by CSS), a redraw keeps it, run(true) clears it', T, () => {
  for (const mod of [tank, garden]) {
    const v = mount(mod)
    try {
      v.show(model(crew(5)), 1400, ROOT_H[2])
      const top = () => v.root.querySelector('svg')
      assert.ok(!top().classList.contains('stopped'))
      v.view.run(false)
      assert.ok(top().classList.contains('stopped'))
      v.view.resize(1300, ROOT_H[2])
      assert.ok(top().classList.contains('stopped'), 'a redraw while not running keeps stopped')
      v.view.run(true)
      assert.ok(!top().classList.contains('stopped'))
    } finally {
      v.done()
    }
  }
})

test('garden: an ended team\'s snow falls about 10 s, then stays still (a fixed count of passes, held forwards)', T, () => {
  const v = mount(garden)
  try {
    v.show(Object.assign(model(crew(5)), { state: 'ended' }), 1400, ROOT_H[2])
    const sheets = v.root.querySelectorAll('.g-snow')
    assert.equal(sheets.length, 3)
    for (const s of sheets) {
      const st = s.getAttribute('style')
      const num = (k) => Number(new RegExp(k + ':(-?[\\d.]+)').exec(st)[1])
      const ends = num('animation-iteration-count') * num('animation-duration') + num('animation-delay')
      assert.ok(Math.abs(ends - 10) < 0.1, 'a sheet stops 10 s after it is drawn, not ' + ends)
      assert.match(st, /animation-fill-mode:forwards/)
    }
  } finally {
    v.done()
  }
})

test('tank and garden: no glyph of the scene under 9 px, even shrunk beside the roster (badges, the pot star)', T, () => {
  for (const mod of [tank, garden]) {
    const v = mount(mod)
    try {
      const m = model(crew(10))
      v.show(m, 800, ROOT_H[1])
      const top = v.root.querySelector(mod === tank ? '.tank' : '.garden') // the roster comes first
      assert.ok(top)
      for (const g of top.querySelectorAll('.glyph')) assert.ok(Number(g.getAttribute('font-size')) >= 9, 'badge glyph ' + g.getAttribute('font-size'))
      if (mod === garden) assert.equal(top.querySelectorAll('.g-potstar').length, 0, 'the pot star is left out where it would read under 9 px')
    } finally {
      v.done()
    }
  }
})

test('garden: the snow falls once per end; a redraw picks it up where it is, a new end starts it again', T, () => {
  const v = mount(garden)
  try {
    const ended = Object.assign(model(crew(5)), { state: 'ended' })
    v.show(ended, 1400, ROOT_H[2])
    const ends = () => v.root.querySelectorAll('.g-snow').map((s) => {
      const st = s.getAttribute('style')
      const num = (k) => Number(new RegExp(k + ':(-?[\\d.]+)').exec(st)[1])
      return num('animation-iteration-count') * num('animation-duration') + num('animation-delay')
    })
    v.env.clock.advance(4000)
    v.view.resize(1300, ROOT_H[2])
    for (const e of ends()) assert.ok(Math.abs(e - 6) < 0.1, 'after 4 s a redraw has 6 s of snow left, not ' + e)
    v.env.clock.advance(20_000)
    v.view.resize(1400, ROOT_H[2])
    for (const e of ends()) assert.ok(e <= 0, 'long after the end a redraw shows the snow at rest')
    v.view.team(Object.assign(model(crew(5)), { state: 'live' }))
    v.view.team(ended)
    for (const e of ends()) assert.ok(Math.abs(e - 10) < 0.1, 'a new end falls again')
  } finally {
    v.done()
  }
})

test('tank and garden: up to ten crew get ten different colours (C.hue), the lead its own', T, () => {
  for (const mod of [tank, garden]) {
    const v = mount(mod)
    try {
      const m = model(crew(10))
      v.show(m, 1400, ROOT_H[4])
      const sel = mod === tank ? '.t-skin' : '.g-band'
      const colours = []
      for (const c of m.crew) {
        const hit = v.root.querySelectorAll('[data-hit]').find((e) => e.getAttribute('data-hit') === c.key)
        const el = hit.descendants().find((e) => (e.getAttribute('class') || '').split(' ').includes(sel.slice(1)) && e.getAttribute('fill'))
        colours.push(el && el.getAttribute('fill'))
      }
      assert.equal(new Set(colours.slice(1)).size, 10, 'crew colours: ' + colours.join(' '))
    } finally {
      v.done()
    }
  }
})

test('tank and garden: roster rows are kept by key through a status change and a redraw (a focused row keeps the keyboard)', T, () => {
  for (const mod of [tank, garden]) {
    const v = mount(mod)
    try {
      let m = model(crew(10))
      v.show(m, 800, ROOT_H[1])
      const rowOf = (k) => v.root.querySelectorAll('.r-row').find((r) => r.getAttribute('data-member') === k)
      const held = rowOf('dev-b#2')
      assert.ok(held, 'the view shows the roster')
      m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-c#3' ? { ...c, status: 'needs-permission' } : c)) }
      v.view.status(m, 'dev-c#3')
      assert.equal(rowOf('dev-b#2'), held, 'kept through a status change')
      v.view.resize(800, ROOT_H[1])
      assert.equal(rowOf('dev-b#2'), held, 'kept through a redraw')
      assert.equal(v.root.querySelectorAll('.dash-roster').length, 1, 'one roster box')
      assert.equal(v.root.children[0].getAttribute('class'), 'dash-roster', 'the roster stays first')
      v.view.resize(1400, ROOT_H[4]) // room for the scene: the roster goes
      assert.equal(v.root.querySelectorAll('.dash-roster').length, 0)
    } finally {
      v.done()
    }
  }
})

test('tank and garden: a message in flight goes on through a hire, a leave, a star and a resize, and ends when its receiver is dropped', T, () => {
  for (const [mod, cls] of [[tank, '.t-flight'], [garden, '.g-flight']]) {
    for (const [w, h] of [[1400, ROOT_H[2]], [800, ROOT_H[1]]]) {
      const v = mount(mod)
      try {
        const where = cls + ' ' + w
        let m = model(crew(w === 800 ? 10 : 4))
        v.show(m, w, h)
        const top = () => v.root.querySelectorAll('svg').at(-1)
        const at = (el) => (el.getAttribute('transform') || '').match(/[-\d.]+/g).map(Number)
        v.view.fly('dev-a#1', 'dev-b#2')
        v.view.fly('dev-a#1', 'dev-c#3')
        const [one, other] = v.root.querySelectorAll(cls)
        v.env.clock.advance(300)
        m = { ...m, crew: [...m.crew, { key: 'new#99', name: 'new', status: 'starting', lead: false, stars: 0, ageMs: null }] }
        v.view.layout(m)
        assert.ok(top().contains(one) && top().contains(other), 'in the new drawing, ' + where)
        const before = at(one)
        v.env.clock.advance(100)
        assert.notDeepEqual(at(one), before, 'still flying, ' + where)
        m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-d#4' ? { ...c, status: 'idle' } : c)) }
        v.view.status(m, 'dev-d#4')
        v.view.star({ ...m, crew: m.crew.map((c) => (c.key === 'dev-d#4' ? { ...c, stars: 1 } : c)) }, 'dev-d#4')
        v.view.resize(w - 10, h)
        assert.ok(top().contains(one) && top().contains(other), where)
        m = { ...m, crew: m.crew.filter((c) => c.key !== 'dev-c#3') }
        v.view.layout(m)
        assert.ok(top().contains(one) && !v.root.contains(other), 'only the one to who is gone ends, ' + where)
        v.env.clock.advance(2000)
        assert.equal(v.root.querySelectorAll(cls).length, 0, 'landed, ' + where)
        assert.equal(v.env.clock.live().raf, mod === tank ? 1 : 0)
        v.view.fly('dev-a#1', 'dev-b#2')
        v.view.build(m)
        assert.equal(v.root.querySelectorAll(cls).length, 0, 'a build starts from nothing in the air, ' + where)
        v.view.fly('dev-a#1', 'dev-b#2')
        v.view.team({ ...m, state: 'paused' })
        assert.equal(v.root.querySelectorAll(cls).length, 0, 'paused, ' + where)
      } finally {
        v.done()
      }
    }
  }
})
