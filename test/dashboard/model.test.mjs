// The dashboard's data (views/dashboard/model.js): what changed between two pushes, the crew a scene draws, the pacer.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as M from '../../views/dashboard/model.js'

const mem = (name, status = 'working', over = {}) => ({ key: name, name, status, coordinator: false, stars: 0, hiredAt: 1, ...over })
const lead = (over = {}) => mem('lead', 'working', { coordinator: true, hiredAt: 0, ...over })
const team = (over = {}) => ({ room: 5, title: 'Run', started: 0, paused: false, ended: false, members: [lead(), mem('ana'), mem('bo')], ...over })
const withMember = (t, name, over) => ({ ...t, members: t.members.map((m) => (m.name === name ? { ...m, ...over } : m)) })
const send = (seq, from, to) => ({ seq, from, to })
const ring = (upTo, ...items) => ({ upTo, items })
const types = (r) => r.events.map((e) => (e.what ? `${e.type}:${e.what}` : e.type))
const fed = (t = team(), sends = ring(10)) => {
  const f = M.createFeed()
  f.apply(t, sends)
  return f
}

test('the first state after a baseline renders and emits nothing', () => {
  const f = M.createFeed()
  const r = f.apply(team(), ring(10, send(10, 'ana', ['bo'])))
  assert.deepEqual([r.baseline, r.events, r.snap.room], [true, [], 5])
  assert.deepEqual(f.apply(team(), ring(10, send(10, 'ana', ['bo']))).events, [], 'and what was there is never told')
})

test('a status change is an event per push; A to B to A inside one push is nothing', () => {
  const f = fed()
  const r = f.apply(withMember(team(), 'ana', { status: 'waiting' }), ring(10))
  assert.deepEqual(r.events, [{ type: 'status', key: 'ana', name: 'ana', from: 'working', to: 'waiting' }])
  assert.deepEqual(f.apply(withMember(team(), 'ana', { status: 'waiting' }), ring(10)).events, [])
})

test('arrive for a new member, leave with its last row for one gone', () => {
  const f = fed()
  assert.deepEqual(types(f.apply(team({ members: [...team().members, mem('cy')] }), ring(10))), ['arrive'])
  const gone = f.apply(team({ members: [lead(), mem('ana'), mem('cy')] }), ring(10))
  assert.deepEqual(gone.events.map((e) => [e.type, e.key, e.member.name]), [['leave', 'bo', 'bo']])
})

test('the end is the end only: nobody leaves with it', () => {
  const f = fed()
  assert.deepEqual(types(f.apply(team({ ended: true, members: [lead({ status: 'closed' })] }), ring(10))), ['team:end'])
})

test('a star more is one event; the same count, or one taken back, is none', () => {
  const f = fed()
  assert.deepEqual(types(f.apply(withMember(team(), 'ana', { stars: 2 }), ring(10))), ['star'])
  assert.deepEqual(types(f.apply(withMember(team(), 'ana', { stars: 2 }), ring(10))), [])
  assert.deepEqual(types(f.apply(team(), ring(10))), [])
})

test('a send is told once, between members of the team only, never to its sender', () => {
  const f = fed()
  const r = f.apply(team(), ring(14, send(14, 'lead', ['ana', 'bo', 'lead']), send(11, 'ana', ['bo']), send(12, 'gone', ['bo']), send(13, 'ana', ['gone'])))
  assert.deepEqual(r.events, [{ type: 'send', seq: 11, from: 'ana', to: ['bo'] }, { type: 'send', seq: 14, from: 'lead', to: ['ana', 'bo'] }], 'oldest first')
  assert.deepEqual(f.apply(team(), ring(14, send(14, 'lead', ['ana']))).events, [])
})

test('sends the backend had to drop since the last state are said to be missing; a full list with none lost is not', () => {
  const many = Array.from({ length: 20 }, (_, i) => send(20 + i, 'ana', ['bo']))
  assert.equal(fed().apply(team(), ring(40, ...many)).overflow, false)
  assert.equal(fed(team(), ring(10)).apply(team(), { ...ring(40, ...many), lost: 11 }).overflow, true)
  assert.equal(fed(team(), ring(20)).apply(team(), { ...ring(40, ...many), lost: 19 }).overflow, false, 'lost before the last state')
})

test('the last message of or to a member who is gone in the same push is still told', () => {
  const r = fed().apply(team({ members: [lead(), mem('ana')] }), ring(12, send(11, 'bo', ['ana']), send(12, 'lead', ['bo']), send(13, 'bo', ['nobody'])))
  assert.deepEqual(types(r), ['send', 'send', 'leave'])
})

test('another team, a reconnect or the page seen again is a baseline: nothing is told', () => {
  const f = fed()
  assert.deepEqual(f.apply(team({ room: 6, members: [mem('dee')] }), ring(3, send(3, 'dee', ['ana']))).events, [])
  f.baseline()
  const r = f.apply(team({ room: 6, paused: true, members: [mem('dee'), mem('eli')] }), ring(9, send(9, 'dee', ['eli'])))
  assert.deepEqual([r.baseline, r.events], [true, []])
})

