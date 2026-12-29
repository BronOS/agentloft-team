// The dashboard page's shell (views/dashboard/shell.js) under a fake DOM: the HUD, the pickers, the scenes' loading, what goes
// to the backend, a click on a member, and the page hidden, resized or with less motion.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as M from '../../views/dashboard/model.js'
import * as C from '../../views/dashboard/scenes/common.js'
import * as S from '../../views/dashboard/shell.js'
import * as D from './fake-dom.mjs'

const WALL = 1_000_000
const file = (path) => new URL(`../../views/dashboard/${path}`, import.meta.url)
const settled = () => new Promise((r) => setImmediate(r))

const mem = (name, status = 'working', over = {}) => ({ key: name, name, status, coordinator: false, stars: 0, hiredAt: 1, model: null, effort: null, ...over })
const lead = (over = {}) => mem('lead', 'working', { coordinator: true, hiredAt: 0, ...over })
const crew = (ana = {}, bo = {}) => [lead(), mem('ana', 'working', ana), mem('bo', 'working', bo)]
const team = (over = {}) => ({ room: 5, title: 'Run 8', started: WALL - 65_000, paused: false, ended: false, endedAt: null, members: crew(), ...over })
const summary = (over = {}) => ({ room: 5, title: 'Run 8', paused: false, ended: false, ...over })
const dash = (over = {}) => ({ type: 'dash', view: 'atc', teams: [summary()], room: 5, team: team(), sends: { upTo: 10, items: [] }, ...over })

/** The page, started. `views` loads at once; any other waits in `loads`. */
async function page({ reduced = false, views = M.VIEW_KEYS, older = false } = {}) {
  const env = D.install({ reduced })
  const root = env.document.createElement('div')
  root.id = 'root'
  env.document.body.appendChild(root)
  const p = { env, posts: [], asked: [], log: [], loads: {}, answer: () => Promise.resolve(null) }
  const scene = (key) => ({
    halt: { paused: `‖ PAUSED — ${key}`, ended: `■ ENDED — ${key}` },
    createView: (_root, api) => {
      p.log.push(['create', key, api])
      return Object.fromEntries(['build', 'layout', 'status', 'team', 'star', 'fly', 'got', 'resize', 'run', 'destroy'].map((n) => [n, (...args) => p.log.push([n, ...args])]))
    },
  })
  p.scene = scene
  let hear, again
  p.shell = S.createShell({
    document: env.document,
    view: { post: async (m) => {
      if (p.refuse) throw new Error(p.refuse)
      p.posts.push(m)
    }, request: (m) => (p.asked.push(m), p.answer(m)), onMessage: (f) => (hear = f), onReconnect: (f) => (again = f),
      ...(older ? {} : { onShownTab: (f) => (p.tab = f) }) },
    load: (key) => (views.includes(key) ? Promise.resolve(scene(key)) : new Promise((done, fail) => (p.loads[key] = { done, fail }))),
    clock: { ...env.clock, wall: () => WALL },
    matchMedia: env.window.matchMedia,
    ResizeObserver: env.window.ResizeObserver,
  })
  p.shell.start()
  return Object.assign(p, {
    send: async (m) => (hear(m), await settled()),
    reconnect: () => again(),
    calls: (name) => p.log.filter((l) => l[0] === name),
    sent: (type) => p.posts.filter((m) => m.type === type),
    hud: () => p.shell.els.hud.children.filter((e) => !e.hidden).map((e) => e.textContent).join(' | '),
    pick: async (key) => {
      p.shell.els.pick.value = key
      p.shell.els.pick.dispatchEvent(D.event('change'))
      await settled()
    },
    visible: (on) => {
      env.document.visibilityState = on ? 'visible' : 'hidden'
      env.document.dispatch('visibilitychange')
    },
  })
}
const STILL = { timeout: 0, interval: 0, raf: 0 }
/** A test of the page, which takes the fake page off the globals however it ends. */
const paged = (name, opts, run) =>
  test(name, async () => {
    const p = await page(opts)
    try {
      await run(p)
    } finally {
      p.env.restore()
    }
  })
/** The scenes' errors, which the shell logs: kept instead of printed. */
async function quiet(run) {
  const was = console.error
  const seen = []
  console.error = (...a) => seen.push(a.map(String).join(' '))
  try {
    await run(seen)
  } finally {
    console.error = was
  }
}

