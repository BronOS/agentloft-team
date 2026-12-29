// Air traffic and Metro map beyond the scenes' shared contract: the moving callsigns never overlap (the pure placement,
// fuzzed, and the drawn tags while planes fly), the frame cap, still and halted teams, and Metro's fixed rows.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import * as D from './fake-dom.mjs'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as A from '../../views/dashboard/scenes/atc.js'
import * as MT from '../../views/dashboard/scenes/metro.js'

const css = readFileSync(new URL('../../views/dashboard/dashboard.css', import.meta.url), 'utf8')
const ROOT_H = [180, 260, 360].flatMap((h) => [h - S.HUD_PX, h - S.HUD_PX - S.STRIP_PX])
const WIDTHS = [800, 1400]
const CREWS = [3, 5, 10]
const STATES = ['working', 'working', 'needs-permission', 'waiting', 'working', 'idle', 'starting']
const T = { timeout: 20_000 }

/** A small seeded random source, so a failing case can be replayed. */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

function crewOf(n, { rand = Math.random, long = false } = {}) {
  const out = [{ key: 'lead#0', name: 'lead', status: 'working', lead: true, coordinator: true, stars: 0, ageMs: 1 }]
  for (let i = 0; i < n; i++) {
    const len = long ? 3 + Math.floor(rand() * 29) : 6 + (i % 4)
    const name = ('dev-' + 'abcdefghijklmnopqrstuvwxyzabcdefgh'.slice(i, i + len)).slice(0, 31)
    out.push({ key: name + '#' + (i + 1), name, status: STATES[i % STATES.length], lead: false, stars: i % 3 === 1 ? 12 : 0, ageMs: 1 })
  }
  return out
}
const model = (crew, over = {}) => ({ title: 'Run', state: 'live', crew, ...over })

test('callsign placement: tags never overlap and stay inside, for 3, 5 and 10 crew at every root size (fuzzed)', T, () => {
  const rand = rng(20261204)
  let grids = 0
  let cases = 0
  for (const n of CREWS) {
    for (const w of WIDTHS) {
      for (const h of ROOT_H) {
        const g = A.geometry(n + 1, w, h)
        const area = { x0: g.board + 2, y0: 2, x1: g.sceneW - 2, y1: g.h - 2 }
        const keep = { x: g.sceneW - 120, y: 10, w: 90, h: 22 }
        for (let k = 0; k < 150; k++) {
          const crew = crewOf(n, { rand, long: k % 3 === 0 })
          // Half the runs clustered (planes converging on one fix), half spread over the airspace.
          const cx = area.x0 + rand() * (area.x1 - area.x0)
          const cy = area.y0 + rand() * (area.y1 - area.y0)
          const spread = k % 2 ? 30 : Math.max(area.x1 - area.x0, area.y1 - area.y0)
          const items = crew.map((m) => ({
            x: Math.max(area.x0, Math.min(area.x1, cx + (rand() - 0.5) * spread)),
            y: Math.max(area.y0, Math.min(area.y1, cy + (rand() - 0.5) * spread)),
            w: A.callWidth(m),
            gap: 16,
            rank: m.status === 'needs-permission' ? 0 : m.status === 'waiting' ? 1 : 2,
            spot: k % 5 === 0 ? Math.floor(rand() * 16) : -1,
          }))
          const bodies = items.map((it) => ({ x: it.x - 12, y: it.y - 12, w: 24, h: 24 }))
          const got = A.placeTags(items, area, { keep: [keep], bodies })
          cases++
          if (got.some((b) => b.spot < 0)) grids++
          const where = 'n=' + n + ' ' + w + 'x' + h + ' run ' + k
          got.forEach((b, i) => {
            assert.equal(b.hidden, false, 'every callsign shown, ' + where)
            assert.ok(b.x >= area.x0 - 0.01 && b.y >= area.y0 - 0.01 && b.x + b.w <= area.x1 + 0.01 && b.y + b.h <= area.y1 + 0.01, 'inside, ' + where)
            assert.ok(b.w >= items[i].w - 0.01, 'never narrower than its text, ' + where)
            if (b.spot >= 0) assert.ok(!overlap(b, keep), 'a tag beside its plane keeps off what must stay seen, ' + where)
            for (let j = i + 1; j < got.length; j++) assert.ok(!overlap(b, got[j]), 'tags ' + i + ' and ' + j + ' overlap, ' + where)
          })
        }
      }
    }
  }
  // The grid is the fallback, not the rule: most crowds are placed beside their planes.
  assert.ok(grids < cases / 2, 'grid fallback in ' + grids + ' of ' + cases)
})

