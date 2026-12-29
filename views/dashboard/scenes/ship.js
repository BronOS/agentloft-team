// The Starship view: the team is the crew of a ship. Each member stands at a console on the crew deck, the lead at the
// helm on the bridge; the ship flies while people work (stars go by, the flame grows with how many are working), coasts
// to a stop when paused and docks when the team ends. A room message is an envelope flying between two heads.
//
// Two layers: the art is drawn in the mock-up's units (250 tall) and scaled to the root, so it keeps its look at every
// panel size; the labels, badges and flights are drawn in screen pixels on top, so text never shrinks under
// its size (names 11 px, words 10 px) and a badge stays 16 px. The label boxes are slots(), pure, so the overlap rule is
// known without a layout. Too little room per member: the compact roster beside a smaller ship.
//
// Motion is cheap: CSS for the figures (only the states that need the person move fast), one shared rAF loop at 30 fps
// only while an envelope is in the air, and the stars as three layers slid by the Web Animations API, whose speed eases
// with a short interval only while it changes. Reduced motion: no CSS animation (the stylesheet), no WAAPI, no rAF,
// no interval; an event is a 3 s outline on sender and receiver.
import * as C from './common.js'

// The art's units, from the mock-up: the viewBox starts at VB_X, is BASE_W wide (more when the root is wider) and H
// tall; the crew deck runs DECK units from X0, the bridge's helm is at LEAD_X (plus the extra width E).
const VB_X = -90
const H = 250
const BASE_W = 1290
const FLOOR = 186
const ZZ_MIN_PX = 9 // no letter under 9 screen px
const X0 = 150
const DECK = 790
const LEAD_X = 1062
const ANTENNA_X = 1010
/** The lead's label: at most this wide, and never into the last crew label (the gap is 224 units). */
const LEAD_PX = 130
const LEAD_GAP_U = 224
const FLIGHT_MS = 1400
const OUTLINE_MS = 3000
const GOT_MS = 520
const STARPOP_MS = 1700
const FRAME_MS = 33
/** Star layers [count, radius, seconds per screen at rate 1]: fewer and slower than the mock-up's. */
const STARS = [[30, 0.8, 150], [20, 1.2, 75], [12, 1.7, 36]]
const LEAD_SUIT = '#c0caf5'

/** The art's scale and offsets for a scene of sw x h px: the mock-up's meet fit, extra width widening the ship. */
function scaleFor(sw, h) {
  const s = Math.min(sw / BASE_W, h / H)
  const E = Math.max(0, sw / s - BASE_W)
  return { s, E, sw, ox: (sw - (BASE_W + E) * s) / 2, oy: (h - H * s) / 2 }
}

/**
 * Everything the layout needs for n members (the lead first when lead) in a width x height root: the mode (full,
 * two, roster), the art's scale, each member's label box (cells, in crew order) and its station's x in units.
 */
/** The widest state as one line ("⚠ needs you") or two ("you" under it), with its plate's padding. fit's rule
 *  counts the slot, not the words: a cell narrower than one line gets two, narrower than two lines the roster, so
 *  neighbouring plates never run into each other. */
/** A 10-character name on its plate: the mock-up shows names whole, so a cell narrower than this takes the roster.
 *  Its marks are not reserved: a star count may still cut a long name beside it, since
 *  reserving them would send the mock-up's own scene (10 crew at 1290 px) to the roster. */
const NAME_PX = C.textWidth('x'.repeat(10), C.PX.name) + 6
function linePx(two) {
  const words = ['working', 'waiting', 'needs-permission', 'idle', 'starting', 'closed', 'left', 'unknown'].map((s) => C.state(s))
  const lines = (st) => {
    if (!two || !st.word.includes(' ')) return [st.icon + ' ' + st.word]
    const [a, ...rest] = st.word.split(' ')
    return [st.icon + ' ' + a, rest.join(' ')] // as C.label splits it
  }
  return Math.max(...words.flatMap((st) => lines(st).map((t) => C.textWidth(t, C.PX.word)))) + 6
}