test('hudText: the chip, the counts that need the person, the time and the last event as words', () => {
  const m = { title: 'Run', state: 'live', crew: ['needs-permission', 'waiting', 'waiting', 'working'].map((status, i) => ({ key: `${i}`, name: `${i}`, status })) }
  const t = { started: 0, endedAt: 60_000 }
  assert.deepEqual(S.hudText({ model: m, team: t, now: 5000, wall: 125_000, last: { text: 'a → b · message', at: 3000 }, dropped: 0, overflow: false }), {
    chip: '● LIVE', needs: '⚠ 1 needs you', wait: '◆ 2 waiting', time: 'T+ 2m 05s', last: 'a → b · message · 2s', more: null,
  })
  const quietTeam = S.hudText({ model: { ...m, crew: [] }, team: t, now: 0, wall: 0, last: null, dropped: 3, overflow: false })
  assert.deepEqual([quietTeam.needs, quietTeam.wait, quietTeam.last, quietTeam.more], [null, null, null, '+3'])
  assert.equal(S.hudText({ model: m, team: t, now: 0, wall: 0, last: null, dropped: 0, overflow: true }).more, '+', 'a full ring: how many is not known')
  const ended = (team) => S.hudText({ model: { ...m, state: 'ended' }, team, now: 0, wall: 999_999, last: null, dropped: 0, overflow: false })
  assert.deepEqual([ended(t).chip, ended(t).time], ['■ ENDED', 'T+ 1m 00s'], 'an ended team’s time stands at its end')
  assert.equal(ended({ started: 0, endedAt: null }).time, null, 'an end nobody noted: no time')
})

test('the last event says who did what; a plain change of state is not worth a line', () => {
  assert.equal(S.describeEvent({ type: 'send', from: 'ana', to: ['bo'] }), 'ana → bo · message')
  assert.equal(S.describeEvent({ type: 'send', from: 'ana', to: ['bo', 'cy'] }), 'ana → bo +1 · message')
  assert.equal(S.describeEvent({ type: 'status', name: 'cy', to: 'needs-permission' }), 'cy · needs you')
  assert.equal(S.describeEvent({ type: 'status', name: 'cy', to: 'waiting' }), null)
  assert.equal(S.describeEvent({ type: 'team', what: 'pause' }), 'team · paused')
  assert.equal(S.describeEvent({ type: 'star', name: 'ana' }), 'ana · ✦ star')
  assert.deepEqual([{ title: 'X', paused: true }, { title: 'X', ended: true, paused: true }, { title: 'X' }].map(S.teamOption), ['X · paused', 'X · ended', 'X'])
})

paged('it says hello; a push draws the HUD and builds the kept scene', {}, async (p) => {
  assert.deepEqual(p.posts, [{ type: 'hello', room: null, shown: null }])
  assert.equal(p.shell.els.line.hidden, true, 'nothing is said before the backend spoke')
  await p.send(dash())
  assert.equal(p.shell.viewKey, 'atc')
  assert.deepEqual(p.calls('build').map((c) => c[1].crew.map((m) => m.name)), [['lead', 'ana', 'bo']])
  assert.match(p.hud(), /^● LIVE \| Run 8 \| T\+ 1m 05s/)
  assert.equal(p.shell.els.pick.value, 'atc')
})

paged('no team: one line says what to do, and no scene is drawn', {}, async (p) => {
  await p.send(dash({ teams: [], room: null, team: null }))
  assert.equal(p.shell.els.line.textContent, S.NO_TEAM)
  assert.equal(p.shell.els.scene.hidden, true)
})

paged('two teams: a select, made once and changed in place; a pick is told, and named again on a reconnect', {}, async (p) => {
  const two = (over) => [summary({ room: 6, title: 'Other', ...over }), summary()]
  await p.send(dash({ teams: two(), room: 6, team: team({ room: 6 }) }))
  const sel = p.shell.els.h.teamBox.querySelector('select')
  const opts = [...sel.children]
  assert.deepEqual([sel.value, opts.map((o) => o.textContent)], ['6', ['Other', 'Run 8']])
  sel.focus()
  p.env.clock.advance(3000)
  await p.send(dash({ teams: two({ paused: true }), room: 6, team: team({ room: 6 }) }))
  assert.equal(p.shell.els.h.teamBox.querySelector('select'), sel, 'the same select after ticks and a push')
  assert.equal(p.env.document.activeElement, sel)
  assert.deepEqual([sel.children[0], sel.children[0].textContent], [opts[0], 'Other · paused'])
  sel.value = '5'
  sel.dispatchEvent(D.event('change'))
  p.env.clock.advance(1000)
  assert.equal(sel.value, '5', 'a tick does not take the pick back')
  p.reconnect()
  assert.deepEqual(p.posts.slice(1), [{ type: 'team', room: 5 }, { type: 'hello', room: 5, shown: 5 }])
  await p.send(dash())
  assert.equal(p.shell.els.h.teamBox.querySelector('select'), null, 'one team: its name as text')
  assert.equal(p.shell.els.h.teamBox.textContent, 'Run 8')
})

