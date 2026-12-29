// The contract every scene of the dashboard keeps: each member once with its name, its state's word and its shape; label boxes
// inside the scene and apart at every size; whatever order the calls come in, the same as a build of the latest model;
// nothing running while hidden or, but for one-shot timers, under reduced motion; names as text.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as M from '../../views/dashboard/model.js'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as D from './fake-dom.mjs'

const scenes = Object.fromEntries(await Promise.all(M.VIEW_KEYS.map(async (k) => [k, await import(`../../views/dashboard/scenes/${k}.js`)])))
const ROOT_H = [180, 260, 360].flatMap((h) => [h - S.HUD_PX, h - S.HUD_PX - S.STRIP_PX])
const WIDTHS = [800, 1400]
const DRAWN = ['working', 'waiting', 'needs-permission', 'idle', 'starting', 'closed', 'unknown']
const LONG = 'dev-' + 'x'.repeat(27) // 31 characters, the longest name Rooms allows
const HOSTILE = '<img src=x onerror=alert(1)>'

/** A crew: the lead, then n members with every drawn state, some stars. */
function crew(n, { names = [] } = {}) {
  const out = [{ key: 'lead#0', name: 'lead', status: 'working', lead: true, stars: 0, ageMs: 60_000 }]
  for (let i = 0; i < n; i++) {
    const name = names[i] || 'dev-' + String.fromCharCode(97 + i)
    out.push({ key: name + '#' + (i + 1), name, status: DRAWN[i % DRAWN.length], lead: false, stars: i % 3 === 1 ? i : 0, ageMs: i * 10_000 })
  }
  return out
}
const model = (c, over = {}) => ({ title: 'Run', state: 'live', crew: c, ...over })
const withStatus = (m, key, status) => ({ ...m, crew: m.crew.map((c) => (c.key === key ? { ...c, status } : c)) })

/** A scene mounted in a fake page. Always end with done(). */
function mount(mod, { reduced = false } = {}) {
  const env = D.install({ reduced })
  const api = { svg: C.svg, reduced: () => reduced, now: env.clock.now }
  const outside = env.document.createElement('div')
  outside.id = 'outside'
  env.document.body.appendChild(outside)
  const root = env.document.createElement('div')
  env.document.body.appendChild(root)
  let view
  try {
    view = mod.createView(root, api)
  } catch (err) {
    env.restore()
    throw err
  }
  return {
    env, root, view, mod, outside,
    show(m, w = 800, h = 233) { view.build(m); view.resize(w, h); view.run(true) },
    // By attribute value, not a selector: a hostile name in the key must not be parsed as one.
    members: (key) => root.descendants().filter((e) => e.getAttribute('data-member') === key),
    fx: () => root.querySelectorAll('[data-fx]'),
    done() { try { view.destroy() } finally { env.restore() } },
  }
}

/** What a scene shows that lasts: every element outside the one-shot effects, by tag, and each member's facts. */
function lasting(root) {
  const tags = {}
  const walk = (el) => {
    for (const c of el.children) {
      if (c.hasAttribute('data-fx')) continue
      tags[c.localName] = (tags[c.localName] || 0) + 1
      walk(c)
    }
  }
  walk(root)
  const members = root.querySelectorAll('[data-member]').map((e) => [e.getAttribute('data-member'), e.getAttribute('data-shape'), e.textContent, ...['x', 'y', 'width', 'height'].map((k) => e.getAttribute(k))].join('|')).sort()
  return { tags, members }
}

/**
 * The click targets (decision: members are clickable): every data-hit names a member of the current model, and none
 * sits in a one-shot effect (data-fx), so a click on a flying envelope never shows a tab.
 */
function hitsOk(root, m) {
  const keys = new Set(m.crew.map((c) => c.key))
  for (const e of root.descendants().filter((x) => x.hasAttribute('data-hit'))) {
    const key = e.getAttribute('data-hit')
    assert.ok(keys.has(key), 'data-hit names a current member: ' + key)
    for (let n = e; n && n !== root; n = n.parentNode) assert.ok(!n.hasAttribute('data-fx'), 'data-hit ' + key + ' is not inside an effect')
  }
}

/** Each part of the state word is in the text (a two-line label splits "needs you"). */
function hasWord(text, status) {
  return C.state(status).word.split(' ').every((w) => text.includes(w))
}