export function geometry(n, width, height, lead = true) {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const crewN = Math.max(1, lead ? n - 1 : n)
  let a = scaleFor(w, h)
  const f = C.fit({ kind: 'column', n: crewN, width: (DECK + a.E) * a.s, height: h })
  const leadW = Math.min(LEAD_PX, LEAD_GAP_U * a.s)
  const narrowest = Math.min(((DECK + a.E) * a.s) / crewN - 1, lead && n > 0 ? leadW : Infinity)
  if (f.mode === 'roster' || narrowest < Math.max(linePx(true), NAME_PX)) {
    const rows = Math.max(1, Math.floor(h / C.ROSTER.rowPx))
    const cols = Math.max(1, Math.min(Math.ceil(n / rows), Math.floor((w * 0.6) / C.ROSTER.colPx)))
    a = scaleFor(Math.max(1, w - cols * C.ROSTER.colPx), h)
    const cells = Array.from({ length: n }, (_, i) => ({ x: Math.floor(i / rows) * C.ROSTER.colPx, y: (i % rows) * C.ROSTER.rowPx, w: C.ROSTER.colPx, h: C.ROSTER.rowPx }))
    return { ...a, h, mode: 'roster', cols, rows, two: false, cells, xu: stationsU(n, lead, crewN, a.E) }
  }
  const slotU = (DECK + a.E) / crewN
  const two = f.mode === 'two' || narrowest < linePx(false)
  const px = (xu) => a.ox + (xu - VB_X) * a.s
  const py = (yu) => a.oy + yu * a.s
  const base = Math.min(py(190) + 10, py(H) - (two ? 26 : 15))
  const top = base - (C.PX.name + 1)
  const cellH = two ? 38 : 26
  const cells = []
  if (lead && n > 0) {
    cells.push({ x: px(LEAD_X + a.E - 4) - leadW / 2, y: top, w: leadW, h: cellH })
  }
  for (let i = 0; cells.length < n; i++) cells.push({ x: px(X0 + 6 + slotU * i), y: top, w: slotU * a.s - 1, h: cellH }) // a 1 px gap: float sums never touch
  return { ...a, h, mode: two ? 'two' : f.mode, cols: 0, rows: 0, two, base, cells, xu: stationsU(n, lead, crewN, a.E) }
}
/** Each station's x in art units: the lead at the helm, the crew spread over the deck. */
function stationsU(n, lead, crewN, E) {
  const slotU = (DECK + E) / crewN
  const out = []
  if (lead && n > 0) out.push(LEAD_X + E)
  for (let i = 0; out.length < n; i++) out.push(X0 + slotU * (i + 0.5) + 10)
  return out
}

/** The label boxes for n members (the lead first) in a width x height root, in px: the contract's overlap rule. */
export function slots(n, width, height) {
  return geometry(n, width, height, true).cells.map((c) => ({ ...c }))
}

/** A small seeded generator, so the stars sit in the same places on every rebuild (screenshots compare). */
function seeded(seed) {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}
function shade(hex) {
  const n = parseInt(hex.slice(1), 16)
  const f = (v) => Math.max(0, Math.round(v * 0.72))
  return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')'
}