test('paused and resumed are events; no team at all is a baseline', () => {
  const f = fed()
  assert.deepEqual(types(f.apply(team({ paused: true }), ring(10))), ['team:pause'])
  assert.deepEqual(types(f.apply(team(), ring(10))), ['team:resume'])
  assert.deepEqual(f.apply(null, null), { snap: null, events: [], overflow: false, baseline: true })
  assert.equal(f.apply(team({ paused: true }), ring(10)).baseline, true)
})

test('the order inside one diff: arrive, send, star, status, leave, team', () => {
  const f = fed(team({ members: [...team().members, mem('cy')] }))
  const t = team({ paused: true, members: [lead(), mem('ana', 'working', { stars: 1 }), mem('bo', 'waiting'), mem('dee', 'starting')] })
  assert.deepEqual(types(f.apply(t, ring(11, send(11, 'ana', ['bo'])))), ['arrive', 'send', 'star', 'status', 'leave', 'team:pause'])
})

test('broken input never throws: no members, a member without a name, a state it does not know', () => {
  const r = M.createFeed().apply({ room: 5, members: [null, {}, mem('ana', 'dancing')] }, 'nonsense')
  assert.deepEqual(M.toModel(r.snap).crew.map((c) => [c.name, c.status]), [['ana', 'unknown']])
  assert.deepEqual(M.toModel({ room: 5 }).crew, [])
})

test('toModel: the lead first, then hire order; who is leaving is drawn as left', () => {
  const t = team({ members: [mem('bo', 'waiting', { hiredAt: 9 }), mem('ana', 'starting', { hiredAt: 3 }), lead({ hiredAt: 5 }), mem('late', 'unknown', { hiredAt: null })] })
  const m = M.toModel(t, new Map([['gone', mem('gone', 'working', { hiredAt: 4 })]]), 1003)
  assert.deepEqual(m.crew.map((c) => [c.name, c.status, c.ageMs]), [['lead', 'working', 998], ['ana', 'starting', 1000], ['gone', 'left', 999], ['bo', 'waiting', 994], ['late', 'unknown', null]])
  assert.equal(m.state, 'live')
})

test('toModel: an ended team keeps its last crew, every one idle, and nobody is leaving', () => {
  const m = M.toModel(team({ ended: true, paused: true }), new Map([['cy', mem('cy')]]))
  assert.equal(m.state, 'ended')
  assert.deepEqual(m.crew.map((c) => c.status), ['idle', 'idle', 'idle'])
  assert.equal(m.crew.length, 3)
})

test('toModel: several coordinators: the first in hire order has the lead’s spot; with none it is empty', () => {
  const flags = (t) => M.toModel(t).crew.map((c) => c.name + (c.lead ? '*' : '') + (c.coordinator ? '★' : ''))
  assert.deepEqual(flags(team({ members: [mem('ana'), mem('co2', 'idle', { coordinator: true, hiredAt: 5 }), mem('co1', 'idle', { coordinator: true, hiredAt: 3 })] })), ['co1*★', 'ana', 'co2★'])
  assert.deepEqual(flags(team({ members: [mem('ana', 'working', { hiredAt: 2 }), mem('bo')] })), ['bo', 'ana'])
})

test('a pick that is not a view key reads as the default, never as a path', () => {
  for (const k of M.VIEW_KEYS) assert.equal(M.viewKeyOf(k), k)
  for (const bad of [undefined, null, '', 'ATC', '../team', 'toString', '__proto__', 7]) assert.equal(M.viewKeyOf(bad), 'atc')
})

test('pacer: 30 flights at once: at most 6 in the air, a start every 250 ms, the newest 8 kept', () => {
  let now = 0
  const p = M.createPacer({ now: () => now })
  for (let i = 0; i < 30; i++) p.push(i)
  assert.equal(p.dropped, 22)
  const starts = []
  for (; now <= 5000; now += 10) {
    const item = p.take()
    if (item !== null) starts.push([now, item])
    assert.ok(starts.filter(([at]) => at > now - M.FLIGHT_MS).length <= 6, 'at most 6 in the air')
  }
  assert.deepEqual(starts.map(([, i]) => i), [22, 23, 24, 25, 26, 27, 28, 29], 'the oldest dropped, the rest in order')
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i][0] - starts[i - 1][0] >= 250)
})

test('pacer: wait() says when the next may start; cleared, nothing waits or flies', () => {
  let now = 0
  const p = M.createPacer({ now: () => now })
  assert.equal(p.wait(), null)
  for (const i of ['a', 'b']) p.push(i)
  assert.equal(p.wait(), 0)
  p.take()
  now = 100
  assert.equal(p.wait(), 150)
  p.clear()
  assert.deepEqual([p.take(), p.wait()], [null, null])
})