test('callsign placement: a tag keeps its spot while nothing moves, and the urgent ones choose first', T, () => {
  const area = { x0: 0, y0: 0, x1: 600, y1: 200 }
  const items = [
    { x: 300, y: 100, w: 90, gap: 14, rank: 2, spot: -1 },
    { x: 310, y: 104, w: 90, gap: 14, rank: 0, spot: -1 },
  ]
  const first = A.placeTags(items, area)
  // The one that needs you (rank 0) took the first spot, to the right and above.
  assert.equal(first[1].spot, 0)
  const again = A.placeTags(items.map((it, i) => ({ ...it, spot: first[i].spot })), area)
  assert.deepEqual(again, first)
})

/** An Air traffic or Metro view in the fake page, shown at a size. Always end with done(). */
function mount(mod, { w = 800, h = 233, reduced = false } = {}) {
  const env = D.install({ reduced })
  const root = env.document.createElement('div')
  env.document.body.appendChild(root)
  const api = { svg: C.svg, reduced: () => reduced, now: env.clock.now }
  const view = mod.createView(root, api)
  return {
    env, root, view,
    show(m) { view.build(m); view.resize(w, h); view.run(true) },
    done() { try { view.destroy() } finally { env.restore() } },
  }
}
const translate = (el) => (el.getAttribute('transform') || '').match(/translate\(([-\d.]+)[ ,]([-\d.]+)\)/).slice(1).map(Number)

test('Air traffic: drawn callsigns never overlap while the planes fly (3, 5 and 10 crew, every size)', T, () => {
  for (const n of CREWS) {
    for (const w of WIDTHS) {
      for (const h of ROOT_H) {
        const v = mount(A, { w, h })
        try {
          v.show(model(crewOf(n)))
          for (let f = 0; f < 40; f++) {
            v.env.clock.advance(100)
            const tags = v.root.querySelectorAll('.callblock').filter((b) => b.getAttribute('display') !== 'none').map((b) => {
              const [x, cy] = translate(b.querySelector('.ctag'))
              return { x, y: cy - A.TAG_H / 2, w: Number(b.querySelector('.tag-plate').getAttribute('width')), h: A.TAG_H }
            })
            assert.ok(tags.length > 0, 'some planes in the air')
            for (let i = 0; i < tags.length; i++) {
              assert.ok(tags[i].x >= 0 && tags[i].y >= 0 && tags[i].y + tags[i].h <= h + 0.5, 'inside at n=' + n + ' ' + w + 'x' + h)
              for (let j = i + 1; j < tags.length; j++) assert.ok(!overlap(tags[i], tags[j]), 'callsigns overlap at n=' + n + ' ' + w + 'x' + h + ' frame ' + f)
            }
          }
        } finally {
          v.done()
        }
      }
    }
  }
})

test('Air traffic: at most 30 frames a second, and a callsign shows the name (cut long, the whole name kept)', T, () => {
  const v = mount(A)
  try {
    const crew = crewOf(4)
    crew[1] = { ...crew[1], name: 'dev-' + 'x'.repeat(27), key: 'long#1' }
    v.show(model(crew))
    const body = () => v.root.querySelectorAll('.plane')[0].children[1].getAttribute('transform')
    let changes = 0
    let prev = body()
    for (let t = 0; t < 1000; t += 4) {
      v.env.clock.advance(4)
      if (body() !== prev) changes++
      prev = body()
    }
    assert.ok(changes > 10 && changes <= 31, 'frames in a second: ' + changes)
    const tag = v.root.querySelectorAll('.callblock')[1]
    assert.ok(tag.textContent.includes('dev-xxxxxxxxx'), 'the callsign starts with the name')
    assert.ok(tag.querySelector('title').textContent === crew[1].name, 'the whole name in its title')
    const strip = v.root.querySelectorAll('[data-member]').find((e) => e.getAttribute('data-member') === 'long#1')
    assert.ok(strip.textContent.includes(crew[1].name))
  } finally {
    v.done()
  }
})