paged('a team picked here: a push of the old one already on its way does not take it back; one picked team that is gone does', {}, async (p) => {
  const two = [summary({ room: 6, title: 'Other' }), summary()]
  const other = (over) => dash({ teams: two, room: 6, team: team({ room: 6, title: 'Other' }), ...over })
  await p.send(other())
  const sel = p.shell.els.h.teamBox.querySelector('select')
  sel.value = '5'
  sel.dispatchEvent(D.event('change'))
  await p.send(other({ team: team({ room: 6, title: 'Other', paused: true }) }))
  assert.equal(sel.value, '5')
  await p.send(dash({ teams: two }))
  assert.deepEqual([sel.value, p.shell.model.title], ['5', 'Run 8'])
  await p.send(other({ teams: [two[0], summary({ room: 7 })] }))
  assert.equal(sel.value, '6', 'the picked team is no more')
})

paged('a pick that could not be told is taken back, and says why', {}, async (p) => {
  const two = [summary({ room: 6, title: 'Other' }), summary()]
  const other = dash({ teams: two, room: 6, team: team({ room: 6 }) })
  await p.send(other)
  const sel = p.shell.els.h.teamBox.querySelector('select')
  p.refuse = 'not now'
  sel.value = '5'
  sel.dispatchEvent(D.event('change'))
  await settled()
  assert.equal(sel.value, '6')
  assert.match(p.hud(), /not now/)
})

paged('the time and the ages go by the backend’s clock, however wrong this computer’s is', {}, async (p) => {
  const ahead = 3_600_000
  const members = [lead({ hiredAt: WALL + ahead - 60_000 }), mem('ana', 'working', { hiredAt: WALL + ahead - 30_000 })]
  await p.send(dash({ now: WALL + ahead, team: team({ started: WALL + ahead - 65_000, members }) }))
  assert.match(p.hud(), /T\+ 1m 05s/)
  assert.deepEqual(p.shell.model.crew.map((c) => c.ageMs), [60_000, 30_000])
})

paged('a scene loads by a known key only; one that cannot load says so, and a refusal leaves that line', { views: [] }, async (p) => {
  await p.send(dash({ view: '../../backend/main' }))
  assert.deepEqual(Object.keys(p.loads), ['atc'])
  assert.equal(p.shell.view, null)
  p.loads.atc.done(p.scene('atc'))
  await settled()
  assert.equal(p.calls('build').length, 1)
  await p.send(dash({ view: 'metro' }))
  p.loads.metro.fail(new Error('gone'))
  await settled()
  assert.match(p.shell.els.line.textContent, /Could not load the Metro map view/)
  p.env.clock.advance(S.ERROR_MS)
  assert.match(p.shell.els.line.textContent, /Could not load the Metro map view/)
})

paged('the pick is told; a push already on its way does not undo it; another window’s pick is followed', {}, async (p) => {
  await p.send(dash())
  await p.pick('ship')
  assert.deepEqual(p.sent('view'), [{ type: 'view', key: 'ship' }])
  await p.send(dash())
  assert.equal(p.shell.viewKey, 'ship')
  await p.send(dash({ view: 'metro' }))
  assert.equal(p.shell.viewKey, 'metro')
  assert.equal(p.shell.els.scene.getAttribute('data-view'), 'metro', 'for the colour behind the art')
})

