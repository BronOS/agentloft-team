// The dashboard's side of the backend (backend/dashboard.js) over a small agentloft with a clock of its own: who is told
// what, how often, and that nothing is held while nobody looks.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dashboard, pick, SENDS, sendOf, statusOf, teamState } from '../../backend/dashboard.js'

const settled = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r))
}
const SECRET = 'the text of a message'

function world() {
  const w = { at: 1000, timers: new Set(), watches: new Map(), records: [], rooms: [], logs: {}, agents: [], calls: [], revealed: [], warned: [], kept: null, fail: null, instances: [] }
  const asked = (name) => {
    w.calls.push(name)
    if (w.fail) throw new Error(w.fail)
  }
  w.dash = dashboard({
    now: () => w.at,
    after: (ms, run) => {
      const timer = { at: w.at + ms, run }
      w.timers.add(timer)
      return () => w.timers.delete(timer)
    },
    teams: async () => (asked('teams'), structuredClone(w.records)),
    rooms: async (project) => (asked('rooms'), structuredClone(w.rooms.filter((r) => r.project === project))),
    log: async (room, after) => {
      asked('log')
      await w.hold
      const all = w.logs[room] ?? []
      const messages = after === undefined ? all.slice(-3) : all.filter((m) => m.seq > after).slice(0, 3)
      return { messages, more: after !== undefined && messages.length > 0 && messages.at(-1).seq < (all.at(-1)?.seq ?? 0) }
    },
    watchAgents: async (project, handler) => {
      asked('watch')
      const watch = { project, handler }
      w.watches.set(watch, project)
      handler(w.agents)
      return () => void w.watches.delete(watch)
    },
    reveal: async (terminal, client) => void w.revealed.push([terminal, client]),
    pick: { get: async () => w.kept, set: async (k) => void (w.kept = k) },
    refusal: (text) => new Error(text),
    warn: (text) => w.warned.push(text),
  })
  /** Lets the time pass, a timer at a time. */
  w.pass = async (ms) => {
    const end = w.at + ms
    for (;;) {
      const next = [...w.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      w.at = Math.max(w.at, next.at)
      w.timers.delete(next)
      next.run()
      await settled()
    }
    w.at = end
  }
  w.see = async (page, shown) => {
    page.shown = shown
    if (!w.instances.includes(page)) w.instances.push(page)
    // agentloft gives new objects each time.
    w.dash.pages(w.instances.map((p) => ({ ...p })))
    await settled()
  }
  w.close = async (page) => {
    w.instances = w.instances.filter((p) => p !== page)
    w.dash.pages(w.instances.map((p) => ({ ...p })))
    await settled()
  }
  w.states = async (...agents) => {
    w.agents = agents
    for (const { handler } of w.watches.keys()) handler(agents)
    await settled()
  }
  w.say = (room, seq, from, to) => (w.logs[room] ??= []).push({ seq, at: w.at, from: { kind: 'member', name: from }, to: to === 'all' ? { kind: 'all' } : { kind: 'member', name: to }, text: SECRET })
  w.tell = async (page, m) => {
    await w.dash.message(m, page)
    await settled()
  }
  return w
}
let ids = 0
const page = (over = {}) => {
  const got = []
  return { instance: `i${++ids}`, got, from: { principal: { kind: 'owner' }, project: 'p', client: 'c1' }, post: async (m) => void got.push(structuredClone(m)), ...over }
}
const agent = (terminal, status, over = {}) => ({ terminal, agent: 'claude', status, ...over })
const member = (terminal, over = {}) => ({ terminal, coordinator: false, agent: 'claude', model: 'opus', effort: 'high', at: terminal * 100, sessions: [], kickoff: 'delivered', ...over })
const at = (name, terminal, over = {}) => ({ name, terminal, coordinator: false, unread: 0, ...over })
/** One team, "Run", in room 5: lead, ana and bo. */
function team(w, over = {}) {
  w.records.push({ room: 5, project: 'p', title: 'Run', lead: 1, leadName: 'lead', started: 50, members: { lead: member(1, { coordinator: true, lead: true }), bo: member(3), ana: member(2) }, marks: [], stars: [{ name: 'ana', reason: 'a private reason', by: 'lead', at: 1 }], ...over })
  w.rooms.push({ id: over.room ?? 5, project: over.project ?? 'p', title: over.title ?? 'Run', paused: false, ended: false, members: [at('lead', 1, { coordinator: true }), at('ana', 2), at('bo', 3)] })
  w.agents = [agent(1, 'busy'), agent(2, 'needsYou', { model: 'sonnet' }), agent(3, 'waiting')]
  return w
}
const states = (m) => m.team.members.map((x) => [x.name, x.status])
const idle = (w) => assert.deepEqual([w.timers.size, w.watches.size], [0, 0], 'no timer, no watch')

test('a page seen gets the team: hire order, states, models, a count of stars, and no text of anyone’s', async () => {
  const w = team(world())
  w.say(5, 1, 'lead', 'ana')
  const p = page()
  await w.see(p, true)
  assert.equal(p.got.length, 1)
  assert.deepEqual(p.got[0], {
    type: 'dash', now: 1000, view: 'atc', teams: [{ room: 5, title: 'Run', paused: false, ended: false }], room: 5,
    team: {
      room: 5, title: 'Run', started: 50, paused: false, ended: false, endedAt: null,
      members: [
        { key: 'lead', name: 'lead', coordinator: true, status: 'working', stars: 0, terminal: 1, hiredAt: 100, model: 'opus', effort: 'high' },
        { key: 'ana', name: 'ana', coordinator: false, status: 'needs-permission', stars: 1, terminal: 2, hiredAt: 200, model: 'sonnet', effort: 'high' },
        { key: 'bo', name: 'bo', coordinator: false, status: 'waiting', stars: 0, terminal: 3, hiredAt: 300, model: 'opus', effort: 'high' },
      ],
    },
    sends: { upTo: 1, lost: 0, items: [] },
  })
})

test('nothing is asked, watched or timed before a page is seen, once it is hidden or closed, and with no open team', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, false)
  assert.deepEqual(w.calls, [])
  idle(w)
  await w.see(p, true)
  assert.deepEqual([w.timers.size, w.watches.size], [1, 1])
  await w.see(p, false)
  idle(w)
  assert.deepEqual(p.got.at(-1), { type: 'hidden' })
  const calls = w.calls.length
  await w.pass(60_000)
  assert.equal(w.calls.length, calls)
  await w.see(p, true)
  assert.equal(p.got.at(-1).type, 'dash', 'seen again it is told everything, though nothing changed')
  await w.close(p)
  idle(w)
  w.rooms[0].ended = true
  w.rooms[0].members = []
  const q = page()
  await w.see(q, true)
  assert.equal(q.got[0].team.ended, true)
  idle(w)
})