test('Air traffic: paused and ended teams hold still (no frame), a status change then puts the plane at its spot', T, () => {
  const v = mount(A)
  try {
    let m = model(crewOf(5))
    v.show(m)
    v.env.clock.advance(500)
    m = { ...m, state: 'paused' }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 0, 'no frame while paused')
    const pos = () => v.root.querySelectorAll('.plane').map((p) => p.children[1].getAttribute('transform'))
    const before = pos()
    v.env.clock.advance(2000)
    assert.deepEqual(pos(), before, 'nothing moved while paused')
    m = { ...m, crew: m.crew.map((c) => (c.key === m.crew[1].key ? { ...c, status: 'waiting' } : c)) }
    v.view.status(m, m.crew[1].key)
    assert.notEqual(pos()[1], before[1], 'the plane went to its gate')
    assert.equal(v.env.clock.live().raf, 0)
    m = { ...m, state: 'live' }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 1, 'moving again once resumed')
    m = { ...m, state: 'ended', crew: m.crew.map((c) => ({ ...c, status: 'idle' })) }
    v.view.team(m)
    assert.equal(v.env.clock.live().raf, 0, 'no frame once ended')
  } finally {
    v.done()
  }
})

test('Air traffic: a member who left flies off and fades; every member keeps its strip on the board', T, () => {
  const v = mount(A, { w: 1400, h: 315 })
  try {
    let m = model(crewOf(4))
    v.show(m)
    const key = m.crew[2].key
    m = { ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, status: 'left' } : c)) }
    v.view.status(m, key)
    const plane = () => v.root.querySelectorAll('.plane')[2]
    v.env.clock.advance(1700)
    assert.ok(Number(plane().getAttribute('opacity')) < 0.3, 'fading out')
    assert.equal(v.root.querySelectorAll('.strip').length, m.crew.length)
    assert.ok(v.root.querySelectorAll('.strip')[2].textContent.includes('left'))
  } finally {
    v.done()
  }
})

test('Metro map: rows never move, a train runs on its own line, and reduced motion keeps a working train off its depot', T, () => {
  for (const reduced of [false, true]) {
    const v = mount(MT, { w: 1400, h: 233, reduced })
    try {
      const m = model(crewOf(5))
      v.show(m)
      const boxes = () => v.root.querySelectorAll('[data-member]').map((e) => ['x', 'y', 'width', 'height'].map((k) => e.getAttribute(k)).join(','))
      const first = boxes()
      v.env.clock.advance(3000)
      assert.deepEqual(boxes(), first, 'the labels stay put')
      const g = MT.geometry(m.crew.length, 1400, 233)
      v.root.querySelectorAll('.train').forEach((tr, i) => {
        const [x, y] = translate(tr.children[0])
        // On its lane (its row) or past the bend toward the hub; never on another member's row.
        if (x <= g.xh) assert.ok(Math.abs(y - g.rows[i].y) < 0.6, 'train ' + i + ' on its own row')
        if (reduced && m.crew[i].status === 'working') assert.ok(x > g.x0 + 1, 'a working train is not at its depot')
      })
      if (reduced) assert.equal(v.env.clock.live().raf, 0)
    } finally {
      v.done()
    }
  }
})

test('Metro map: a star stamps a station that stays, at most six a line, and paused or ended run no frame', T, () => {
  const v = mount(MT, { w: 1400, h: 233 })
  try {
    let m = model(crewOf(4).map((c) => ({ ...c, stars: 0 })))
    v.show(m)
    const key = m.crew[1].key
    for (let i = 1; i <= 8; i++) {
      m = { ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, stars: i } : c)) }
      v.view.star(m, key)
      v.env.clock.advance(300)
    }
    const marks = v.root.querySelectorAll('.mstar').filter((e) => !e.hasAttribute('data-fx'))
    assert.equal(marks.length, 6)
    const label = v.root.querySelectorAll('[data-member]').find((e) => e.getAttribute('data-member') === key)
    assert.ok(label.textContent.includes('✦ 8'), 'the label counts them all')
    for (const state of ['paused', 'ended']) {
      v.view.team({ ...m, state })
      assert.equal(v.env.clock.live().raf, 0, 'no frame when ' + state)
      v.view.team({ ...m, state: 'live' })
    }
  } finally {
    v.done()
  }
})

