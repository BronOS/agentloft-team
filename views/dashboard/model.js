// The dashboard's data, pure (no DOM), so that node tests it.
//
// The rule: an event never carries what the snapshot lacks. Everything lasting (the crew, their states and stars, paused,
// ended) is drawn from the latest state the backend pushed; an event only decorates a change between two snapshots. So
// dropping an event is always safe, nothing is ever replayed, and a scene built from the snapshot looks like one that
// followed every event.

/** The views, in the order the picker lists them; the first is the default. The backend keeps the pick by these keys. */
export const VIEW_KEYS = ['atc', 'metro', 'ship', 'tank', 'garden']
export const VIEW_NAMES = { atc: 'Air traffic', metro: 'Metro map', ship: 'Starship', tank: 'Aquarium', garden: 'Greenhouse' }
/** A flight (an envelope) takes this long; the receiver's got() comes at its end. */
export const FLIGHT_MS = 1400
/** A member that left keeps its place (status left) this long, then the layout closes up without it. */
export const LEAVE_MS = 1700
/** A send to several members: one flight each, this far apart (one pacer item for the whole fan). */
export const FAN_MS = 80
/** The pacer: flights in the air at once, the least time between two starts, the queue's length. */
export const PACE = { air: 6, gapMs: 250, queue: 8 }
export const STATUSES = ['working', 'waiting', 'needs-permission', 'idle', 'starting', 'left', 'closed', 'unknown']

/** A pushed pick as a key: anything unknown reads as the default (it never becomes a URL as given). */
export const viewKeyOf = (k) => (VIEW_KEYS.includes(k) ? k : VIEW_KEYS[0])
const statusOf = (s) => (STATUSES.includes(s) ? s : 'unknown')
const isObj = (v) => v !== null && typeof v === 'object'
const isStr = (v) => typeof v === 'string' && v !== ''
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const starsOf = (m) => Math.max(0, Math.floor(num(m.stars) ?? 0))
const membersOf = (team) => (Array.isArray(team.members) ? team.members.filter((m) => isObj(m) && isStr(m.key) && isStr(m.name)) : [])

/** The items of the backend's newest sends, oldest first, one per seq. */
function sendItems(sends) {
  const items = isObj(sends) && Array.isArray(sends.items) ? sends.items.filter((i) => isObj(i) && num(i.seq) !== null) : []
  return [...new Map(items.map((i) => [i.seq, i])).values()].sort((a, b) => a.seq - b.seq)
}
/** Where the send cursor goes at a baseline: what the backend read up to, or the newest item. */
const sendsTop = (sends) => Math.max(0, num(sends?.upTo) ?? 0, ...sendItems(sends).map((i) => i.seq))

/**
 * The feed: apply(team, sends) -> { snap, events, overflow, baseline }. The first state after a baseline, and any state of
 * another team, renders and emits nothing: it only sets the cursors, so a page shown again, a reconnect or another team
 * never replays what happened meanwhile.
 */
export function createFeed() {
  let last = null
  let cursor = 0
  let need = true
  return {
    baseline() {
      need = true
    },
    apply(team, sends) {
      if (!isObj(team) || num(team.room) === null) {
        last = null
        need = true
        return { snap: null, events: [], overflow: false, baseline: true }
      }
      const next = {
        room: team.room,
        paused: team.paused === true,
        ended: team.ended === true,
        members: new Map(membersOf(team).map((m) => [m.key, { key: m.key, name: m.name, status: statusOf(m.status), stars: starsOf(m), row: m }])),
      }
      const prev = last
      last = next
      if (need || !prev || prev.room !== next.room) {
        need = false
        cursor = sendsTop(sends)
        return { snap: team, events: [], overflow: false, baseline: true }
      }
      const events = []
      for (const m of next.members.values()) if (!prev.members.has(m.key)) events.push({ type: 'arrive', key: m.key, name: m.name })
      // Sends newer than the cursor, oldest first, between two members of the team.
      // One who left since is still drawn on its way out, so its last message is told too.
      const known = (n) => next.members.has(n) || prev.members.has(n)
      for (const i of sendItems(sends).filter((s) => s.seq > cursor)) {
        const to = Array.isArray(i.to) ? [...new Set(i.to)].filter((n) => n !== i.from && known(n)) : []
        if (known(i.from) && to.length > 0) events.push({ type: 'send', seq: i.seq, from: i.from, to })
      }
      // The backend keeps the newest few: were any newer than the cursor dropped?
      const overflow = (num(sends?.lost) ?? 0) > cursor
      cursor = Math.max(cursor, sendsTop(sends))
      const both = [...next.members.values()].filter((m) => prev.members.has(m.key)).map((m) => [prev.members.get(m.key), m])
      for (const [p, m] of both) if (m.stars > p.stars) events.push({ type: 'star', key: m.key, name: m.name })
      // An ended team's crew is at rest and still drawn: its end says it all, so nobody leaves with it.
      if (!next.ended) {
        for (const [p, m] of both) if (m.status !== p.status) events.push({ type: 'status', key: m.key, name: m.name, from: p.status, to: m.status })
        for (const p of prev.members.values()) if (!next.members.has(p.key)) events.push({ type: 'leave', key: p.key, name: p.name, member: p.row })
        if (prev.paused !== next.paused) events.push({ type: 'team', what: next.paused ? 'pause' : 'resume' })
      } else if (!prev.ended) events.push({ type: 'team', what: 'end' })
      return { snap: team, events, overflow, baseline: false }
    },
  }
}