test('a page closed while the backend still asks leaves nothing behind', async () => {
  const w = team(world())
  const p = page()
  p.shown = true
  w.instances = [p]
  w.dash.pages([p])
  await w.close(p)
  idle(w)
  assert.deepEqual(p.got, [])
})

test('a guest’s page gets nothing, asks for nothing, and may do nothing', async () => {
  const w = team(world())
  const guests = [page({ from: { principal: { kind: 'owner' }, guest: 'read', project: 'p', client: 'g' } }), page({ from: { principal: { kind: 'guest' }, project: 'p', client: 'g' } })]
  for (const g of guests) {
    await w.see(g, true)
    for (const m of [{ type: 'hello', room: 5 }, { type: 'view', key: 'ship' }, { type: 'show', room: 5, name: 'ana' }]) await w.tell(g, m)
    assert.deepEqual(g.got, [])
  }
  assert.deepEqual([w.calls, w.kept, w.revealed], [[], null, []])
  idle(w)
})

test('a message is told by who and whom, once, and never by what it says; the plugin’s own and the room’s are not', async () => {
  const w = team(world())
  w.say(5, 1, 'bo', 'ana')
  const p = page()
  await w.see(p, true)
  assert.deepEqual(p.got[0].sends, { upTo: 1, lost: 0, items: [] }, 'nothing old')
  w.say(5, 2, 'lead', 'all')
  w.say(5, 3, 'ana', 'bo')
  w.logs[5].push({ seq: 4, from: { kind: 'plugin' }, to: { kind: 'member', name: 'bo' }, text: SECRET }, { seq: 5, from: { kind: 'member', name: 'bo' }, to: { kind: 'plugin' }, text: SECRET }, { seq: 6, from: { kind: 'system' }, to: { kind: 'all' }, text: SECRET })
  await w.pass(1000)
  assert.deepEqual(p.got.at(-1).sends, { upTo: 6, lost: 0, items: [{ seq: 2, from: 'lead', to: ['ana', 'bo'] }, { seq: 3, from: 'ana', to: ['bo'] }] })
  for (let i = 7; i < 40; i++) w.say(5, i, 'ana', 'bo')
  await w.pass(1000)
  const { upTo, lost, items } = p.got.at(-1).sends
  assert.deepEqual([upTo, lost, items.length, items[0].seq], [39, 19, SENDS, 20], 'the newest, and the last one that had to go')
  assert.doesNotMatch(JSON.stringify(p.got), /text of|private reason/)
})

