// The Team dashboard's side of the backend: what its pages (views/dashboard/) are told, and what they may ask. Over a small
// host, as team.js, so that node runs its tests.
//
// A page shows one team of its own project. While one is seen, its project has a desk here: the teams' records, their rooms,
// the agents' states and the newest messages of the room on show. A desk with an open team watches the agents and asks the
// rooms once a second, for agentloft tells a plugin nothing of its rooms by itself. With no page seen there is no desk, no
// watch and no timer; once every page is closed the plugin can stop.
//
// A page gets who sent whom a message, never what it says, and nothing of a star but the count. A guest gets nothing.

const POLL_MS = 1000
/** A page is told at most this often of what changed. What the person does in it is answered at once. */
const PUSH_MS = 1000
/** The newest messages a page is told of. */
export const SENDS = 20
export const VIEWS = ['atc', 'metro', 'ship', 'tank', 'garden']

/** agentloft's word for an agent's state, as the page draws it; any other is unknown. */
const STATUS = { busy: 'working', waiting: 'waiting', needsYou: 'needs-permission', starting: 'starting', exited: 'closed' }
export const statusOf = (s) => (Object.hasOwn(STATUS, s) ? STATUS[s] : 'unknown')

const isOwner = (from) => from.principal.kind === 'owner' && from.guest === undefined

/** The team a page shows: the person's own pick; else the one it shows already while that is open; else the newest open one, the one it
 *  shows, or the newest. */
export function pick(teams, chosen, now) {
  const has = (room) => teams.find((t) => t.room === room)
  if (has(chosen)) return chosen
  if (has(now) && !has(now).ended) return now
  return (teams.find((t) => !t.ended) ?? has(now) ?? teams[0])?.room ?? null
}

/** A team as the page draws it, from its record, its room and the agents of the project. */
export function teamState(record, room, agents) {
  const stars = (name) => record.stars.filter((s) => s.name === name).length
  const one = (name, coordinator, status, agent, terminal = null) => {
    const known = record.members[name]
    return {
      // A name is one member's for the team's whole life (team.js).
      key: name, name, coordinator, status, stars: stars(name),
      terminal, hiredAt: known?.at ?? null, model: agent?.model ?? known?.model ?? null, effort: agent?.effort ?? known?.effort ?? null,
    }
  }
  // Its room is empty once it has ended: the crew is then who was never gone.
  const members = room.ended
    ? Object.entries(record.members).filter(([, m]) => m.gone === undefined).map(([name, m]) => one(name, !!m.coordinator, 'closed'))
    : room.members.map((m) => {
      const agent = agents.find((a) => a.terminal === m.terminal)
      return one(m.name, m.coordinator, statusOf(agent?.status), agent, m.terminal)
    })
  members.sort((a, b) => (a.hiredAt ?? Infinity) - (b.hiredAt ?? Infinity) || 0)
  return { room: record.room, title: record.title, started: record.started, paused: room.paused, ended: room.ended, endedAt: record.ended ?? record.seenEnded ?? null, members }
}

/** Who a message went from and to, when both are members; nothing for the plugin's own and the room's. */
export function sendOf({ seq, from, to }, names) {
  if (from.kind !== 'member') return null
  const all = to.kind === 'member' ? [to.name] : to.kind === 'all' ? names.filter((n) => n !== from.name) : []
  return all.length ? { seq, from: from.name, to: all } : null
}

/**
 * `host` is `{ now(), after(ms, run) -> stop(), teams() -> the records, rooms(project), log(room, after?), watchAgents(project,
 * handler) -> a promise of stop(), reveal(terminal, client), pick: { get(), set(key) }, refusal(text) -> an error whose words the page gets,
 * warn(text) }`. Answers
 * `{ pages(instances), message(message, page), changed() }`: the instances of the view as they come and go, a page's message,
 * and that a team's record changed.
 */