/**
 * The model a scene draws. crew: the lead first, then the members in hire order, with those leaving (status left) until the
 * shell drops them. leaving: Map key -> the member's last row. now: the wall clock, for how long each has been in the team.
 * An ended team: its last crew, every one idle.
 */
export function toModel(snap, leaving = new Map(), now = 0) {
  if (!isObj(snap)) return { title: '', state: 'live', crew: [] }
  const ended = snap.ended === true
  const rows = membersOf(snap).map((m) => ({ m, status: ended ? 'idle' : leaving.has(m.key) ? 'left' : statusOf(m.status) }))
  const seen = new Set(rows.map((r) => r.m.key))
  if (!ended) for (const [key, m] of leaving) if (!seen.has(key)) rows.push({ m, status: 'left' })
  const hired = (m) => num(m.hiredAt) ?? Infinity
  rows.sort((a, b) => (hired(a.m) === hired(b.m) ? 0 : hired(a.m) - hired(b.m)))
  // The lead's spot: the first coordinator in hire order. Any other keeps its ★ in a normal place; with none, the spot is empty.
  const first = rows.findIndex((r) => r.m.coordinator === true)
  if (first > 0) rows.unshift(...rows.splice(first, 1))
  return {
    title: isStr(snap.title) ? snap.title : '',
    state: ended ? 'ended' : snap.paused === true ? 'paused' : 'live',
    crew: rows.map(({ m, status }, i) => ({
      key: m.key,
      name: m.name,
      status,
      lead: i === 0 && first >= 0,
      coordinator: m.coordinator === true,
      stars: starsOf(m),
      ageMs: num(m.hiredAt) === null ? null : Math.max(0, now - m.hiredAt),
      terminal: num(m.terminal),
      runs: [m.model, m.effort].filter(isStr).join(', '),
    })),
  }
}

/**
 * The pacer: flights and stars start one at a time, at most PACE.air in the air, a start every PACE.gapMs or more, at most
 * PACE.queue waiting; one more drops the oldest waiting and counts it. take() gives the item that may start now (or null),
 * wait() the ms until one may, clear() drops everything (another view).
 */
export function createPacer({ now, air = PACE.air, gapMs = PACE.gapMs, queue = PACE.queue }) {
  let waiting = []
  let flying = []
  let lastStart = -Infinity
  let dropped = 0
  const purge = () => {
    const t = now()
    flying = flying.filter((end) => end > t)
  }
  return {
    push(item, durMs = FLIGHT_MS) {
      waiting.push({ item, durMs })
      while (waiting.length > queue) {
        waiting.shift()
        dropped++
      }
    },
    take() {
      purge()
      const t = now()
      if (waiting.length === 0 || flying.length >= air || t - lastStart < gapMs) return null
      const { item, durMs } = waiting.shift()
      flying.push(t + durMs)
      lastStart = t
      return item
    },
    wait() {
      purge()
      if (waiting.length === 0) return null
      const t = now()
      const slot = flying.length >= air ? Math.min(...flying) - t : 0
      return Math.max(0, slot, lastStart + gapMs - t)
    },
    clear() {
      waiting = []
      flying = []
    },
    get dropped() {
      return dropped
    },
    resetDropped() {
      dropped = 0
    },
  }
}

/** A send's flight time: the fan's last flight starts FAN_MS * (n - 1) after the first. */
export const sendDuration = (n) => FLIGHT_MS + FAN_MS * Math.max(0, n - 1)