test('pushes: at most one a second, the last state told, and none when nothing changed', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  await w.pass(5000)
  assert.equal(p.got.length, 1, 'nothing changed')
  await w.states(agent(1, 'waiting'), agent(2, 'busy'), agent(3, 'waiting'))
  assert.equal(p.got.length, 2, 'the first change at once')
  assert.equal(p.got[1].now, 6000, 'the backend’s own time goes with it')
  for (const s of ['waiting', 'busy', 'needsYou', 'exited']) await w.states(agent(1, 'waiting'), agent(2, s), agent(3, 'waiting'))
  assert.equal(p.got.length, 2)
  await w.pass(999)
  assert.equal(p.got.length, 2)
  await w.pass(1)
  assert.equal(p.got.length, 3)
  assert.deepEqual(states(p.got[2])[1], ['ana', 'closed'])
})

test('a member that is gone is not in the next push; one in the room with no record still is', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  w.rooms[0].members = [w.rooms[0].members[0], w.rooms[0].members[2], at('guest-star', 9)]
  await w.pass(1000)
  assert.deepEqual(states(p.got.at(-1)), [['lead', 'working'], ['bo', 'waiting'], ['guest-star', 'unknown']])
})

test('a team paused and then ended: said so, its crew kept, its end’s time from the record, and then all is still', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  w.rooms[0].paused = true
  await w.pass(1000)
  assert.deepEqual([p.got.at(-1).team.paused, p.got.at(-1).teams[0].paused], [true, true])
  // Everyone leaves an ended room; bo was let go before.
  Object.assign(w.rooms[0], { ended: true, paused: false, members: [] })
  w.records[0].members.bo.gone = 900
  w.records[0].ended = 1234
  w.dash.changed()
  await settled()
  await w.pass(1000)
  const { team: t } = p.got.at(-1)
  assert.deepEqual([t.ended, t.endedAt, t.members.map((m) => [m.name, m.coordinator, m.stars])], [true, 1234, [['lead', true, 0], ['ana', false, 1]]])
  idle(w)
})

test('a record’s change is told without waiting for the next look; the records are not read again otherwise', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  await w.pass(3000)
  assert.equal(w.calls.filter((c) => c === 'teams').length, 1)
  w.records[0].stars.push({ name: 'bo', reason: '', by: 'lead', at: 2 })
  w.dash.changed()
  await settled()
  assert.equal(p.got.at(-1).team.members[2].stars, 1)
  assert.equal(w.calls.filter((c) => c === 'teams').length, 2)
})

test('several teams: the newest open one, the person’s pick at once and kept, another project’s never', async () => {
  const w = team(team(team(world()), { room: 6, title: 'Newer', started: 60, members: {} }), { room: 7, title: 'Elsewhere', project: 'q', started: 70 })
  const p = page()
  await w.see(p, true)
  assert.deepEqual([p.got[0].room, p.got[0].teams.map((t) => t.title)], [6, ['Newer', 'Run']])
  await w.tell(p, { type: 'team', room: 5 })
  assert.equal(p.got.at(-1).room, 5)
  await w.tell(p, { type: 'team', room: 7 })
  assert.notEqual(p.got.at(-1).room, 7)
  await w.tell(p, { type: 'team', room: 5 })
  w.rooms[0].ended = true
  await w.pass(2000)
  assert.equal(p.got.at(-1).room, 5, 'a pick stays, ended too')
})

test('pick: the person’s, else the one shown while open, else the newest open one, else the one shown, else the newest', () => {
  const teams = [{ room: 3, ended: true }, { room: 2, ended: false }, { room: 1, ended: false }]
  assert.deepEqual([pick(teams, 1, 2), pick(teams, 9, 1), pick(teams, null, 3), pick(teams, null, null), pick(teams.slice(0, 1), null, null), pick([], 1, 1)], [1, 1, 2, 2, 3, null])
  const over = [{ room: 3, ended: true }, { room: 1, ended: true }]
  assert.deepEqual([pick(over, null, 1), pick(over, null, 9)], [1, 3])
})

test('a page that says hello anew keeps the team it had picked', async () => {
  const w = team(team(world()), { room: 6, title: 'Newer', started: 60 })
  const p = page()
  await w.see(p, true)
  await w.tell(p, { type: 'hello', room: 5 })
  assert.equal(p.got.at(-1).room, 5)
  await w.tell(p, { type: 'hello', room: 6 })
  assert.equal(p.got.at(-1).room, 6, 'its newest pick, when the word of it was lost')
  await w.tell(p, { type: 'hello', room: null })
  assert.equal(p.got.at(-1).room, 6)
})

test('the team on show ends and none is open: it stays on show, though another began later', async () => {
  const w = team(team(world()), { room: 6, title: 'Newer', started: 60 })
  w.rooms[1].ended = true
  const p = page()
  await w.see(p, true)
  assert.equal(p.got[0].room, 5)
  w.rooms[0].ended = true
  await w.pass(2000)
  assert.deepEqual([p.got.at(-1).room, p.got.at(-1).team.ended], [5, true])
})