test('Idle members are still and a star pops ✦ (★ is only the lead\'s mark), in both scenes', T, () => {
  for (const mod of [A, MT]) {
    const v = mount(mod, { w: 1400, h: 233 })
    try {
      let m = model(crewOf(3).map((c) => ({ ...c, status: 'idle', stars: 0 })))
      v.show(m)
      v.env.clock.advance(5000)
      assert.equal(v.root.querySelectorAll('[data-fx]').length, 0, 'nothing rises from an idle member')
      const key = m.crew[1].key
      m = { ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, status: 'working' } : c)) }
      v.view.status(m, key)
      m = { ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, stars: 1 } : c)) }
      v.view.star(m, key)
      // Air traffic pops the ✦ glyph; Metro stamps a sparkle shape whose title is ✦.
      const pops = v.root.querySelectorAll('[data-fx]').map((e) => e.textContent)
      assert.ok(pops.includes('✦'), 'a ✦ pops')
      assert.ok(!pops.some((t) => t.includes('★')), 'never a ★')
    } finally {
      v.done()
    }
  }
})

test('every member\'s moving art carries data-hit with its key, never on an effect (Air traffic and Metro)', T, () => {
  for (const mod of [A, MT]) {
    const v = mount(mod, { w: 1400, h: 233 })
    try {
      const m = model(crewOf(5))
      v.show(m)
      v.view.fly(m.crew[1].key, m.crew[2].key)
      v.view.star({ ...m, crew: m.crew.map((c, i) => (i === 1 ? { ...c, stars: c.stars + 1 } : c)) }, m.crew[1].key)
      const hits = v.root.querySelectorAll('[data-hit]')
      for (const c of m.crew) assert.ok(hits.some((e) => e.getAttribute('data-hit') === c.key && /\b(plane|train)\b/.test(e.getAttribute('class'))), c.key + ' plane or train')
      for (const e of hits) assert.ok(!e.closest('[data-fx]') && !e.querySelector('[data-fx]'), 'not on an effect')
    } finally {
      v.done()
    }
  }
})

test('a crew that grows from empty starts the frame loop, and a Metro flight then ends (both scenes)', T, () => {
  for (const mod of [A, MT]) {
    for (const call of ['layout', 'status']) {
      const v = mount(mod)
      try {
        v.show(model([]))
        assert.equal(v.env.clock.live().raf, 0, 'nothing to move yet')
        const m = model(crewOf(3))
        v.view[call](m, m.crew[1].key)
        assert.equal(v.env.clock.live().raf, 1, call + ' after an empty crew starts the loop')
        if (mod === MT) {
          v.view.fly(m.crew[1].key, m.crew[2].key)
          v.env.clock.advance(4000)
          assert.equal(v.root.querySelectorAll('.mflight').length, 0, 'the flight ended')
        }
      } finally {
        v.done()
      }
    }
  }
})

test('paused and ended scenes stop decoration, the person\'s marks keep moving (css)', T, async () => {
  /** A view's own section: from its heading to the next view's. */
  const section = (name) => {
    const at = css.indexOf('/* ---- view: ' + name + ' ---- */')
    const next = css.indexOf('/* ---- view:', at + 1)
    return css.slice(at, next < 0 ? undefined : next)
  }
  const atc = section('atc')
  const metro = section('metro')
  for (const [name, s] of [['atc', atc], ['metro', metro]]) assert.ok(!/\.ended \*/.test(s), name + ': no blanket pause on an ended scene (it would stop the needs-you mark too)')
  assert.match(atc, /svg\.atc:is\(\.paused, \.ended\) \.callblock\.ls-waiting \.badge-in \{ animation: none; \}/)
  assert.match(atc, /svg\.atc:is\(\.paused, \.ended\) \.sweep \{ animation-play-state: paused; \}/)
  assert.match(metro, /svg\.metro:is\(\.paused, \.ended\) \.line \.signal \.lamp \{[^}]*animation: none; \}/)
  assert.match(metro, /svg\.metro:is\(\.paused, \.ended\) \.train\.st-waiting \.badge-in \{ animation: none; \}/)
  // the needs-you marks are never stopped by a halt rule
  for (const s of [atc, metro]) for (const rule of s.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) if (/:is\(\.paused, \.ended\)/.test(rule)) assert.ok(!/needs-permission/.test(rule), 'a halt rule leaves the needs-you mark: ' + rule.trim())
})