export function dashboard(host) {
  /** By instance: { page, project, chosen, room, sent, next, stop }. */
  const seats = new Map()
  /** By project, while a page of it is seen. */
  const desks = new Map()
  /** The person's choice of view, once it was read. */
  let picked

  const seen = (project) => [...seats.values()].filter((s) => s.page.shown && s.project === project)

  function pages(instances) {
    const mine = instances.filter((p) => isOwner(p.from) && p.from.project)
    for (const [id, seat] of seats) if (!mine.some((p) => p.instance === id)) {
      seat.stop?.()
      seats.delete(id)
    }
    for (const page of mine) {
      const seat = seats.get(page.instance) ?? { project: page.from.project, chosen: null, room: null, sent: null, next: 0, stop: null, page: { shown: false } }
      seats.set(page.instance, seat)
      const was = seat.page.shown
      seat.page = page
      if (was && !page.shown) {
        seat.stop?.()
        seat.stop = null
        say(seat, { type: 'hidden' })
      }
      if (!was && page.shown) anew(seat)
    }
    for (const [project, desk] of desks) if (!seen(project).length) close(desk)
  }

  /** Tells a page everything, at once: it is seen again, connected again, or the person picked another team. */
  function anew(seat) {
    seat.stop?.()
    Object.assign(seat, { sent: null, next: 0, stop: null })
    const desk = desks.get(seat.project)
    // At once: a push may come before the look below is done.
    if (desk?.ready) seat.room = pick(summaries(desk), seat.chosen, seat.room)
    if (!desk) desks.set(seat.project, { project: seat.project, records: [], stale: true, rooms: [], agents: [], tails: new Map(), watch: null, stop: null, busy: false, again: false, ready: false, failed: false, open: true })
    void look(desks.get(seat.project))
  }
  function close(desk) {
    desk.open = false
    desk.stop?.()
    desk.stop = null
    unwatch(desk)
    desks.delete(desk.project)
  }
  /** Watches the agents; resolves once their states are there. */
  async function watch(desk) {
    const mine = (desk.watch = { stop: null })
    const stop = await host.watchAgents(desk.project, (agents) => {
      if (desk.watch !== mine) return
      desk.agents = agents
      push(desk)
    }).catch((e) => {
      if (desk.watch === mine) desk.watch = null
      throw e
    })
    if (desk.watch === mine) mine.stop = stop
    else stop()
  }
  function unwatch(desk) {
    desk.watch?.stop?.()
    desk.watch = null
  }

  /** Asks for all that the desk's pages show, and tells them. Once at a time: what is asked meanwhile comes after. */
  async function look(desk) {
    desk.again = true
    if (desk.busy) return
    desk.busy = true
    desk.stop?.()
    desk.stop = null
    while (desk.open && desk.again) {
      desk.again = false
      try {
        await once(desk)
        desk.failed = false
      } catch (e) {
        // Said once; it is tried again until it works.
        if (!desk.failed) host.warn(`the dashboard: ${e}`)
        desk.failed = desk.stale = true
      }
    }
    desk.busy = false
    // Only an open team changes by itself; a record's change is told by `changed`.
    if (desk.open && (desk.failed || desk.rooms.some((r) => !r.ended))) desk.stop = host.after(POLL_MS, () => void look(desk))
  }

  async function once(desk) {
    if (desk.stale) {
      desk.stale = false
      desk.records = (await host.teams()).filter((t) => t.project === desk.project).sort((a, b) => b.started - a.started)
    }
    // A room the person deleted is not there, and its team with it.
    const rooms = (await host.rooms(desk.project)).filter((r) => desk.records.some((t) => t.room === r.id))
    if (!desk.open) return
    desk.rooms = rooms
    const live = rooms.some((r) => !r.ended)
    if (live && !desk.watch) await watch(desk)
    else if (!live) unwatch(desk)
    if (!desk.open) return
    const teams = summaries(desk)
    for (const seat of seen(desk.project)) seat.room = pick(teams, seat.chosen, seat.room)
    const onShow = new Set(seen(desk.project).map((s) => s.room))
    for (const room of desk.tails.keys()) if (!onShow.has(room)) desk.tails.delete(room)
    for (const room of rooms) if (onShow.has(room.id) && !room.ended) await follow(desk, room)
    if (!picked) {
      const kept = await host.pick.get()
      picked ??= VIEWS.includes(kept) ? kept : VIEWS[0]
    }
    desk.ready = true
    push(desk)
  }
  /** The messages since the last look; the first look only finds the end, so that nothing old is told. */
  async function follow(desk, room) {
    const names = room.members.map((m) => m.name)
    const tail = desk.tails.get(room.id)
    if (!tail) {
      const { messages } = await host.log(room.id)
      desk.tails.set(room.id, { upTo: messages.at(-1)?.seq ?? 0, lost: 0, items: [] })
      return
    }
    for (let more = true; more && desk.open;) {
      const got = await host.log(room.id, tail.upTo)
      if (!got.messages.length) return
      tail.upTo = got.messages.at(-1).seq
      const all = [...tail.items, ...got.messages.map((m) => sendOf(m, names)).filter(Boolean)]
      tail.lost = all.at(-SENDS - 1)?.seq ?? tail.lost
      tail.items = all.slice(-SENDS)
      more = got.more
    }
  }

  const summaries = ({ records, rooms }) =>
    records.flatMap((t) => {
      const room = rooms.find((r) => r.id === t.room)
      return room ? [{ room: t.room, title: t.title, paused: room.paused, ended: room.ended }] : []
    })

  function push(desk) {
    if (!desk.open || !desk.ready) return
    for (const seat of seen(desk.project)) {
      if (seat.stop) continue
      const wait = seat.next - host.now()
      if (wait <= 0) tellSeat(desk, seat)
      else seat.stop = host.after(wait, () => {
        seat.stop = null
        tellSeat(desk, seat)
      })
    }
  }
  function tellSeat(desk, seat) {
    const record = desk.records.find((t) => t.room === seat.room)
    const room = desk.rooms.find((r) => r.id === seat.room)
    const message = {
      type: 'dash', view: picked, teams: summaries(desk), room: record && room ? seat.room : null,
      team: record && room ? teamState(record, room, desk.agents) : null,
      sends: desk.tails.get(seat.room) ?? { upTo: 0, lost: 0, items: [] },
    }
    const text = JSON.stringify(message)
    if (text === seat.sent) return
    Object.assign(seat, { sent: text, next: host.now() + PUSH_MS })
    // The times in it are this computer's, and the page's clock may be another's. Not part of what is compared.
    say(seat, { ...message, now: host.now() })
  }
  function say(seat, message) {
    // A page that has just gone.
    seat.page.post(message).catch(() => {})
  }

  async function message(m, page) {
    const seat = seats.get(page.instance)
    if (!isOwner(page.from) || !seat || m === null || typeof m !== 'object') return
    switch (m.type) {
      case 'hello':
        // A page that outlived this backend's last run still knows the team the person picked, and the one it shows.
        seat.chosen = m.room ?? seat.chosen
        if (typeof m.shown === 'number') seat.room = m.shown
        if (seat.page.shown) anew(seat)
        return
      case 'team':
        seat.chosen = m.room
        if (seat.page.shown) anew(seat)
        return
      case 'view':
        if (!VIEWS.includes(m.key)) return
        picked = m.key
        await host.pick.set(m.key)
        for (const desk of desks.values()) push(desk)
        return
      case 'show': {
        const desk = desks.get(seat.project)
        const at = m.room === seat.room && desk?.rooms.find((r) => r.id === m.room)?.members.find((x) => x.name === m.name)
        if (!at) throw host.refusal(`${String(m.name).slice(0, 40)} is not in the team any more`)
        await host.reveal(at.terminal, page.from.client)
      }
    }
  }

  return {
    pages,
    message,
    changed() {
      for (const desk of desks.values()) {
        desk.stale = true
        void look(desk)
      }
    },
  }
}