paged('a state, a message and a leave reach the scene: at once, through the pacer, and 1.7 s later', {}, async (p) => {
  await p.send(dash())
  await p.send(dash({ team: team({ members: crew({ status: 'needs-permission' }) }) }))
  assert.deepEqual(p.calls('status').map((c) => c[2]), ['ana'])
  assert.match(p.hud(), /⚠ 1 needs you/)
  assert.match(p.hud(), /ana · needs you/)
  await p.send(dash({ sends: { upTo: 11, items: [{ seq: 11, from: 'lead', to: ['ana', 'bo'] }] } }))
  assert.deepEqual(p.calls('fly').map((c) => c.slice(1)), [['lead', 'ana']])
  p.env.clock.advance(M.FAN_MS)
  assert.deepEqual(p.calls('fly').map((c) => c[2]), ['ana', 'bo'])
  p.env.clock.advance(M.FLIGHT_MS)
  assert.deepEqual(p.calls('got').map((c) => c[1]), ['ana', 'bo'])
  await p.send(dash({ team: team({ members: [lead(), mem('ana')] }), sends: { upTo: 11, items: [] } }))
  const [, model, key] = p.calls('status').at(-1)
  assert.deepEqual([key, model.crew.find((c) => c.key === 'bo').status], ['bo', 'left'])
  p.env.clock.advance(M.LEAVE_MS)
  assert.deepEqual(p.calls('layout').at(-1)[1].crew.map((c) => c.name), ['lead', 'ana'], 'then its place closes')
})

for (const how of ['the browser hides the tab', 'the panel goes behind another']) {
  paged(`hidden (${how}): nothing runs or is drawn, and seen again nothing is replayed`, {}, async (p) => {
    const hide = () => (how.startsWith('the browser') ? p.visible(false) : p.send({ type: 'hidden' }))
    await p.send(dash())
    await p.send(dash({ sends: { upTo: 12, items: [{ seq: 11, from: 'lead', to: ['ana', 'bo'] }, { seq: 12, from: 'ana', to: ['bo'] }] } }))
    await hide()
    assert.deepEqual(p.calls('run').at(-1), ['run', false])
    assert.deepEqual(p.env.clock.live(), STILL, 'no tick, flight or pacer')
    const before = p.log.length
    if (how.startsWith('the browser')) {
      await p.send(dash({ team: team({ members: crew({ status: 'waiting' }) }) }))
      assert.equal(p.log.length, before)
      p.visible(true)
      assert.equal(p.sent('hello').length, 2)
    }
    await p.send(dash({ team: team({ members: crew({ status: 'waiting' }) }), sends: { upTo: 20, items: [{ seq: 20, from: 'bo', to: ['ana'] }] } }))
    const after = p.log.slice(before).map((l) => l[0])
    assert.ok(after.includes('build') && !after.includes('fly') && !after.includes('status'), after.join())
    assert.deepEqual(p.calls('run').at(-1), ['run', true])
  })
}

paged('another scene mid-flight: the old one is destroyed and no late landing reaches the new one', {}, async (p) => {
  await p.send(dash())
  await p.send(dash({ sends: { upTo: 11, items: [{ seq: 11, from: 'lead', to: ['ana'] }] } }))
  assert.equal(p.calls('fly').length, 1)
  await p.pick('metro')
  assert.equal(p.calls('destroy').length, 1)
  p.env.clock.advance(5000)
  assert.equal(p.calls('got').length, 0)
  assert.equal(p.calls('build').length, 2)
})

paged('paused: a strip with the scene’s words above it; resumed: gone', {}, async (p) => {
  await p.send(dash())
  await p.send(dash({ team: team({ paused: true }) }))
  const { halt, scene } = p.shell.els
  assert.deepEqual([halt.hidden, halt.textContent, scene.classList.contains('halted')], [false, '‖ PAUSED — atc', true])
  assert.equal(p.calls('team').length, 1)
  await p.send(dash())
  assert.equal(halt.hidden, true)
})

paged('less motion asked for: the scene is built again, at its size', {}, async (p) => {
  await p.send(dash())
  p.env.resize.resize(p.shell.els.viewRoot, 900, 233)
  assert.deepEqual(p.calls('resize').at(-1), ['resize', 900, 233])
  p.env.media.set(true)
  assert.deepEqual([p.calls('destroy').length, p.calls('build').length], [1, 2])
  assert.equal(p.calls('create').at(-1)[2].reduced(), true)
  assert.deepEqual(p.calls('resize').length, 2)
})