test('Air traffic: planes parked in the hangar never overlap, 10 idle members and an idle lead', T, () => {
  for (const reduced of [false, true]) {
    const v = mount(A, { w: 1400, h: 233, reduced })
    try {
      const m = model(crewOf(10).map((c) => ({ ...c, status: 'idle' })))
      v.show(m)
      v.env.clock.advance(3000)
      const boxes = v.root.querySelectorAll('.plane').map((p) => {
        const t = p.children[1].getAttribute('transform')
        const [x, y] = t.match(/translate\(([-\d.]+) ([-\d.]+)\)/).slice(1).map(Number)
        const s = Number(t.match(/scale\(([\d.]+)\)/)[1])
        assert.match(t, /rotate\(0(\.0)?\)/, 'parked level')
        return { x: x - 11 * s, y: y - 9 * s, w: 22 * s, h: 18 * s }
      })
      assert.equal(boxes.length, 11)
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(boxes[i], boxes[j]), (reduced ? 'reduced: ' : 'live: ') + 'planes ' + i + ' and ' + j + ' overlap')
      // The hangar: walls at boardU + 12 and + 156, the roof a curve from 218 at the walls up to 203 in the middle.
      // A plane under it stays below the roof at both its edges; the others are clear of the hangar's sides.
      const b = A.geometry(11, 1400, 233).boardU
      const roof = (x) => { const t = Math.max(0, Math.min(1, (x - b - 12) / 144)); return 218 - 30 * 2 * t * (1 - t) }
      for (const [i, q] of boxes.entries()) {
        if (q.x + q.w <= b + 12 || q.x >= b + 156) continue
        assert.ok(q.x >= b + 12 && q.x + q.w <= b + 156, 'plane ' + i + ' straddles a hangar wall')
        assert.ok(q.y >= Math.max(roof(q.x), roof(q.x + q.w)), 'plane ' + i + ' pokes through the roof (top ' + q.y.toFixed(1) + ')')
        assert.ok(q.y + q.h <= 250, 'plane ' + i + ' under the scene\'s bottom')
      }
    } finally {
      v.done()
    }
  }
})

test('Metro map: a star stamps the station at the train, also when the new count was laid out first', T, () => {
  const v = mount(MT, { w: 1400, h: 233 })
  try {
    const crew = crewOf(1).map((c, i) => (i === 1 ? { ...c, status: 'working', stars: 1 } : c))
    let m = model(crew)
    v.show(m)
    const key = crew[1].key
    const trainX = () => translate(v.root.querySelectorAll('.train').find((e) => e.getAttribute('data-hit') === key).children[0])[0]
    const marksX = () => v.root.querySelectorAll('.mstar').filter((e) => !e.hasAttribute('data-fx')).map((e) => translate(e)[0])
    // the shell lays out the new count first (the padded stations), then calls star()
    m = { ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, stars: 2 } : c)) }
    let n = 0
    do { v.env.clock.advance(150); v.view.layout(m) } while (++n < 60 && marksX().some((x) => Math.abs(x - trainX()) < 3))
    assert.ok(!marksX().some((x) => Math.abs(x - trainX()) < 3), 'the train is between stations')
    v.view.star(m, key)
    const at = trainX()
    assert.ok(marksX().some((x) => Math.abs(x - at) < 1.5), 'a station is stamped at the train (x ' + at + '), got ' + marksX())
  } finally {
    v.done()
  }
})

test('Air traffic paused at 800 x 180 with 10 crew: strips, as in the mock-up (11.5 px rows halted)', T, () => {
  const box = A.slots(11, 800, 180 - S.HUD_PX - S.STRIP_PX, true)[0]
  assert.notEqual(box.w, C.ROSTER.colPx, 'slot ' + JSON.stringify(box))
})