export function createView(viewRoot, api) {
  const svg = (tag, attrs, parent) => api.svg(tag, attrs, parent)
  let model = null
  let size = { w: 800, h: 233 }
  let g = null // the current geometry
  let running = false
  let clipSeq = 0
  // The drawing: the top svg, its layers, the roster, and per member key a station (art) and a tag (px).
  let top = null
  let rosterEl = null
  let art = null
  let stationsG = null
  let tagsG = null
  let fxG = null
  let flame = null
  let shipName = null
  let starLayers = []
  const stations = new Map()
  const tags = new Map()
  // Running things, all stopped by stopAll().
  const timers = new Set()
  let raf = 0
  let lastFrame = 0
  const flights = []
  let anims = []
  let rate = 0
  let ramp = 0

  const reduced = () => !!api.reduced()
  const live = () => !!model && model.state === 'live'
  const later = (f, ms) => {
    const t = setTimeout(() => { timers.delete(t); f() }, ms)
    timers.add(t)
  }
  const px = (xu) => g.ox + (xu - VB_X) * g.s
  const py = (yu) => g.oy + yu * g.s
  const working = () => (model ? model.crew.filter((m) => m.status === 'working').length : 0)
  const hasLead = (m) => !!(m && m.crew.length && m.crew[0].lead)
  const indexOf = (key) => (model ? model.crew.findIndex((m) => m.key === key) : -1)

  function stopAll() {
    for (const t of timers) clearTimeout(t)
    timers.clear()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    if (ramp) clearInterval(ramp)
    ramp = 0
    for (const f of flights) for (const el of f.els) el.remove()
    flights.length = 0
    if (fxG) for (const c of [...fxG.children]) c.remove()
    for (const a of anims) a.pause()
  }
  function dropStars() {
    for (const a of anims) a.cancel()
    anims = []
  }

  // ---- the art: drawn once per build or size; members are synced into it ----
  function draw() {
    stopAll()
    dropStars()
    stations.clear()
    tags.clear()
    // the roster box stays through a redraw (a resize, a mode change of the scene): its rows are kept by key, so a
    // focused row keeps the keyboard; everything else is drawn again
    const keep = rosterEl
    for (const c of [...viewRoot.children]) if (c !== keep) c.remove()
    top = rosterEl = null
    g = model ? geometry(model.crew.length, size.w, size.h, hasLead(model)) : null
    if (keep && !(g && g.mode === 'roster')) keep.remove()
    if (!model) return
    if (g.mode === 'roster') rosterEl = C.roster(viewRoot, model.crew, { cols: g.cols, rows: g.rows }, keep)
    top = svg('svg', { class: 'ship-svg', width: g.sw, height: g.h, 'aria-label': 'Starship: ' + model.crew.length + ' aboard' }, viewRoot)
    top.classList.toggle('tiny', g.s < 0.8)
    top.classList.toggle('stopped', !running) // a redraw while hidden (a resize, a rebuild) stays stopped
    const W = BASE_W + g.E
    const defs = svg('defs', {}, top)
    const bg = svg('linearGradient', { id: 'ship-beam', x1: 0, x2: 0, y1: 0, y2: 1 }, defs)
    svg('stop', { offset: '0', 'stop-color': '#7dcfff', 'stop-opacity': '0' }, bg)
    svg('stop', { offset: '.5', 'stop-color': '#7dcfff', 'stop-opacity': '.8' }, bg)
    svg('stop', { offset: '1', 'stop-color': '#7dcfff', 'stop-opacity': '.2' }, bg)
    const fg = svg('radialGradient', { id: 'ship-flame', cx: '1', cy: '.5', r: '1' }, defs)
    svg('stop', { offset: '0', 'stop-color': '#fff3c4' }, fg)
    svg('stop', { offset: '.35', 'stop-color': '#ffb347' }, fg)
    svg('stop', { offset: '1', 'stop-color': '#ff5e3a', 'stop-opacity': '0' }, fg)

    const scaled = 'translate(' + (g.ox - VB_X * g.s) + ' ' + g.oy + ') scale(' + g.s + ')'
    // Stars: three layers, each two screens wide (so the slide loops), clipped to the scene by the svg itself.
    const sky = svg('g', { class: 'ship-sky', transform: scaled }, top)
    const rnd = seeded(7)
    starLayers = STARS.map(([count, r, secs]) => {
      const layer = svg('g', { class: 'ship-stars' }, sky)
      for (let i = 0; i < count; i++) {
        const x = VB_X + rnd() * W
        const y = rnd() * H
        const o = (0.35 + rnd() * 0.6).toFixed(2)
        for (const dx of [0, W]) svg('circle', { class: 'ship-star', cx: (x + dx).toFixed(1), cy: y.toFixed(1), r, opacity: o }, layer)
      }
      return { layer, secs, W }
    })

    art = svg('g', { class: 'ship-art', transform: scaled }, top)
    const E = g.E
    const dock = svg('g', { class: 'ship-dock' }, art)
    svg('rect', { x: 200, y: 236, width: 840 + E, height: 14, rx: 3 }, dock)
    for (let x = 230; x < 1040 + E; x += 120) svg('rect', { x, y: 226, width: 10, height: 12 }, dock)
    // A steady flame: its length follows the crew at work (a transition), it does not flicker.
    flame = svg('g', { class: 'ship-flame' }, svg('g', { transform: 'translate(28,138)' }, art))
    svg('path', { d: 'M 0 -34 Q -50 -26 -100 0 Q -50 26 0 34 Z', fill: 'url(#ship-flame)' }, flame)
    svg('path', { d: 'M 0 -16 Q -24 -10 -46 0 Q -24 10 0 16 Z', fill: '#fff3c4', opacity: 0.85 }, flame)
    svg('rect', { class: 'ship-nozzle', x: 22, y: 92, width: 36, height: 92, rx: 6 }, art)
    svg('path', { class: 'ship-hull', d: 'M 74 42 L ' + (990 + E) + ' 42 Q ' + (1110 + E) + ' 42 ' + (1180 + E) + ' 137 Q ' + (1110 + E) + ' 234 ' + (990 + E) + ' 234 L 74 234 Q 54 234 54 214 L 54 62 Q 54 42 74 42 Z' }, art)
    for (let x = 90; x < 980 + E; x += 44) svg('line', { class: 'ship-rib', x1: x, y1: 194, x2: x, y2: 232 }, art)
    const tag = 9 / g.s // the small plate texts: 9 screen px
    shipName = svg('text', { class: 'ship-name ship-tag', x: 120, y: 55, 'font-size': tag.toFixed(2) }, art)
    svg('rect', { class: 'ship-interior', x: 110, y: 62, width: 860 + E, height: 126, rx: 8 }, art)
    svg('path', { class: 'ship-interior', d: 'M ' + (990 + E) + ' 62 L ' + (1060 + E) + ' 62 Q ' + (1120 + E) + ' 70 ' + (1158 + E) + ' 137 L ' + (1150 + E) + ' 188 L ' + (990 + E) + ' 188 Z' }, art)
    svg('path', { class: 'ship-window', d: 'M ' + (1088 + E) + ' 72 Q ' + (1135 + E) + ' 98 ' + (1152 + E) + ' 138' }, art)
    svg('line', { class: 'ship-floor', x1: 112, y1: FLOOR + 1, x2: 968 + E, y2: FLOOR + 1 }, art)
    svg('line', { class: 'ship-floor', x1: 992 + E, y1: FLOOR + 1, x2: 1150 + E, y2: FLOOR + 1 }, art)
    svg('text', { class: 'ship-bridge ship-tag', x: 1062 + E, y: 78, 'font-size': tag.toFixed(2) }, art).textContent = 'BRIDGE'
    const ant = svg('g', { class: 'ship-antenna', transform: 'translate(' + E + ',0)' }, art)
    svg('path', { class: 'ship-mast', d: 'M ' + ANTENNA_X + ' 42 L ' + ANTENNA_X + ' 16 M 998 10 Q ' + ANTENNA_X + ' 22 1022 10' }, ant)
    svg('circle', { class: 'ship-beacon', cx: ANTENNA_X, cy: 8, r: 5 }, ant)
    stationsG = svg('g', { class: 'ship-stations' }, art)
    tagsG = svg('g', { class: 'ship-tags' }, top)
    fxG = svg('g', { class: 'ship-fx' }, top)
    sync()
  }

  // ---- one member's station (art units): console, screen, figure, beam, z z z ----
  function station(m) {
    const st = svg('g', { class: 'station' }, stationsG)
    svg('rect', { class: 'console', x: -2, y: 140, width: 36, height: 46, rx: 3 }, st)
    svg('rect', { class: 'lamp', x: 12, y: 134, width: 8, height: 6, rx: 2 }, st)
    svg('rect', { class: 'screen', x: 2, y: 146, width: 28, height: 18, rx: 2 }, st)
    const clip = 'ship-clip-' + ++clipSeq
    svg('rect', { x: 2, y: 146, width: 28, height: 18 }, svg('clipPath', { id: clip }, st))
    const lines = svg('g', { class: 'lines' }, svg('g', { 'clip-path': 'url(#' + clip + ')' }, st))
    const rnd = seeded(clipSeq * 97 + 13)
    for (let i = 0; i < 8; i++) svg('rect', { x: 5, y: 148 + i * 6, width: 6 + Math.floor(rnd() * 18), height: 2, rx: 1 }, lines)
    // The figure, feet on the floor, facing its console.
    const suit = m.lead ? LEAD_SUIT : C.hue(model, m.key) // distinct for up to ten crew, kept while the member is in
    const fig = svg('g', { class: 'fig', transform: 'translate(-22,' + FLOOR + ')' }, st)
    svg('rect', { class: 'suit', x: -7, y: -38, width: 5, height: 14, rx: 2, fill: shade(suit) }, fig)
    svg('rect', { class: 'boot', x: -6, y: -4, width: 6, height: 4, rx: 1 }, fig)
    svg('rect', { class: 'boot', x: 2, y: -4, width: 6, height: 4, rx: 1 }, fig)
    svg('rect', { class: 'suit', x: -5, y: -20, width: 5, height: 17, fill: shade(suit) }, fig)
    svg('rect', { class: 'suit', x: 2, y: -20, width: 5, height: 17, fill: shade(suit) }, fig)
    svg('rect', { class: 'suit', x: -8, y: -42, width: 17, height: 24, rx: 6, fill: suit }, fig)
    if (m.lead) svg('rect', { x: -8, y: -36, width: 17, height: 3, fill: '#e0af68' }, fig) // the lead's stripe
    const head = svg('g', { class: 'head' }, fig)
    svg('circle', { class: 'helmet', cx: 0, cy: -51, r: 9 }, head)
    svg('rect', { class: 'visor', x: 1, y: -55, width: 7, height: 6, rx: 2 }, head)
    svg('rect', { class: 'suit arm-f', x: 1, y: -38, width: 17, height: 5, rx: 2.5, fill: suit }, fig)
    // Idle: a still "z z z" (an idle member does not move).
    // its 11 px letters sit in the scaled art: grown back to at least 9 screen px when the ship is drawn small
    const zk = Math.max(1, ZZ_MIN_PX / (11 * g.s))
    const zz = svg('g', { class: 'zz', transform: 'translate(-14,' + (FLOOR - 70) + ') scale(' + (Math.ceil(zk * 1000) / 1000) + ')' }, st)
    for (let i = 0; i < 3; i++) svg('text', { x: i * 6, y: -i * 9, opacity: (0.9 - i * 0.25).toFixed(2) }, zz).textContent = 'z'
    svg('rect', { class: 'beam', x: -38, y: 64, width: 32, height: 124, rx: 6 }, st)
    st._lead = !!m.lead
    return st
  }

  // ---- members: stations, badges and labels kept in step with the model ----
  function sync() {
    if (!model || !top) return
    const want = geometry(model.crew.length, size.w, size.h, hasLead(model))
    if (want.mode !== g.mode || want.cols !== g.cols || want.rows !== g.rows) return draw()
    g = want
    if (rosterEl) {
      // the current box goes in: its rows are updated in place, kept by key (a focused row keeps the keyboard)
      const next = C.roster(viewRoot, model.crew, { cols: g.cols, rows: g.rows }, rosterEl)
      if (next !== rosterEl) { viewRoot.insertBefore(next, rosterEl); rosterEl.remove(); rosterEl = next }
    }
    const keys = new Set(model.crew.map((m) => m.key))
    for (const [k, el] of stations) if (!keys.has(k)) { el.remove(); stations.delete(k) }
    for (const [k, el] of tags) if (!keys.has(k)) { el.remove(); tags.delete(k) }
    model.crew.forEach((m, i) => {
      let st = stations.get(m.key)
      if (st && st._lead !== !!m.lead) { st.remove(); st = null }
      if (!st) { st = station(m); stations.set(m.key, st) }
      st.setAttribute('data-hit', m.key) // a click on the figure or its console shows the member's tab (the shell's listener)
      st.setAttribute('class', 'station st-' + m.status + (st.classList.contains('got') ? ' got' : ''))
      st.style.transform = 'translateX(' + g.xu[i].toFixed(2) + 'px)'
      let t = tags.get(m.key)
      if (!t) { t = svg('g', { class: 'crew-tag' }, tagsG); tags.set(m.key, t) }
      drawTag(t, m, i)
    })
    shipName.textContent = C.ellipsize(('TSS ' + model.title).toUpperCase(), (DECK - 20) * g.s, 9)
    top.classList.toggle('paused', model.state === 'paused')
    top.classList.toggle('ended', model.state === 'ended')
    flame.style.transform = 'scaleX(' + (live() ? 0.35 + Math.min(working(), 6) * 0.16 : 0).toFixed(3) + ')'
    speed()
  }

  /** A member's tag in px: the state badge over its head and, unless the roster shows it, its label in its cell. */
  function drawTag(t, m, i) {
    C.clear(t)
    for (const a of ['data-member', 'data-shape', 'x', 'y', 'width', 'height']) t.removeAttribute(a)
    const x = px(g.xu[i])
    t.style.transform = 'translate(' + x.toFixed(2) + 'px, 0px)'
    const badge = svg('g', { class: 'badge', transform: 'translate(' + (-22 * g.s).toFixed(2) + ' ' + py(FLOOR - 82).toFixed(2) + ')' }, t)
    C.badgeShape(svg('g', { class: 'badge-in' }, svg('g', { class: 'badge-bob' }, badge)), m.status, 8)
    if (g.mode === 'roster') {
      t.setAttribute('class', 'crew-tag ls-' + m.status)
      return
    }
    t.setAttribute('class', 'crew-tag')
    C.place(C.mark(t, m), g.cells[i])
    C.label(svg('g', {}, t), m, { x: (-4 * g.s), y: g.base, maxPx: g.cells[i].w, two: g.two })
  }

  // ---- the stars' speed: the more at work, the faster; paused or ended coast to a stop ----
  function speed() {
    if (!running || reduced() || !top) return
    if (!anims.length) {
      for (const l of starLayers) {
        if (typeof l.layer.animate !== 'function') continue
        anims.push(l.layer.animate([{ transform: 'translateX(0px)' }, { transform: 'translateX(' + -l.W + 'px)' }], { duration: l.secs * 1000, iterations: Infinity }))
      }
      for (const a of anims) a.playbackRate = rate
    }
    if (!anims.length) return
    const target = live() ? 0.2 + Math.min(working(), 6) * 0.4 : 0
    if (rate > 0 || target > 0) for (const a of anims) if (a.playState !== 'running') a.play()
    if (ramp || Math.abs(target - rate) < 0.01) { if (!ramp) settle(target); return }
    ramp = setInterval(() => {
      const goal = live() ? 0.2 + Math.min(working(), 6) * 0.4 : 0
      rate += (goal - rate) * 0.15
      if (Math.abs(goal - rate) < 0.01) { clearInterval(ramp); ramp = 0; settle(goal) } else for (const a of anims) a.playbackRate = rate
    }, 100)
  }
  function settle(target) {
    rate = target
    for (const a of anims) {
      a.playbackRate = Math.max(rate, 0.0001)
      if (rate === 0) a.pause() // a stopped ship runs nothing
    }
  }

  // ---- effects (data-fx): flights, a star pop, the reduced-mode outline ----
  function headOf(key) {
    const i = indexOf(key)
    return i < 0 ? null : { x: px(g.xu[i] - 22), y: py(FLOOR - 58), i }
  }
  function outline(h) {
    if (!h) return
    const x = px(g.xu[h.i])
    const c = g.mode === 'roster' ? null : g.cells[h.i]
    const x0 = Math.min(x - 42 * g.s, c ? c.x : Infinity)
    const x1 = Math.max(x + 36 * g.s, c ? c.x + c.w : -Infinity)
    const box = { x: x0, y: py(FLOOR - 94), w: x1 - x0, h: (c ? c.y + c.h : py(FLOOR + 4)) - py(FLOOR - 94) }
    const r = svg('rect', { class: 'ship-outline', 'data-fx': '1', x: box.x.toFixed(1), y: box.y.toFixed(1), width: box.w.toFixed(1), height: box.h.toFixed(1), rx: 4 }, fxG)
    later(() => r.remove(), OUTLINE_MS)
  }
  function fly(from, to) {
    if (!model || !top || !running) return
    const a = headOf(from)
    const b = headOf(to)
    if (!a || !b) return
    if (reduced()) { outline(a); outline(b); return }
    if (!live()) return
    const c = { x: (a.x + b.x) / 2, y: Math.max(-20, Math.min(a.y, b.y) - 70 * g.s - Math.abs(a.x - b.x) * 0.05) }
    const el = svg('g', { class: 'ship-mail', 'data-fx': '1' }, fxG)
    svg('rect', { x: -8, y: -5.5, width: 16, height: 11, rx: 1.5 }, el)
    svg('path', { d: 'M -8 -5.5 L 0 1 L 8 -5.5' }, el)
    const trail = [0, 1, 2].map((i) => svg('circle', { class: 'ship-trail', 'data-fx': '1', r: 2 - i * 0.5, opacity: 0.5 - i * 0.15 }, fxG))
    flights.push({ a, b, c, t0: api.now(), el, trail, els: [el, ...trail] })
    step(api.now(), true)
    if (!raf) raf = requestAnimationFrame(frame)
  }
  const bez = (f, t) => ({ x: (1 - t) * (1 - t) * f.a.x + 2 * (1 - t) * t * f.c.x + t * t * f.b.x, y: (1 - t) * (1 - t) * f.a.y + 2 * (1 - t) * t * f.c.y + t * t * f.b.y })
  function step(now) {
    for (const f of [...flights]) {
      const t = Math.min(1, (now - f.t0) / FLIGHT_MS)
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      const p = bez(f, e)
      f.el.setAttribute('transform', 'translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ') rotate(' + ((e - 0.5) * 24).toFixed(1) + ')')
      f.trail.forEach((d, i) => { const q = bez(f, Math.max(0, e - 0.04 * (i + 1))); d.setAttribute('cx', q.x.toFixed(1)); d.setAttribute('cy', q.y.toFixed(1)) })
      if (t >= 1) { for (const el of f.els) el.remove(); flights.splice(flights.indexOf(f), 1) }
    }
  }
  // One loop for every flight, at most 30 frames a second, only while something is in the air.
  function frame() {
    raf = 0
    if (!running || !flights.length) return
    const now = api.now()
    if (now - lastFrame >= FRAME_MS) { lastFrame = now; step(now) }
    if (flights.length) raf = requestAnimationFrame(frame)
  }
  function dropFlights() {
    for (const f of flights) for (const el of f.els) el.remove()
    flights.length = 0
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  return {
    build(m) { model = m; draw() },
    layout(m) { model = m; sync() },
    status(m) { model = m; sync() },
    team(m) {
      model = m
      if (!live()) dropFlights()
      sync()
    },
    fly,
    got(key) {
      const st = stations.get(key)
      if (!st || !running || reduced()) return
      st.classList.add('got')
      later(() => st.classList.remove('got'), GOT_MS)
    },
    star(m, key) {
      model = m
      sync()
      if (!running) return
      const h = headOf(key)
      if (!h) return
      if (reduced()) return outline(h)
      const t = svg('text', { class: 'ship-starpop', 'data-fx': '1', x: h.x.toFixed(1), y: (h.y - 24).toFixed(1) }, fxG)
      t.textContent = '✦'
      later(() => t.remove(), STARPOP_MS)
    },
    resize(w, h) {
      const next = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
      if (next.w === size.w && next.h === size.h && top) return
      size = next
      draw()
    },
    run(on) {
      running = !!on
      if (top) top.classList.toggle('stopped', !running)
      if (!running) stopAll()
      else speed()
    },
    destroy() {
      running = false
      stopAll()
      dropStars()
      for (const c of [...viewRoot.children]) c.remove()
      top = rosterEl = null
      stations.clear()
      tags.clear()
    },
  }
}

/** The words of the strip over a paused or an ended team. */
export const halt = { paused: '‖ PAUSED — engines off', ended: '■ ENDED — docked' }
