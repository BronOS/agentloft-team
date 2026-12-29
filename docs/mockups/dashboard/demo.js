// The demo's agentloft: rooms, agents and a store of its own, made up, under the plugin's real backend part and page. What the page
// shows here is what it shows in the app. For a picture: `#view=metro&members=8&still` (no script), `&scheme=light`.

import { dashboard } from '../../../backend/dashboard.js'
import { createShell } from '../../../views/dashboard/shell.js'
import * as atc from '../../../views/dashboard/scenes/atc.js'
import * as garden from '../../../views/dashboard/scenes/garden.js'
import * as metro from '../../../views/dashboard/scenes/metro.js'
import * as ship from '../../../views/dashboard/scenes/ship.js'
import * as tank from '../../../views/dashboard/scenes/tank.js'

const scenes = { atc, metro, ship, tank, garden }
const asked = new URLSearchParams(location.hash.slice(1))
const NAMES = ['dev-tara', 'dev-milo', 'qa-ines', 'design-kai', 'review-ash', 'dev-noor', 'docs-eli', 'sec-rui', 'dev-yuki', 'qa-omar']
const $ = (s) => document.querySelector(s)
const any = (list) => list[Math.floor(Math.random() * list.length)]

// ---- the made-up project ----
let room, record, log, agents, next, watching, tellPages
let shown = true
const old = { room: 1, project: 'p', title: 'Webhook retries', started: Date.now() - 9e6, ended: Date.now() - 6e6, members: Object.fromEntries(['lead', 'dev-tara', 'qa-ines'].map((n, i) => [n, { terminal: 90 + i, coordinator: i === 0, model: 'opus', effort: 'high', at: Date.now() - 9e6 + i * 6e5 }])), stars: [{ name: 'qa-ines' }], marks: [] }
const said = (text) => ($('.said').textContent = text)

const dash = dashboard({
  now: () => Date.now(),
  after: (ms, run) => {
    const t = setTimeout(run, ms)
    return () => clearTimeout(t)
  },
  teams: async () => structuredClone([record, old]),
  rooms: async () => structuredClone([room, { id: 1, paused: false, ended: true, members: [] }]),
  log: async (id, after = -1) => ({ messages: id === room.id ? log.filter((m) => m.seq > after) : [], more: false }),
  watchAgents: async (_project, handler) => {
    watching = handler
    handler(agents)
    return () => (watching = null)
  },
  reveal: async (terminal) => {
    tabShown?.(terminal)
    said(`agentloft would now show the tab of ${room.members.find((m) => m.terminal === terminal).name}.`)
  },
  pick: { get: async () => asked.get('view') ?? localStorage.getItem('team-demo'), set: async (key) => localStorage.setItem('team-demo', key) },
  refusal: (text) => new Error(text),
  warn: (text) => console.warn(text),
})

function hire(name, ago = 0, status = 'starting') {
  if (record.members[name]) return
  const terminal = ++next
  room.members.push({ name, terminal, coordinator: name === 'lead' })
  const model = any(['opus', 'sonnet'])
  record.members[name] = { terminal, coordinator: name === 'lead', model, effort: 'high', at: Date.now() - ago }
  agents = [...agents, { terminal, status, model, effort: 'high' }]
  dash.changed()
  watching?.(agents)
}
const crew = () => room.members.filter((m) => m.name !== 'lead')
const statusOf = (m) => agents.find((a) => a.terminal === m.terminal).status
function become(m, status) {
  if (!m) return
  agents = agents.map((a) => (a.terminal === m.terminal ? { ...a, status } : a))
  watching?.(agents)
}
const say = (from, to) => log.push({ seq: log.length, from: { kind: 'member', name: from }, to, text: 'never told' })
function star(m) {
  if (!m) return
  record.stars.push({ name: m.name })
  dash.changed()
}
function begin(members) {
  next = 10
  room = { id: (room?.id ?? 1) + 1, title: 'Checkout v2', paused: false, ended: false, members: [] }
  record = { room: room.id, project: 'p', title: 'Checkout v2', started: Date.now() - 47 * 6e4, members: {}, stars: [], marks: [] }
  log = [{ seq: 0, from: { kind: 'system' }, to: { kind: 'all' } }]
  agents = []
  const states = ['busy', 'busy', 'waiting', 'needsYou', 'busy', 'starting', 'busy', 'exited', 'waiting', 'busy']
  hire('lead', 47 * 6e4, 'busy')
  for (let i = 0; i < members; i++) hire(NAMES[i], (44 - i * 4) * 6e4, states[i])
  for (const [i, n] of [[0, 1], [2, 2]]) for (let k = 0; k < n; k++) star(crew()[i])
}