test('badge glyphs are never under 9 px; tight strips and Metro rows show the shape alone (both scenes)', T, () => {
  for (const [mod, h, n] of [[A, 180 - S.HUD_PX, 10], [A, 260 - S.HUD_PX, 5], [MT, 180 - S.HUD_PX, 10], [MT, 260 - S.HUD_PX, 5]]) {
    const v = mount(mod, { w: 800, h })
    try {
      v.show(model(crewOf(n)))
      v.env.clock.advance(500)
      for (const t of v.root.querySelectorAll('.glyph')) assert.ok(Number(t.getAttribute('font-size')) >= 9 - 1e-9, 'glyph ' + t.getAttribute('font-size') + ' px at ' + h)
      // A callsign has no state word beside it: its badge always keeps the glyph (every drawn state here has one).
      const calls = v.root.querySelectorAll('.callblock .badge-in')
      const statusOf = (b) => /\bls-([\w-]+)/.exec(b.closest('.callblock').getAttribute('class'))[1]
      if (mod === A) assert.ok(calls.length > 0 && calls.every((b) => b.querySelector('.glyph') || !C.state(statusOf(b)).glyph), 'every callsign badge has its glyph at ' + h)
      // Metro: rows under 24 px show the shape alone; roomy rows keep the glyph.
      if (mod === MT) assert.equal(v.root.querySelectorAll('.train .glyph').length > 0, MT.geometry(n + 1, 800, h).rowH >= 24, 'train glyphs at ' + h)
    } finally {
      v.done()
    }
  }
})

test('after a lead change the labels run top to bottom in the DOM (Tab order), the focused one never moved (both scenes)', T, () => {
  for (const mod of [A, MT]) {
    const v = mount(mod, { w: 1400, h: 233 })
    try {
      const crew = crewOf(4)
      v.show(model(crew))
      const el = (k) => v.root.querySelectorAll('[data-member]').find((e) => e.getAttribute('data-member') === k)
      const held = el(crew[2].key)
      held.focus()
      // the moves the view makes, watched on the labels' parent
      const parent = held.parentNode
      const moved = []
      const ins = parent.insertBefore.bind(parent)
      const app = parent.appendChild.bind(parent)
      parent.insertBefore = (n, ref) => { moved.push(n); return ins(n, ref) }
      parent.appendChild = (n) => { moved.push(n); return app(n) }
      // dev-b becomes the lead: the crew's order changes
      const next = [{ ...crew[2], lead: true, coordinator: true }, { ...crew[0], lead: false, coordinator: false }, crew[1], crew[3], crew[4]]
      v.view.layout(model(next))
      const order = v.root.querySelectorAll('[data-member]').map((e) => e.getAttribute('data-member'))
      assert.deepEqual(order, next.map((c) => c.key), 'DOM order follows the crew')
      assert.equal(el(crew[2].key), held, 'the same element')
      assert.ok(!moved.includes(held), 'the focused label was never taken out')
      assert.equal(held.ownerDocument.activeElement, held)
    } finally {
      v.done()
    }
  }
})

test('Metro map: a hire draws its line in; a build draws none (nothing animates at the baseline)', T, () => {
  const v = mount(MT, { w: 1400, h: 233 })
  try {
    let m = model(crewOf(3))
    v.show(m)
    assert.equal(v.root.querySelectorAll('.drawin').length, 0)
    m = { ...m, crew: [...m.crew, { key: 'new#9', name: 'new', status: 'starting', lead: false, stars: 0, ageMs: null }] }
    v.view.layout(m)
    assert.equal(v.root.querySelectorAll('.drawin').length, 1)
  } finally {
    v.done()
  }
})

test('Air traffic: a radio call in the air outlives another member\'s change of state, a hire and a star; paused, it goes', T, () => {
  const v = mount(A, { w: 1400, h: 233 })
  try {
    let m = model(crewOf(4))
    v.show(m)
    v.view.fly(m.crew[1].key, m.crew[2].key)
    const calls = () => v.root.querySelectorAll('.radio, .radio-link')
    const first = calls()
    assert.equal(first.length, 2, 'the ripple at the sender and the line')
    m = { ...m, crew: m.crew.map((c, i) => (i === 4 ? { ...c, status: 'idle' } : c)) }
    v.view.status(m, m.crew[4].key)
    m = { ...m, crew: [...m.crew, { key: 'new#9', name: 'new', status: 'starting', lead: false, stars: 0, ageMs: 0 }] }
    v.view.layout(m)
    v.view.star({ ...m, crew: m.crew.map((c, i) => (i === 1 ? { ...c, stars: 1 } : c)) }, m.crew[1].key)
    assert.ok(first.every((e, i) => calls()[i] === e), 'the same elements: one put in again would start its animation again')
    v.env.clock.advance(700)
    assert.equal(calls().length, 3, 'and it reaches the receiver')
    v.view.team({ ...m, state: 'paused' })
    assert.equal(calls().length, 0)
  } finally {
    v.done()
  }
})