for (const key of M.VIEW_KEYS) {
  const mod = scenes[key]

  test(key + ': the file has a scene, its slots and its paused / ended strip texts', () => {
    assert.equal(typeof mod.createView, 'function')
    assert.equal(typeof mod.slots, 'function')
    assert.ok(mod.halt && typeof mod.halt.paused === 'string' && typeof mod.halt.ended === 'string')
    const src = readFileSync(new URL(`../../views/dashboard/scenes/${key}.js`, import.meta.url), 'utf8')
    assert.doesNotMatch(src, /\bfetch\(|localStorage|\/sdk\//, 'a scene never talks to the backend, and keeps nothing')
    assert.doesNotMatch(src, /document\.(body|head|documentElement|getElementById|querySelector)/, 'a view never reaches outside its root')
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML/, 'names go in as text')
  })

  test(key + ': each member once, with its name, state word and shape, at 3 and 10 members', () => {
    for (const n of [3, 10]) {
      for (const [w, h] of [[800, ROOT_H[0]], [1400, ROOT_H[4]]]) {
        const v = mount(mod)
        try {
          const m = model(crew(n))
          v.show(m, w, h)
          for (const c of m.crew) {
            const els = v.members(c.key)
            assert.equal(els.length, 1, c.key + ' once at ' + w + 'x' + h)
            const text = els[0].textContent
            assert.ok(text.includes(c.name), c.key + ' named')
            assert.ok(hasWord(text, c.status), c.key + ' says ' + c.status)
            assert.equal(els[0].getAttribute('data-shape'), C.state(c.status).shape, c.key + ' shape')
          }
          hitsOk(v.root, m)
          const svgNodes = v.root.descendants().filter((e) => e.namespaceURI === D.SVG_NS).length
          assert.ok(svgNodes <= 1000, 'at most 1000 SVG nodes, got ' + svgNodes)
        } finally {
          v.done()
        }
      }
    }
  })

  test(key + ': the lead and the stars are marked', () => {
    const v = mount(mod)
    try {
      // A second coordinator: the ★ in a normal place, not the lead's spot.
      const m = model(crew(5).map((c, i) => (i === 3 ? { ...c, coordinator: true } : c.lead ? { ...c, coordinator: true } : c)))
      v.show(m, 1400, ROOT_H[4])
      for (const c of m.crew) {
        const text = v.members(c.key)[0].textContent
        if (c.lead || c.coordinator) assert.ok(text.includes('★'), c.key + ' marked as a coordinator')
        if (c.stars > 0) assert.ok(text.includes('✦ ' + c.stars), c.key + ' stars')
      }
    } finally {
      v.done()
    }
  })

  /** The shell's calls for hire, a status, a message, a star, a fire, pause, resume, a resize; then end. */
  function lifeOf(v, { end = true } = {}) {
    const clock = v.env.clock
    let m = model(crew(4))
    v.show(m)
    const hire = { key: 'new#9', name: 'new', status: 'starting', lead: false, stars: 0, ageMs: null }
    m = { ...m, crew: [...m.crew, hire] }
    v.view.layout(m)
    clock.advance(500)
    m = withStatus(m, 'new#9', 'working')
    v.view.status(m, 'new#9')
    v.view.fly('dev-a#1', 'new#9')
    hitsOk(v.root, m)
    clock.advance(1400)
    v.view.got('new#9')
    m = { ...m, crew: m.crew.map((c) => (c.key === 'dev-a#1' ? { ...c, stars: c.stars + 1 } : c)) }
    v.view.star(m, 'dev-a#1')
    clock.advance(2000)
    m = withStatus(m, 'dev-d#4', 'left')
    v.view.status(m, 'dev-d#4')
    clock.advance(M.LEAVE_MS)
    m = { ...m, crew: m.crew.filter((c) => c.key !== 'dev-d#4') }
    v.view.layout(m)
    m = { ...m, state: 'paused' }
    v.view.team(m)
    clock.advance(1000)
    m = { ...m, state: 'live' }
    v.view.team(m)
    v.view.resize(1400, ROOT_H[5])
    v.view.resize(800, ROOT_H[2])
    if (end) {
      m = { ...m, state: 'ended', crew: m.crew.map((c) => ({ ...c, status: 'idle' })) }
      for (const c of m.crew) v.view.status(m, c.key)
      v.view.team(m)
    }
    clock.advance(10_000)
    return m
  }

  test(key + ': hire, fire, pause, end, star, message and resize: no error and nothing stale', () => {
    const v = mount(mod)
    try {
      const m = lifeOf(v)
      hitsOk(v.root, m)
      assert.equal(v.members('dev-d#4').length, 0, 'the fired member is gone')
      assert.equal(v.members('new#9').length, 1, 'the hire is there')
      assert.equal(v.fx().length, 0, 'no effect left once the team ended')
      assert.equal(v.root.querySelectorAll('[data-member]').length, m.crew.length)
      assert.deepEqual(v.outside.children, [], 'nothing drawn outside the root')
      assert.equal(v.env.document.head.children.length, 0)
    } finally {
      v.done()
    }
  })

  test(key + ': a rebuild from the last model equals the incremental result', () => {
    for (const end of [false, true]) {
      const a = mount(mod)
      let incremental
      let final
      try {
        final = lifeOf(a, { end })
        incremental = lasting(a.root)
      } finally {
        a.done()
      }
      const b = mount(mod)
      try {
        b.show(final, 800, ROOT_H[2])
        b.env.clock.advance(10_000)
        assert.deepEqual(lasting(b.root), incremental, end ? 'ended' : 'live')
      } finally {
        b.done()
      }
    }
  })

  test(key + ': reduced motion: no animation frame and no interval, events still marked', () => {
    const v = mount(mod, { reduced: true })
    const quiet = (where) => {
      const live = v.env.clock.live()
      assert.equal(live.raf, 0, 'no rAF ' + where)
      assert.equal(live.interval, 0, 'no interval ' + where)
    }
    try {
      const m = model(crew(4))
      v.show(m)
      quiet('after build')
      v.view.fly('dev-a#1', 'dev-b#2')
      quiet('after a flight')
      assert.ok(v.fx().length > 0, 'a message still shows (an outline on sender and receiver)')
      v.view.status(withStatus(m, 'dev-a#1', 'needs-permission'), 'dev-a#1')
      v.view.star(m, 'dev-b#2')
      quiet('after a status and a star')
      v.env.clock.advance(3500)
      quiet('later')
      assert.equal(v.fx().length, 0, 'the outlines go after about 3 s')
    } finally {
      v.done()
    }
  })

  test(key + ': hidden (run false) and destroyed: no animation frame, interval or timer left', () => {
    const v = mount(mod)
    try {
      v.show(model(crew(6)))
      v.view.fly('dev-a#1', 'dev-b#2')
      v.view.star(model(crew(6)), 'dev-c#3')
      v.env.clock.advance(100)
      v.view.run(false)
      assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 }, 'nothing runs while hidden')
      v.env.clock.advance(5000)
      assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 }, 'and nothing starts again')
      v.view.run(true)
      v.view.destroy()
      assert.deepEqual(v.env.clock.live(), { timeout: 0, interval: 0, raf: 0 }, 'nothing after destroy')
    } finally {
      v.env.restore()
    }
  })

  test(key + ': names are set as text, never parsed (a hostile and a 31-character name)', () => {
    const v = mount(mod)
    try {
      const m = model(crew(3, { names: [HOSTILE, LONG] }))
      v.show(m, 1400, ROOT_H[4])
      assert.equal(v.root.querySelectorAll('img').length, 0)
      assert.ok(v.members(m.crew[1].key)[0].textContent.includes(HOSTILE))
      assert.ok(v.members(m.crew[2].key)[0].textContent.includes(LONG), 'a cut name keeps the full name in its title')
    } finally {
      v.done()
    }
  })

  test(key + ': drawn label boxes equal slots(n, width, height)', () => {
    for (const n of [3, 6, 10]) {
      for (const w of WIDTHS) {
        for (const h of ROOT_H) {
          const v = mount(mod)
          try {
            const m = model(crew(n))
            v.show(m, w, h)
            const want = v.mod.slots(m.crew.length, w, h)
            m.crew.forEach((c, i) => {
              const el = v.members(c.key)[0]
              // A roster row is HTML laid out by CSS: its cell is the slot by construction.
              if (el.namespaceURI !== D.SVG_NS) return
              const got = ['x', 'y', 'width', 'height'].map((k) => Number(el.getAttribute(k)))
              const exp = [want[i].x, want[i].y, want[i].w, want[i].h]
              got.forEach((g, j) => assert.ok(Math.abs(g - exp[j]) <= 0.5, c.key + ' box ' + got + ' vs slot ' + exp + ' at n=' + n + ' ' + w + 'x' + h))
            })
          } finally {
            v.done()
          }
        }
      }
    }
  })

  test(key + ': slots are disjoint and inside the view for 3 to 11 members at every panel height and width', () => {
    for (let n = 3; n <= 11; n++) {
      for (const w of WIDTHS) {
        for (const h of ROOT_H) {
          const b = mod.slots(n, w, h)
          assert.equal(b.length, n)
          for (const r of b) assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= w + 0.5 && r.y + r.h <= h + 0.5 && r.w > 0 && r.h > 0, 'inside at n=' + n + ' ' + w + 'x' + h + ': ' + JSON.stringify(r))
          for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
              const p = b[i]
              const q = b[j]
              const overlap = p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h
              assert.ok(!overlap, 'slots ' + i + ' and ' + j + ' overlap at n=' + n + ' ' + w + 'x' + h)
            }
          }
        }
      }
    }
  })
}