paged('a count of stars and a new coordinator are laid out at once; only the effect is paced; “+N” goes after a while', {}, async (p) => {
  const names = Array.from({ length: 12 }, (_, i) => `dev-${i}`)
  const many = (stars) => team({ members: [lead(), ...names.map((n) => mem(n, 'working', { stars }))] })
  await p.send(dash({ team: many(0) }))
  await p.send(dash({ team: many(1) }))
  assert.ok(p.calls('layout').at(-1)[1].crew.slice(1).every((c) => c.stars === 1))
  const { more } = p.shell.els.h
  assert.equal(more.textContent, '+4', '12 at once, 8 kept')
  p.env.clock.advance(S.MORE_MS - 1)
  assert.equal(more.hidden, false)
  p.env.clock.advance(1)
  assert.equal(more.hidden, true)
  assert.equal(p.calls('star').length, 8)
  await p.send(dash({ team: team({ members: [lead(), ...names.map((n) => mem(n, 'working', { stars: 1, coordinator: n === 'dev-3' }))] }) }))
  assert.equal(p.calls('layout').at(-1)[1].crew.find((c) => c.key === 'dev-3').coordinator, true)
})

paged('a scene that throws does not stop the push: it is built again, or dropped with a line that says so', {}, (p) =>
  quiet(async (seen) => {
    await p.send(dash())
    p.shell.view.status = () => {
      throw new Error('boom')
    }
    await p.send(dash({ team: team({ paused: true, members: crew({ status: 'needs-permission' }) }) }))
    assert.equal(p.calls('build').length, 2)
    assert.equal(p.calls('team').at(-1)[1].state, 'paused', 'the calls after it still came')
    assert.match(p.hud(), /‖ PAUSED/)
    assert.ok(seen.some((s) => /status failed.*boom/.test(s)))
    p.shell.view.build = () => {
      throw new Error('worse')
    }
    await p.send(dash({ team: team({ paused: true, members: crew({ status: 'waiting' }) }) }))
    assert.equal(p.shell.view, null)
    assert.match(p.shell.els.line.textContent, /Could not draw the Air traffic view: worse/)
  }))

// ---- a click on a member ----

/** Draws what a scene would: each member's label (data-member) and its art (data-hit), and an effect over one. */
function draw(p, keys = ['ana', 'bo']) {
  const svg = C.svg('svg', {}, p.shell.els.viewRoot)
  const out = {}
  for (const k of keys) {
    const label = C.svg('g', { 'data-member': k }, svg)
    out[k] = { label, part: C.svg('path', {}, C.svg('g', { 'data-hit': k }, svg)) }
  }
  out.fx = C.svg('g', { 'data-hit': 'ana' }, C.svg('g', { 'data-fx': '1' }, svg))
  p.env.clock.advance(1000) // a tick: the labels take the keyboard
  return out
}
const key = (k, over = {}) => Object.assign(D.event('keydown', { bubbles: true, key: k }), over)

paged('a click on a member’s art or label, or Enter and Space on its label, asks for its tab', {}, async (p) => {
  await p.send(dash({ team: team({ members: crew({ model: 'opus', effort: 'high' }, { status: 'waiting' }) }) }))
  const d = draw(p)
  d.ana.part.click()
  d.bo.label.click()
  d.ana.label.dispatchEvent(key('Enter'))
  d.bo.label.dispatchEvent(key(' '))
  d.bo.label.dispatchEvent(key('Enter', { repeat: true }))
  d.bo.label.dispatchEvent(key('a'))
  d.fx.click()
  p.shell.els.viewRoot.click()
  assert.deepEqual(p.asked, ['ana', 'bo', 'ana', 'bo'].map((name) => ({ type: 'show', room: 5, name })))
  assert.deepEqual(['tabindex', 'role', 'aria-label'].map((a) => d.ana.label.getAttribute(a)), ['0', 'button', 'ana: working. Show ana’s tab (opus, high)'])
  const root = p.shell.els.viewRoot
  d.bo.part.dispatchEvent(D.event('mouseover', { bubbles: true }))
  assert.deepEqual([root.style.cursor, root.getAttribute('title')], ['pointer', 'Show bo’s tab'])
  root.dispatchEvent(D.event('mouseleave'))
  assert.deepEqual([root.style.cursor, root.getAttribute('title')], ['', null])
})