test('another team picked: what an agent does meanwhile is told of the new team, not of the old', async () => {
  const w = team(team(world()), { room: 6, title: 'Newer', started: 60 })
  const p = page()
  await w.see(p, true)
  assert.equal(p.got.at(-1).room, 6)
  const before = p.got.length
  const told = w.dash.message({ type: 'team', room: 5 }, p)
  for (const { handler } of w.watches.keys()) handler([agent(1, 'waiting')])
  await told
  await settled()
  assert.deepEqual([...new Set(p.got.slice(before).map((m) => m.room))], [5])
})

test('a backend started again keeps the team the page had on show, though a newer one is open', async () => {
  const w = team(team(world()), { room: 6, title: 'Newer', started: 60 })
  const p = page()
  await w.see(p, true)
  await w.tell(p, { type: 'hello', room: null, shown: 5 })
  assert.equal(p.got.at(-1).room, 5)
  await w.tell(p, { type: 'hello', room: null, shown: null })
  assert.equal(p.got.at(-1).room, 5, 'a page that shows none yet changes nothing')
  await w.tell(p, { type: 'hello', room: null, shown: 99 })
  assert.equal(p.got.at(-1).room, 6)
})

test('a page hidden while its team was asked about and seen again at once: the old question tells it nothing', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  let answer
  w.hold = new Promise((r) => (answer = r))
  await w.pass(1000)
  await w.see(p, false)
  w.hold = null
  w.rooms[0].title = w.records[0].title = 'Later'
  await w.see(p, true)
  const n = p.got.length
  answer()
  await settled()
  await w.pass(1000)
  assert.equal(p.got.length, n)
  assert.equal(p.got.at(-1).team.title, 'Later')
})

test('the choice of view is kept and told to every page; an unknown one is neither', async () => {
  const w = team(world())
  w.kept = 'garden'
  const [p, q] = [page(), page()]
  await w.see(p, true)
  await w.see(q, true)
  assert.equal(p.got[0].view, 'garden')
  await w.pass(1000)
  await w.tell(p, { type: 'view', key: 'ship' })
  assert.deepEqual([w.kept, p.got.at(-1).view, q.got.at(-1).view], ['ship', 'ship', 'ship'])
  await w.tell(p, { type: 'view', key: '../x' })
  assert.equal(w.kept, 'ship')
  const old = team(world())
  old.kept = 'a view that is gone'
  const r = page()
  await old.see(r, true)
  assert.equal(r.got[0].view, 'atc')
})

test('a click shows the member’s tab in the window it came from; a name not in the team on show is refused', async () => {
  const w = team(world())
  const p = page()
  await w.see(p, true)
  await w.tell(p, { type: 'show', room: 5, name: 'ana' })
  assert.deepEqual(w.revealed, [[2, 'c1']])
  for (const m of [{ room: 5, name: 'zed' }, { room: 6, name: 'ana' }, { room: 5 }]) await assert.rejects(w.tell(p, { type: 'show', ...m }), /not in the team any more/)
  assert.equal(w.revealed.length, 1)
})

test('agentloft not answering: said once in the log, tried again, and the page told when it works', async () => {
  const w = team(world())
  w.fail = 'no'
  const p = page()
  await w.see(p, true)
  await w.pass(3000)
  assert.equal(w.warned.length, 1)
  assert.deepEqual(p.got, [])
  w.fail = null
  await w.pass(1000)
  assert.equal(p.got.length, 1)
  await w.see(p, false)
  idle(w)
})

test('no team at all: the page is told so', async () => {
  const w = world()
  const p = page()
  await w.see(p, true)
  assert.deepEqual([p.got[0].teams, p.got[0].team, p.got[0].room], [[], null, null])
  idle(w)
})

test('states: agentloft’s five have their own, anything else is unknown; an old record has every part it needs', () => {
  assert.deepEqual(['busy', 'waiting', 'needsYou', 'starting', 'exited', 'new-one', undefined, 'toString'].map(statusOf), ['working', 'waiting', 'needs-permission', 'starting', 'closed', 'unknown', 'unknown', 'unknown'])
  const old = teamState({ room: 1, title: 'Old', started: 1, members: { a: { terminal: 1 } }, stars: [], seenEnded: 9 }, { paused: false, ended: true, members: [] }, [])
  assert.deepEqual([old.endedAt, old.members], [9, [{ key: 'a', name: 'a', coordinator: false, status: 'closed', stars: 0, terminal: null, hiredAt: null, model: null, effort: null }]])
  assert.equal(sendOf({ seq: 1, from: { kind: 'member', name: 'a' }, to: { kind: 'all' } }, ['a']), null, 'to nobody')
})
