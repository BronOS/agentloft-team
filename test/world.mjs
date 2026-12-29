// A small agentloft for the command's tests: rooms, agents, a store and an export folder, as `backend/team.js` asks for
// them. It refuses what the daemon refuses, where a test rests on it.

import { run } from '../backend/team.js'

/** A value as the daemon's store gives it back: an object's keys in alphabetical order. */
const sorted = (v) => JSON.parse(JSON.stringify(v), (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x))

export function world() {
  const w = {
    at: Date.UTC(2026, 11, 29, 12, 0), rooms: [], teams: new Map(), kickoffs: new Map(), typed: [], typedIn: [], opened: [], told: [], files: new Map(),
    folder: '/exports', outcome: { outcome: 'delivered' }, deliver: 'sent', docs: {}, log: [], failWrite: null, shown: [],
    agents: [{ terminal: 1, agent: 'claude', model: 'opus', isolated: false, status: 'busy' }],
  }
  let next = 10
  let last = Promise.resolve()
  const room = (id) => w.rooms.find((r) => r.id === id)
  const host = {
    now: () => (w.at += 1000),
    alone: (work) => {
      const mine = last.then(work)
      last = mine.catch(() => {})
      return mine
    },
    rooms: async () => structuredClone(w.rooms),
    create: async (_project, title) => {
      w.rooms.push({ id: next, title, ended: false, paused: false, members: [] })
      return next++
    },
    show: async (project) => void w.shown.push(project),
    invite: async (_id, name) => {
      if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error('a member’s name is lowercase letters')
      return `aloft room join ${name}-code`
    },
    newer: true,
    remove: async (id, name) => {
      const m = room(id).members.find((x) => x.name === name)
      if (!m.opened) throw new Error('that member joined by itself: the person takes it out')
      room(id).members = room(id).members.filter((x) => x !== m)
      return !w.typedIn.includes(m.terminal)
    },
    hire: async (id, { name, coordinator, agent, cwd, mode }) => {
      w.opened.push({ name, cwd, mode })
      const terminal = next++
      room(id).members.push({ name, coordinator, terminal, unread: 0, opened: true })
      w.agents.push({ terminal, agent, isolated: false, status: 'waiting' })
      return terminal
    },
    send: async (terminal, text) => {
      if (w.failSend) throw new Error('the backend was stopped')
      return `send-${w.typed.push({ terminal, text })}`
    },
    outcome: async () => w.outcome,
    tell: async (_id, name, text) => (w.told.push([name, text]), w.deliver),
    end: async (id) => Object.assign(room(id), { ended: true, members: [] }),
    drop: async (id) => void (w.rooms = w.rooms.filter((r) => r.id !== id)),
    log: async (_id, after) => {
      const rest = w.log.filter((m) => m.seq > after)
      return { messages: rest.slice(0, 100), more: rest.length > 100 }
    },
    docs: async () => Object.keys(w.docs).map((path) => ({ path })),
    doc: async (_id, path) => w.docs[path],
    kinds: async () => [{ id: 'claude', label: 'Claude Code', state: 'ready' }, { id: 'codex', label: 'Codex', state: 'notSignedIn' }],
    agents: async () => w.agents,
    folder: async () => w.folder,
    exists: async (name) => {
      // The daemon answers a name in a folder that is not there with an error, not with “no”.
      if (name.includes('/')) throw new Error('no such file or folder')
      return [...w.files.keys()].some((p) => p.startsWith(`${name}/`))
    },
    write: async (path, text) => {
      if (w.failWrite?.(path)) throw new Error('no space left')
      // As a Mac's disk and the daemon's fence: names differ by more than case, a file is no folder, some names are never written.
      const low = path.toLowerCase()
      for (const p of [...w.files.keys()].map((k) => k.toLowerCase())) {
        if (p === low || low.startsWith(`${p}/`) || p.startsWith(`${low}/`)) throw new Error('exists')
      }
      if (/\/\.(git|claude)(\/|$)/.test(low)) throw new Error('denied')
      w.files.set(path, text)
    },
    teams: {
      all: async () => structuredClone([...w.teams.values()]),
      save: async (t) => void w.teams.set(t.room, sorted(t)),
      forget: async (id) => (w.kickoffs.delete(id), w.teams.delete(id)),
    },
    kickoffs: {
      of: async (id) => ({ ...w.kickoffs.get(id) }),
      save: async (id, name, text) => void w.kickoffs.set(id, { ...w.kickoffs.get(id), [name]: text }),
    },
  }
  w.host = host
  w.as = (terminal, argv, { stdin, from, signal } = {}) =>
    run(host, { argv, stdin: stdin === undefined ? null : typeof stdin === 'string' ? new TextEncoder().encode(stdin) : stdin, signal, from: from ?? { principal: { kind: 'agent', terminal }, project: 'p' } })
  w.lead = async (...argv) => w.as(1, argv)
  /** A team with its lead joined. */
  w.begin = async () => {
    const r = await w.lead('start', 'Webhook retries')
    if (r.code) throw new Error(r.stdout)
    w.rooms.at(-1).members.push({ name: 'lead', coordinator: true, terminal: 1, unread: 0 })
  }
  w.hire = (name, kickoff = 'Do it.', ...more) => w.as(1, ['hire', name, '--agent', 'claude', ...more], { stdin: kickoff })
  w.team = () => [...w.teams.values()].at(-1)
  w.tab = (name) => w.rooms.at(-1).members.find((m) => m.name === name).terminal
  return w
}