paged('a refused click says why in the HUD for a few seconds, also in a narrow one; hidden, nothing is armed', {}, async (p) => {
  p.answer = () => Promise.reject(new Error('ana is not in the team any more'))
  await p.send(dash())
  const d = draw(p)
  const { h, hud } = p.shell.els
  hud.clientWidth = hud.scrollWidth = 800
  h.lastBox.clientWidth = 42
  d.ana.part.click()
  await settled()
  assert.deepEqual([h.last.textContent, h.lastBox.hidden, h.time.hidden], ['ana is not in the team any more', false, true])
  assert.ok(h.lastBox.classList.contains('refused'))
  p.env.clock.advance(S.ERROR_MS)
  assert.ok(!h.lastBox.classList.contains('refused'))
  assert.equal(h.lastBox.hidden, true, 'a plain event that narrow goes: never a stub')
  d.ana.part.click()
  p.visible(false)
  await settled()
  assert.deepEqual(p.env.clock.live(), STILL)
})

paged('an exited member can still be shown; one that left, and an ended team’s, cannot', {}, async (p) => {
  await p.send(dash({ team: team({ members: crew({ status: 'closed' }) }) }))
  const d = draw(p)
  d.ana.part.click()
  assert.equal(p.asked.length, 1)
  await p.send(dash({ team: team({ members: [lead(), mem('ana', 'closed')] }) }))
  d.bo.part.click()
  assert.equal(d.bo.label.getAttribute('tabindex'), null)
  await p.send(dash({ team: team({ ended: true }) }))
  draw(p, ['lead']).lead.part.click()
  assert.equal(p.asked.length, 1)
})

paged('the member whose tab the window shows is marked, on its label and its art, and nobody once it is another’s', {}, async (p) => {
  const members = [lead({ terminal: 1 }), mem('ana', 'working', { terminal: 2 }), mem('bo', 'working', { terminal: 3 })]
  await p.send(dash({ team: team({ members }) }))
  const d = draw(p)
  const marked = () => p.shell.els.viewRoot.querySelectorAll('[data-shown]').map((e) => e.getAttribute('data-member') ?? `${e.getAttribute('data-hit')}’s art`)
  assert.deepEqual(marked(), [], 'the window has not said it')
  p.tab(2)
  assert.deepEqual(marked().slice(0, 2), ['ana', 'ana’s art'])
  assert.equal(d.ana.label.getAttribute('aria-current'), 'true')
  p.tab(3)
  assert.deepEqual(marked(), ['bo', 'bo’s art'])
  assert.equal(d.ana.label.getAttribute('aria-current'), null)
  p.shell.els.viewRoot.replaceChildren()
  draw(p)
  assert.deepEqual(marked(), ['bo', 'bo’s art'], 'a scene drew it anew')
  p.tab(9)
  assert.deepEqual(marked(), [], 'no member’s tab')
  p.tab(3)
  p.tab(null)
  assert.deepEqual(marked(), [])
  p.tab(3)
  await p.send(dash({ team: team({ members: members.slice(0, 2) }) }))
  assert.deepEqual(marked(), [], 'one on its way out')
})

paged('an agentloft that does not say which tab is on show: no mark, and all else works', { older: true }, async (p) => {
  await p.send(dash({ team: team({ members: [lead(), mem('ana')] }) }))
  draw(p, ['ana']).ana.part.click()
  assert.equal(p.asked.length, 1)
  assert.equal(p.shell.els.viewRoot.querySelectorAll('[data-shown]').length, 0)
})

paged('a label drawn anew under the keyboard gets it back, and only when the redraw is what took it', {}, async (p) => {
  await p.send(dash())
  const rows = () => {
    p.shell.els.viewRoot.replaceChildren()
    return draw(p)
  }
  let now = rows()
  let n = 0
  p.shell.view.status = () => (now = rows())
  const push = () => p.send(dash({ team: team({ members: crew({}, { status: ['needs-permission', 'waiting'][n++ % 2] }) }) }))
  const active = () => p.env.document.activeElement
  p.env.document.hasFocus = () => true
  now.ana.label.focus()
  await push()
  assert.equal(active(), now.ana.label)
  p.shell.els.pick.focus()
  await push()
  assert.equal(active(), p.shell.els.pick, 'never from another control')
  now.ana.label.focus()
  p.env.document.hasFocus = () => false
  await push()
  assert.notEqual(active(), now.ana.label, 'never from a terminal')
})

// ---- what the scenes share ----