// ---- what a person or the script does ----
const acts = {
  hire: () => {
    const name = NAMES.find((n) => !record.members[n])
    if (!name) return said('Every made-up name is used: a name stays one member’s for the team’s whole life. Start again for more.')
    hire(name)
    setTimeout(() => become(room.members.find((m) => m.name === name), 'busy'), 2500)
  },
  message: () => {
    const [from, to] = [...room.members].sort(() => Math.random() - 0.5)
    if (to) say(from.name, { kind: 'member', name: to.name })
  },
  all: () => say('lead', { kind: 'all' }),
  needs: () => become(any(crew().filter((m) => statusOf(m) === 'busy')), 'needsYou'),
  answer: () => become(crew().find((m) => statusOf(m) === 'needsYou'), 'busy'),
  star: () => star(any(crew())),
  exit: () => become(any(crew()), 'exited'),
  fire: () => {
    const m = crew().at(-1)
    if (!m) return
    room.members = room.members.filter((x) => x !== m)
    record.members[m.name].gone = Date.now()
    dash.changed()
  },
  pause: () => (room.paused = !room.paused && !room.ended),
  end: () => {
    Object.assign(room, { ended: true, paused: false, members: [] })
    record.ended = Date.now()
    dash.changed()
  },
  again: () => {
    begin(Number($('#count').value))
    dash.changed()
  },
  play: () => $('[data-do=play]').setAttribute('aria-pressed', String(!playing())),
  hide: () => {
    shown = !shown
    $('[data-do=hide]').setAttribute('aria-pressed', String(!shown))
    tellPages()
  },
  scheme: () => (document.documentElement.dataset.scheme = document.documentElement.dataset.scheme === 'dark' ? 'light' : 'dark'),
}
const playing = () => $('[data-do=play]').getAttribute('aria-pressed') === 'true'
let beat = 0
function play() {
  if (!playing() || !shown) return
  beat++
  if (room.ended) {
    if (beat % 8 === 0) acts.again()
    return
  }
  if (room.paused) {
    if (beat % 4 === 0) acts.pause()
    return
  }
  for (const m of crew()) if (statusOf(m) === 'waiting' && Math.random() < 0.4) become(m, 'busy')
  if (beat % 2) acts.message()
  else become(any(crew().filter((m) => statusOf(m) === 'busy')), 'waiting')
  if (beat % 5 === 0) acts.needs()
  if (beat % 5 === 3) acts.answer()
  if (beat % 9 === 0) acts.star()
  if (beat % 11 === 0) acts.all()
  if (beat % 13 === 0) (crew().length < 7 ? acts.hire : acts.fire)()
  if (beat % 17 === 0) acts.fire()
  if (beat % 29 === 0) acts.pause()
  if (beat % 60 === 0) acts.end()
}

// ---- the page ----
let hear, tabShown
const page = () => ({ instance: 'demo', shown, from: { principal: { kind: 'owner' }, project: 'p', client: 'demo' }, post: async (m) => hear(structuredClone(m)) })
tellPages = () => dash.pages([page()])
if (asked.get('scheme')) document.documentElement.dataset.scheme = asked.get('scheme')
if (asked.has('members')) $('#count').value = asked.get('members')
if (asked.has('still')) acts.play()
begin(Number($('#count').value))
createShell({
  document,
  view: { post: (m) => dash.message(m, page()), request: (m) => dash.message(m, page()), onMessage: (f) => (hear = f), onReconnect() {}, onShownTab: (f) => (tabShown = f) },
  load: async (key) => scenes[key],
  clock: {
    now: () => performance.now(), wall: () => Date.now(),
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
    setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t),
  },
  matchMedia: (q) => matchMedia(q),
  ResizeObserver,
}).start()
if (asked.has('shown')) tabShown(room.members.find((m) => m.name === asked.get('shown'))?.terminal ?? null)
tellPages()
$('.demo-bar').addEventListener('click', (e) => {
  const act = acts[e.target.dataset?.do]
  if (!act) return
  said('')
  act()
})
setInterval(play, 1500)