test('Air traffic with nothing moving: after a leave and a hire every plane is at the spot a new build gives it', T, () => {
  const c = (name, i, over = {}) => ({ key: name, name, status: 'waiting', lead: i === 0, stars: 0, ageMs: 1, ...over })
  const spots = (v) => v.root.querySelectorAll('.plane').map((p) => p.children[1].getAttribute('transform'))
  for (const paused of [false, true]) {
    const v = mount(A, { w: 1400, h: 233, reduced: !paused })
    const w = { state: paused ? 'paused' : 'live' }
    try {
      v.show(model(['lead', 'a', 'b'].map((n, i) => c(n, i)), w))
      v.view.layout(model(['lead', 'b'].map((n, i) => c(n, i)), w))
      const last = model(['lead', 'b', 'c'].map((n, i) => c(n, i)), w)
      v.view.layout(last)
      const got = spots(v)
      assert.equal(new Set(got).size, 3, 'no plane on another: ' + got.join(' | '))
      v.view.build(last)
      assert.deepEqual(got, spots(v))
    } finally {
      v.done()
    }
  }
})

test('Air traffic: planes a pause caught in the air stay there through a star', T, () => {
  const v = mount(A, { w: 1400, h: 233 })
  try {
    let m = model(crewOf(3))
    v.show(m)
    v.env.clock.advance(700)
    m = { ...m, state: 'paused' }
    v.view.team(m)
    const spots = () => v.root.querySelectorAll('.plane').map((p) => p.children[1].getAttribute('transform'))
    const held = spots()
    v.view.layout({ ...m, crew: m.crew.map((c) => ({ ...c, stars: c.stars + 1 })) })
    assert.deepEqual(spots(), held)
  } finally {
    v.done()
  }
})

test('Metro map: trains waiting for the person go with their platform after a hire or another\'s change, also in reduced motion', T, () => {
  for (const reduced of [false, true]) {
    const v = mount(MT, { w: 1400, h: 233, reduced })
    try {
      const c = (name, status = 'waiting') => ({ key: name, name, status, lead: name === 'lead', stars: 0, ageMs: 1 })
      const spots = () => v.root.querySelectorAll('.train').map((t) => t.children[0].getAttribute('transform'))
      v.show(model([c('lead', 'idle'), c('a'), c('b'), c('d', 'needs-permission')]))
      v.env.clock.advance(20_000)
      const more = model([c('lead', 'idle'), c('b'), c('d', 'needs-permission'), ...['e', 'f', 'g', 'h', 'i', 'j'].map((n) => c(n, 'idle'))])
      v.view.layout(more)
      v.env.clock.advance(20_000)
      const got = spots()
      v.view.build(more)
      assert.deepEqual(got, spots(), 'reduced ' + reduced)
    } finally {
      v.done()
    }
  }
})

test('Metro map: the train of one who left fades, and a redraw meanwhile does not begin the fade again', T, () => {
  const v = mount(MT, { w: 1400, h: 233 })
  try {
    let m = model(crewOf(3))
    v.show(m)
    m = { ...m, crew: m.crew.map((c, i) => (i === 1 ? { ...c, status: 'left' } : c)) }
    v.view.status(m, m.crew[1].key)
    const delay = () => parseFloat(v.root.querySelectorAll('.train')[1].style.animationDelay || 'NaN')
    assert.equal(delay(), 0)
    v.env.clock.advance(500)
    m = { ...m, crew: m.crew.map((c, i) => (i === 2 ? { ...c, status: 'idle' } : c)) }
    v.view.status(m, m.crew[2].key)
    assert.equal(delay(), -500)
    assert.match(css, /svg\.metro \.train\.st-left \{[^}]*animation: metro-gone 1s/)
  } finally {
    v.done()
  }
})