const row = (name, status = 'working') => ({ key: name, name, status, lead: false, stars: 0 })
/** Runs with a fake document. */
const drawn = (name, run) =>
  test(name, () => {
    const env = D.install({})
    try {
      run(env)
    } finally {
      env.restore()
    }
  })

drawn('the roster: 13 px rows with a shape, the name and the state’s word, for every state', (env) => {
  const f = C.fit({ kind: 'row', n: 12, width: 800, height: 130 })
  assert.deepEqual([C.ROSTER.rowPx, f.mode, f.rows], [13, 'roster', 10])
  const box = C.roster(env.document.createElement('div'), M.STATUSES.map((s, i) => row(`m${i}`, s)), f)
  assert.deepEqual(box.children.map((r) => r.querySelector('.r-state').textContent), ['working', 'waiting', 'needs you', 'idle', 'starting', 'left', 'exited', 'unknown'])
  assert.ok(box.children.every((r) => r.querySelector('svg').firstChild.children.length > 0))
  assert.equal(box.querySelectorAll('text').length, 0, 'a glyph would be under 9 px there')
})

drawn('the roster drawn again keeps its rows by member, so a focused one keeps the keyboard', (env) => {
  const parent = env.document.createElement('div')
  const box = C.roster(parent, ['lead', 'ana', 'bo', 'cy'].map((n) => row(n)))
  const of = (k) => box.children.find((r) => r.getAttribute('data-member') === k)
  const ana = of('ana')
  ana.setAttribute('data-click', '')
  ana.setAttribute('title', 'Show ana’s tab')
  assert.equal(C.roster(parent, [row('lead'), row('ana', 'needs-permission'), row('cy'), row('dee')], {}, box), box)
  assert.equal(of('ana'), ana)
  assert.equal(ana.querySelector('.r-state').textContent, 'needs you')
  assert.equal(ana.getAttribute('title'), 'Show ana’s tab')
  assert.deepEqual(box.children.map((r) => r.getAttribute('data-member')), ['lead', 'ana', 'cy', 'dee'])
})

drawn('a badge’s glyph is never under 9 px, whatever the radius and the units; starting is never idle’s twin', () => {
  const badge = (status, ...how) => {
    const g = C.svg('g', {})
    C.badgeShape(g, status, ...how)
    return g
  }
  const size = (g) => Number(g.querySelector('text').getAttribute('font-size'))
  for (const s of M.STATUSES.filter((x) => x !== 'idle')) {
    assert.ok(size(badge(s, 4.5)) >= C.PX.min - 1e-9, s)
    assert.ok(size(badge(s, 4.5, { u: 2 })) >= C.PX.min * 2 - 1e-9, s)
  }
  assert.deepEqual(['idle', 'starting'].map((s) => badge(s, 8, { glyph: false }).children.length), [1, 4])
})

test('up to ten members have ten colours, each its own while it is in the team', () => {
  const model = (keys) => ({ crew: [{ key: 'lead', lead: true }, ...keys.map((k) => row(k))] })
  const keys = Array.from({ length: 10 }, (_, i) => `dev-${i}`)
  const all = model(keys)
  const ten = keys.map((k) => C.hue(all, k))
  assert.equal(new Set(ten).size, 10)
  const without = keys.filter((k) => k !== 'dev-3')
  const next = model([...without, 'new'])
  assert.deepEqual(without.map((k) => C.hue(next, k)), ten.filter((_, i) => i !== 3), 'a leave and a hire repaint nobody')
  assert.equal(C.hue(next, 'new'), ten[3])
})

// ---- the files ----

test('the page: no inline code, only files that are there; the shell’s heights are the stylesheet’s', () => {
  const html = readFileSync(file('index.html'), 'utf8')
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>|\son[a-z]+\s*=|\sstyle=/)
  for (const [, url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) assert.ok(url.startsWith('/sdk/1/') || existsSync(file(url)), url)
  const css = readFileSync(file('dashboard.css'), 'utf8')
  assert.match(css, new RegExp(`\\.hud \\{[^}]*height: ${S.HUD_PX}px`))
  assert.match(css, new RegExp(`\\.halt \\{[^}]*height: ${S.STRIP_PX}px`))
  assert.match(css, /prefers-reduced-motion/)
  for (const f of ['shell.js', 'model.js', 'dashboard.js']) assert.doesNotMatch(readFileSync(file(f), 'utf8'), /innerHTML|localStorage|sessionStorage/)
})
