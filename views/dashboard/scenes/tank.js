// The Aquarium view of the Team dashboard (the mock-up's view B). The tank is the team: each member is a fish with its
// name and state under it, the lead is the octopus at home in its cave, the boat on the surface is the person. A state
// is a place and a pose (working swims in its own stretch of water, waiting rises under the surface, needs you
// comes to the front glass, idle sinks to the sand and lies still), always with the state badge and word.
//
// Each member owns a lane: a column of water no other member's label enters (slots()), and its moving label is placed
// inside it by placeLabel() (pure, exported, fuzzed under node), so labels never pile up however the fish swim. The art
// is the mock-up's, scaled to the view's height; text and badges are in real pixels on top of it. Positions move on one requestAnimationFrame loop at most 30 times a second, only while the team is live, shown and motion is
// allowed; tails, weed, light and bubbles are CSS.
import * as C from './common.js'

// The art, in the mock-up's units: the view is BASE_W x H at the base width, wider views widen the water (ex).
const VB_X = -90
const BASE_W = 1290
const H = 250
const SURF = 52
const SAND = 214
/** The crew's stretch of water, DECK + ex units wide; the lead's column is the rest, to the right. */
const DECK = 920
/** The lanes: the crew's from the water's left edge to LANES_X1 (+ ex), the lead's from there to the right edge.
 *  Wider than the deck, so a short name with its stars fits whole at 800 px with 8 crew (the mock-up shows it whole). */
const LANES_X0 = -86
const LANES_X1 = 1030
const LEAD_HOME = 1050
const CAVE_X = 1110
const BOAT_X = 1090
const FLIGHT_MS = 1400
const OUTLINE_MS = 3000
/** At most 30 frames a second. */
const FRAME_MS = 33
const LEAD_SUIT = '#c0caf5'

const r2 = (v) => Math.round(v * 100) / 100
// Beside the roster the art is shrunk: badges a little smaller, but their glyph (1.2 r) never under 9 px.
const BADGE_ROSTER_R = 7.5
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
/** A small stable number from a member key: its colour and phase stay when others come and go. */
function hash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}
/** The same pebbles on every draw (a resize must not reshuffle the sand). */
function seeded(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** The art's fit in a width x height area: scale s, extra width ex (units), vertical offset oy (px). */
function sceneOf(width, height) {
  const s = Math.min(width / BASE_W, height / H)
  return { s, ex: Math.max(0, width / s - BASE_W), oy: Math.max(0, (height - H * s) / 2), width, height }
}

/**
 * The view's layout for n members (lead first when lead) in width x height px: 'full' or 'two' (the space rule on
 * the crew's stretch of water, as the mock-up) with a lane per member, or 'roster' (too little water per fish, or
 * forced) with the roster's cells and a narrower scene beside it. Lanes are columns of water from the surface down,
 * 1 px apart; the lead's is the right end (the cave and the boat).
 */
export function geometry(n, width, height, { lead = true, roster = false } = {}) {
  const hasLead = lead && n > 0
  const crewN = Math.max(0, n - (hasLead ? 1 : 0))
  const full = sceneOf(width, height)
  const mode = C.fit({ kind: 'column', n: Math.max(1, crewN), width: (DECK + full.ex) * full.s, height }).mode
  if (roster || mode === 'roster') {
    // The roster's own rule (common.fit's): rows of ROSTER.rowPx, columns of ROSTER.colPx, at most 60% of the width.
    const rows = Math.max(1, Math.floor(height / C.ROSTER.rowPx))
    const cols = Math.max(1, Math.min(Math.ceil(Math.max(1, n) / rows), Math.floor((width * 0.6) / C.ROSTER.colPx)))
    const boxes = Array.from({ length: n }, (_, i) => ({ x: Math.floor(i / rows) * C.ROSTER.colPx, y: (i % rows) * C.ROSTER.rowPx, w: C.ROSTER.colPx, h: C.ROSTER.rowPx }))
    return { mode: 'roster', rows, cols, sc: sceneOf(Math.max(1, width - cols * C.ROSTER.colPx), height), boxes, crewN, hasLead }
  }
  const sc = full
  const X = (u) => (u - VB_X) * sc.s
  const top = r2(SURF * sc.s + sc.oy)
  const room = (LANES_X1 - LANES_X0 + sc.ex) / Math.max(1, crewN)
  const col = (u0, u1) => {
    const x0 = r2(X(u0))
    return { x: x0, y: top, w: r2(X(u1) - x0 - 1), h: r2(height - top) }
  }
  const boxes = []
  if (hasLead) boxes.push(col(LANES_X1 + sc.ex, VB_X + BASE_W + sc.ex))
  for (let i = 0; i < crewN; i++) boxes.push(col(LANES_X0 + i * room, LANES_X0 + (i + 1) * room))
  return { mode, rows: 0, cols: 0, sc, boxes, crewN, hasLead }
}

/** Label boxes for n members (the lead first) in width x height: the lanes, or the roster's cells. */
export function slots(n, width, height) {
  return geometry(n, width, height).boxes
}

/**
 * Where a moving label goes: centred under its fish (anchor: the fish's x and the label's top), kept inside the
 * member's lane. A label is never wider or taller than its lane (the view steps it to two lines, or the view to the
 * roster, first), so labels in disjoint lanes never overlap. Pure. Returns the label's box { x, y, w, h }.
 */
export function placeLabel(lane, anchor, size) {
  const w = Math.min(size.w, lane.w)
  const h = Math.min(size.h, lane.h)
  return { x: clamp(anchor.x - w / 2, lane.x, lane.x + lane.w - w), y: clamp(anchor.y, lane.y, lane.y + lane.h - h), w, h }
}

export function createView(root, api) {
  const svg = api.svg
  let model = null
  let size = { w: 800, h: 233 }
  let running = false
  let rosterEl = null // the roster's box while the view shows one, kept across redraws
  let raf = 0
  let lastFrame = 0
  let geo = null
  let top = null
  let fxArt = null
  let starsG = null
  let memberLayer = null
  let fxPx = null
  const fish = new Map()
  /** Where each fish is, kept across redraws (a resize or a hire must not teleport the others). */
  const motion = new Map()
  const flights = []
  const timers = new Set()

  const reduced = () => !!api.reduced()
  const live = () => !!model && model.state === 'live'
  const wantLoop = () => running && !reduced() && live()
  const X = (u) => (u - VB_X) * geo.sc.s
  const Y = (u) => u * geo.sc.s + geo.sc.oy
  const E = () => geo.sc.ex

  function later(fn, ms) {
    const t = setTimeout(() => {
      timers.delete(t)
      fn()
    }, ms)
    timers.add(t)
  }
  /** A one-shot effect: marked data-fx, gone after ms. */
  function effect(el, ms) {
    el.setAttribute('data-fx', '1')
    later(() => el.remove(), ms)
    return el
  }
  function clearFx() {
    flights.length = 0
    if (top) for (const el of top.querySelectorAll('[data-fx]')) el.remove()
    for (const f of fish.values()) f.body.classList.remove('got')
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }
  function stopAll() {
    stopLoop()
    for (const t of timers) clearTimeout(t)
    timers.clear()
    clearFx()
  }
  function startLoop() {
    if (raf || !wantLoop()) return
    lastFrame = api.now()
    raf = requestAnimationFrame(frame)
  }
  function frame() {
    raf = 0
    if (!wantLoop()) return
    const now = api.now()
    if (now - lastFrame >= FRAME_MS - 1) {
      step(Math.min(0.1, (now - lastFrame) / 1000), now / 1000)
      lastFrame = now
    }
    raf = requestAnimationFrame(frame)
  }

  // ---- labels: one line when it fits the lane, else two, else the whole view goes to the roster ----
  function labelBox(m, lane, two) {
    return C.label(svg('g'), m, { two }) // its whole width: a name is shown whole or the view goes to the roster
  }
  function twoOf(m, lane, mode) {
    if (mode === 'full' && labelBox(m, lane, false).w <= lane.w) return false
    return labelBox(m, lane, true).w <= lane.w ? true : null
  }
  /** The layout for the model at the current size: geometry plus each member's line choice. */
  function planOf(m) {
    const lead = m.crew.length > 0 && !!m.crew[0].lead
    let g = geometry(m.crew.length, size.w, size.h, { lead })
    if (g.mode !== 'roster') {
      const two = m.crew.map((c, i) => twoOf(c, g.boxes[i], g.mode))
      if (!two.includes(null)) return { ...g, two }
      g = geometry(m.crew.length, size.w, size.h, { lead, roster: true })
    }
    return { ...g, two: m.crew.map(() => false) }
  }
  const samePlan = (a, b) => a && b && a.mode === b.mode && a.cols === b.cols && a.boxes.length === b.boxes.length

  // ---- the scene ----
  function drawArt(parent, sc) {
    const e = sc.ex
    const W = BASE_W + e
    const defs = svg('defs', {}, parent)
    const wg = svg('linearGradient', { id: 'tank-water', x1: 0, x2: 0, y1: 0, y2: 1 }, defs)
    svg('stop', { offset: '0', 'stop-color': '#1d4f7a' }, wg)
    svg('stop', { offset: '.55', 'stop-color': '#103253' }, wg)
    svg('stop', { offset: '1', 'stop-color': '#08182c' }, wg)
    const rg = svg('linearGradient', { id: 'tank-ray', x1: 0, x2: 0, y1: 0, y2: 1 }, defs)
    svg('stop', { offset: '0', 'stop-color': '#bfe6ff', 'stop-opacity': '.22' }, rg)
    svg('stop', { offset: '1', 'stop-color': '#bfe6ff', 'stop-opacity': '0' }, rg)
    // The letterbox of a tall panel: room above, sand below, in px.
    svg('rect', { class: 't-room', x: 0, y: 0, width: sc.width, height: Math.ceil(SURF * sc.s + sc.oy) }, parent)
    if (sc.oy > 0) svg('rect', { class: 't-sand', x: 0, y: Math.floor(H * sc.s + sc.oy) - 1, width: sc.width, height: Math.ceil(sc.oy) + 2 }, parent)
    const art = svg('g', { class: 't-art t-water-art', transform: 'translate(' + r2(-VB_X * sc.s) + ' ' + r2(sc.oy) + ') scale(' + sc.s + ')' }, parent)
    svg('rect', { class: 't-water', x: VB_X, y: SURF, width: W, height: H - SURF, fill: 'url(#tank-water)' }, art)
    const rays = svg('g', { class: 't-rays' }, art)
    for (const [x, w] of [[60, 70], [330 + e / 3, 50], [560 + e / 2, 90], [840 + e, 60]]) svg('path', { class: 't-ray', d: 'M ' + x + ' ' + SURF + ' L ' + (x + w) + ' ' + SURF + ' L ' + (x + w + 90) + ' ' + SAND + ' L ' + (x + 40) + ' ' + SAND + ' Z' }, rays)
    let d = 'M ' + VB_X + ' ' + SURF
    for (let x = VB_X; x <= VB_X + W + 80; x += 40) d += ' q 10 -4 20 0 q 10 4 20 0'
    svg('path', { class: 't-surface', d }, svg('g', { class: 't-wave' }, art))
    svg('path', { class: 't-sand', d: 'M ' + VB_X + ' ' + SAND + ' Q 200 ' + (SAND - 10) + ' 420 ' + SAND + ' T 860 ' + (SAND - 4) + ' T ' + (VB_X + W) + ' ' + SAND + ' L ' + (VB_X + W) + ' ' + H + ' L ' + VB_X + ' ' + H + ' Z' }, art)
    const rnd = seeded(7)
    for (let i = 0; i < 24; i++) svg('ellipse', { class: 't-pebble', cx: r2(VB_X + rnd() * W), cy: r2(SAND + 8 + rnd() * 28), rx: r2(2 + rnd() * 3), ry: r2(1.5 + rnd() * 2) }, art)
    // Weed: three of the seven sway (the view's budget of running animations).
    ;[[-20, 70, 0], [-6, 50, 1], [250 + e / 4, 60, 2], [470 + e / 2, 80, 0], [488 + e / 2, 55, 1], [720 + e * 0.75, 65, 2], [930 + e, 75, 1]].forEach(([x, h, c], i) => {
      svg('path', { class: 't-weed w' + c + (i % 2 === 0 && i < 6 ? ' sway' : ''), d: 'M ' + x + ' ' + (SAND + 4) + ' q -8 ' + -h / 3 + ' 0 ' + (-h * 2) / 3 + ' q 8 ' + -h / 6 + ' 0 ' + -h / 3, style: 'animation-delay:-' + i * 0.9 + 's' }, art)
    })
    const cx = CAVE_X + e
    svg('path', { class: 't-cave', d: 'M ' + (cx - 70) + ' ' + (SAND + 8) + ' Q ' + (cx - 64) + ' ' + (SAND - 58) + ' ' + cx + ' ' + (SAND - 62) + ' Q ' + (cx + 70) + ' ' + (SAND - 58) + ' ' + (cx + 80) + ' ' + (SAND + 8) + ' Z' }, art)
    svg('path', { class: 't-cave-mouth', d: 'M ' + (cx - 30) + ' ' + (SAND + 6) + ' Q ' + (cx - 26) + ' ' + (SAND - 30) + ' ' + cx + ' ' + (SAND - 32) + ' Q ' + (cx + 28) + ' ' + (SAND - 30) + ' ' + (cx + 34) + ' ' + (SAND + 6) + ' Z' }, art)
    // The cave's plate, only when the art is large enough for 9 px text to sit on it (the mock-up's "tiny" rule).
    if (sc.s >= 0.8) svg('text', { class: 't-plate-tag', x: cx, y: SAND + 30, 'font-size': r2(9 / sc.s) }, art).textContent = "LEAD'S CAVE"
    svg('rect', { class: 't-aerator', x: -76, y: SAND - 8, width: 18, height: 12, rx: 3 }, art)
    const aer = svg('g', { class: 't-aer' }, art)
    for (let i = 0; i < 5; i++) svg('circle', { cx: -67 + (i % 2) * 4, cy: SAND - 10 + i * 9, r: 2 + (i % 3) }, aer)
    starsG = svg('g', { class: 't-stars' }, art)
    fxArt = svg('g', { class: 't-fx' }, art)
    const fishLayer = svg('g', { class: 't-fish' }, art)
    // The boat: the person.
    const boat = svg('g', { class: 't-boat', transform: 'translate(' + (BOAT_X + e) + ' ' + SURF + ')' }, art)
    const bi = svg('g', { class: 't-boat-in' }, boat)
    svg('path', { class: 't-hull', d: 'M -34 -12 L 34 -12 L 24 2 L -24 2 Z' }, bi)
    svg('path', { class: 't-mast', d: 'M -6 -12 L -6 -36' }, bi)
    return fishLayer
  }

  // ---- a fish ----
  function drawFish(layer, m) {
    // a colour of its own while the member stays (no two of up to ten crew share one)
    const suit = m.lead ? LEAD_SUIT : C.hue(model, m.key)
    // data-hit: a click on the fish shows the member's tab (the shell's one listener maps the key).
    const g = svg('g', { class: 't-fishg st-' + m.status, 'data-hit': m.key }, layer)
    const flip = svg('g', {}, g)
    const body = svg('g', { class: 't-body' }, flip)
    if (m.lead) {
      const tents = svg('g', { class: 't-tents' }, body)
      for (let k = 0; k < 6; k++) {
        const o = (k - 2.5) * 5
        svg('path', { class: 't-tent', stroke: suit, d: 'M ' + o + ' 4 q ' + r2(o * 0.6 - 3) + ' 9 ' + r2(o * 0.9) + ' 14 q ' + r2(o * 0.5 + 6) + ' 6 ' + r2(o * 0.2 + 5) + ' 4' }, tents)
      }
      svg('ellipse', { class: 't-skin', cx: 0, cy: -6, rx: 17, ry: 15, fill: suit }, body)
      svg('rect', { x: -10, y: -21, width: 20, height: 4, rx: 2, fill: '#e0af68' }, body)
      for (const ex of [-6, 6]) {
        svg('circle', { cx: ex, cy: -6, r: 4, fill: '#fff' }, body)
        svg('circle', { cx: ex + 1.5, cy: -6, r: 2, fill: '#111' }, body)
      }
    } else {
      const dark = shade(suit, 0.75)
      svg('path', { class: 't-skin t-tail', d: 'M -13 0 L -28 -11 Q -24 0 -28 11 Z', fill: dark }, body)
      svg('path', { class: 't-skin', d: 'M -4 -9 Q 3 -19 10 -8 Z', fill: dark }, body)
      svg('ellipse', { class: 't-skin', cx: 0, cy: 0, rx: 17, ry: 10.5, fill: suit }, body)
      svg('path', { d: 'M -3 -9 Q 1 0 -3 9', fill: 'none', stroke: shade(suit, 1.3), 'stroke-width': 2.5 }, body)
      svg('circle', { cx: 9, cy: -3, r: 3.4, fill: '#fff' }, body)
      svg('circle', { cx: 10, cy: -3, r: 1.7, fill: '#111' }, body)
    }
    return { g, flip, body }
  }
  function shade(hex, k) {
    const n = parseInt(hex.slice(1), 16)
    const c = (v) => Math.max(0, Math.min(255, Math.round(v * k)))
    return 'rgb(' + c(n >> 16) + ',' + c((n >> 8) & 255) + ',' + c(n & 255) + ')'
  }

  /** The member's px parts: its lane (data-member, unless the roster stands for it), badge and label. */
  function drawMember(f) {
    const m = f.m
    const pg = svg('g', { class: 't-member' }, memberLayer)
    if (geo.mode !== 'roster') C.place(C.mark(pg, m), f.lane)
    else pg.setAttribute('class', 't-member ls-' + m.status)
    f.pg = pg
    f.badge = svg('g', { class: 't-badge' }, pg)
    f.bin = svg('g', { class: 'badge-in' }, f.badge)
    f.lbl = geo.mode !== 'roster' ? svg('g', {}, pg) : null
    paint(f)
  }
  /** A member's look from its state: the fish's pose class, badge, label, and the stretch it may swim. */
  function paint(f) {
    const m = f.m
    f.g.setAttribute('class', 't-fishg st-' + m.status + (m.lead ? ' lead' : ''))
    if (geo.mode !== 'roster') C.mark(f.pg, m)
    else f.pg.setAttribute('class', 't-member ls-' + m.status)
    // 16 px badges, smaller only when the art is shrunk beside the roster (the roster carries the shapes then).
    C.badgeShape(f.bin, m.status, geo.mode === 'roster' ? BADGE_ROSTER_R : 8)
    const s = geo.sc.s
    if (f.lbl) f.box = C.label(f.lbl, m, { two: f.two, maxPx: f.lane.w })
    else f.box = { x: 0, y: 0, w: 0, h: 0 }
    const e = E()
    f.home = m.lead ? (m.status === 'idle' || m.status === 'closed' ? CAVE_X + e : LEAD_HOME + e) : f.mid
    // A working fish swims only as far as its label stays under it inside the lane.
    const halfLabel = f.box.w / s / 2
    f.range = Math.max(0, Math.min(f.home - (f.laneL + halfLabel), f.laneR - halfLabel - f.home) - 2)
    // Idle sinks to the sand, but never so deep that its label would leave the view.
    const tag = m.lead ? 30 : 17
    f.idleY = clamp(((size.h + 4 - f.box.h - geo.sc.oy) / s) - tag, SURF + 20, SAND - 18)
  }

  function stillOf(f) {
    switch (f.m.status) {
      case 'working': case 'starting': return { x: f.home, y: f.depth, sc: 1, op: 1 }
      case 'waiting': return { x: f.home, y: SURF + 20, sc: 1, op: 1 }
      case 'needs-permission': return { x: f.home, y: 112, sc: 1.5, op: 1 }
      case 'left': return { x: f.home, y: f.depth, sc: 1, op: 0.45 }
      default: return { x: f.home, y: f.idleY, sc: 1, op: 1 }
    }
  }
  function snap(f) {
    const st = stillOf(f)
    f.x = st.x
    f.y = st.y
    f.sc = st.sc
    f.op = st.op
    place(f)
  }
  /** Puts a fish's art and its px parts where it is now. */
  function place(f) {
    const tilt = f.m.status === 'waiting' ? -24 : f.m.status === 'idle' && !f.m.lead ? 8 : 0
    f.g.setAttribute('transform', 'translate(' + f.x.toFixed(1) + ' ' + f.y.toFixed(1) + ')')
    f.flip.setAttribute('transform', 'scale(' + (f.dir * f.sc).toFixed(3) + ' ' + f.sc.toFixed(3) + ') rotate(' + tilt + ')')
    f.g.setAttribute('opacity', f.op.toFixed(2))
    f.pg.setAttribute('opacity', f.op.toFixed(2))
    const ax = X(f.x)
    f.badge.setAttribute('transform', 'translate(' + ax.toFixed(1) + ' ' + Y(f.y - (f.m.lead ? 30 : 24) * f.sc).toFixed(1) + ')')
    if (!f.lbl) return
    const at = placeLabel(f.lane, { x: ax, y: Y(f.y + (f.m.lead ? 30 : 17 * f.sc)) - 4 }, f.box)
    f.at = at
    f.lbl.setAttribute('transform', 'translate(' + r2(at.x - f.box.x) + ' ' + r2(at.y - f.box.y) + ')')
  }

  // ---- the whole view, from the model ----
  function draw() {
    // Everything but the roster goes: its box is handed back to C.roster, which keeps its rows by key (a focused row
    // keeps the keyboard through a redraw).
    for (const c of [...root.children]) if (c !== rosterEl) root.removeChild(c)
    fish.clear()
    top = fxArt = starsG = memberLayer = fxPx = null
    if (!model) return
    const crew = model.crew
    geo = planOf(model)
    const sc = geo.sc
    if (geo.mode === 'roster') {
      rosterEl = C.roster(root, crew, { cols: geo.cols, rows: geo.rows }, rosterEl)
      if (root.firstChild !== rosterEl) root.insertBefore(rosterEl, root.firstChild)
    } else if (rosterEl) {
      rosterEl.remove()
      rosterEl = null
    }
    top = svg('svg', { class: 'tank', width: r2(sc.width), height: size.h }, root)
    const fishLayer = drawArt(top, sc)
    // A message in flight goes on in the new drawing, unless one of its two is gone.
    for (const fl of flights.splice(0)) {
      if (![fl.from, fl.to].every((k) => crew.some((m) => m.key === k))) continue
      fxArt.appendChild(fl.g)
      flights.push(fl)
    }
    memberLayer = svg('g', { class: 't-members' }, top)
    fxPx = svg('g', { class: 't-fxpx' }, top)
    const keys = new Set(crew.map((c) => c.key))
    for (const k of [...motion.keys()]) if (!keys.has(k)) motion.delete(k)
    const room = (LANES_X1 - LANES_X0 + sc.ex) / Math.max(1, geo.crewN)
    const leadL = LANES_X1 + sc.ex
    const leadR = VB_X + BASE_W + sc.ex
    const toU = (px) => px / sc.s + VB_X
    let ci = 0
    crew.forEach((m, i) => {
      const isLead = geo.hasLead && i === 0
      const parts = drawFish(fishLayer, m)
      // With the roster a fish has no label: it swims its stretch of water, and the roster row stands for it.
      const lane = geo.mode === 'roster' ? null : geo.boxes[i]
      const n = isLead ? 0 : ci++
      const f = {
        m, ...parts, lane, two: geo.two[i],
        mid: isLead ? LEAD_HOME + sc.ex : LANES_X0 + (n + 0.5) * room,
        laneL: lane ? toU(lane.x) : isLead ? leadL : LANES_X0 + n * room,
        laneR: lane ? toU(lane.x + lane.w) : isLead ? leadR : LANES_X0 + (n + 1) * room,
        depth: isLead ? 125 : 82 + (n + 0.5) * ((SAND - 30 - 82) / Math.max(1, geo.crewN)),
        ph: (hash(m.key) % 600) / 100, dir: hash(m.key) % 2 ? 1 : -1, nextBub: 0, x: 0, y: 0, sc: 1, op: 1,
      }
      fish.set(m.key, f)
      drawMember(f)
      const was = motion.get(m.key)
      if (was && wantLoop()) {
        for (const k of ['x', 'y', 'dir', 'sc', 'op', 'nextBub']) f[k] = was[k]
        // A resize or a hire moves the lanes: the fish keeps its place within its lane (its plate is already there),
        // never a long swim from where the old lane was (it strayed up to 242 px from its plate for about 14 s).
        // A leaving fish is on its way out of the tank: it goes on from where it is, never back into a lane.
        if (m.status !== 'left') {
          const oldW = was.laneR - was.laneL
          const frac = oldW > 0 ? clamp((was.x - was.laneL) / oldW, 0, 1) : 0.5
          f.x = clamp(f.laneL + frac * (f.laneR - f.laneL), f.home - f.range, f.home + f.range)
        }
      } else if (!was && m.status === 'starting' && wantLoop()) {
        snap(f)
        f.y = SURF - 30
        splash(f.x)
      } else snap(f)
      place(f)
      motion.set(m.key, f)
    })
    drawStars()
    drawYou()
    team()
  }

  // ---- the person's stars: a starfish per star (up to 5 a member) on the sand under its fish; they stay ----
  function drawStars(freshKey) {
    if (!starsG) return
    while (starsG.firstChild) starsG.removeChild(starsG.firstChild)
    let k = 0
    for (const m of model.crew) {
      const f = fish.get(m.key)
      if (!f) continue
      const n = Math.min(5, Math.max(0, m.stars | 0))
      for (let j = 0; j < n; j++) {
        const x = clamp(f.mid + ((j % 5) - 2) * 9, VB_X + 10, VB_X + BASE_W + E() - 10)
        const y = SAND + 6 + (k++ % 3) * 5
        const sg = svg('g', { transform: 'translate(' + r2(x) + ' ' + y + ')' }, starsG)
        const p = svg('path', { class: 't-starfish', d: starPath(7, 3) }, sg)
        if (m.key === freshKey && j === n - 1 && !reduced() && running) {
          p.setAttribute('class', 't-starfish sink')
          p.setAttribute('style', '--drop:' + r2(f.y - y) + 'px')
        }
      }
    }
  }
  function starPath(R, r) {
    let d = ''
    for (let i = 0; i < 10; i++) {
      const a = (Math.PI / 5) * i - Math.PI / 2
      const rr = i % 2 ? r : R
      d += (i ? 'L' : 'M') + ' ' + (Math.cos(a) * rr).toFixed(1) + ' ' + (Math.sin(a) * rr).toFixed(1) + ' '
    }
    return d + 'Z'
  }

  /** "YOU" on the hull, in real pixels (never under 11 px). */
  function drawYou() {
    const you = svg('text', { class: 't-you', x: r2(X(BOAT_X + E())), y: r2(Y(SURF) - 0.5), 'font-size': Math.max(11, r2(14 * geo.sc.s)) }, memberLayer)
    you.textContent = 'YOU'
  }

  // ---- motion ----
  function goal(f, t) {
    const m = f.m
    switch (m.status) {
      case 'working': {
        if (f.x > f.home + f.range) f.dir = -1
        if (f.x < f.home - f.range) f.dir = 1
        return { x: f.x + f.dir * 60, y: f.depth + Math.sin(t * 2.2 + f.ph) * 4, sp: f.range ? 20 + f.ph * 2 : 0, sc: 1 }
      }
      case 'waiting': return { x: f.home, y: SURF + 20 + Math.sin(t * 1.5 + f.ph) * 2, sp: 60, sc: 1 }
      case 'needs-permission': return { x: f.home, y: 112, sp: 60, sc: 1.5 + Math.max(0, Math.sin(t * 8)) * 0.1 }
      case 'starting': return { x: f.home, y: f.depth, sp: 50, sc: 1 }
      case 'left': return { x: VB_X + BASE_W + E() + 80, y: f.y - 10, sp: 130, sc: 1 }
      default: return { x: f.home, y: f.idleY, sp: 30, sc: 1 }
    }
  }
  function step(dt, t) {
    for (const f of fish.values()) {
      const gl = goal(f, t)
      const dx = gl.x - f.x
      const dy = gl.y - f.y
      const d = Math.hypot(dx, dy)
      if (d > 0.5) {
        const st = Math.min(d, gl.sp * dt)
        f.x += (dx / d) * st
        f.y += (dy / d) * st
      }
      if (Math.abs(dx) > 4 && f.m.status !== 'working') f.dir = Math.sign(dx)
      f.sc += (gl.sc - f.sc) * Math.min(1, dt * 5)
      f.op = f.m.status === 'left' ? Math.max(0, f.op - dt * 0.7) : Math.min(1, f.op + dt * 2)
      if (t > f.nextBub) {
        if (f.m.status === 'working') {
          bubble(f.x + f.dir * 18 * f.sc, f.y - 2)
          f.nextBub = t + 1.2 + ((f.ph * 7) % 2)
        } else f.nextBub = t + 0.5 // an idle member is still: no "z" bubbles (only working breathes)
      }
      place(f)
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const fl = flights[i]
      fl.t += dt / (FLIGHT_MS / 1000)
      const b = targetOf(fl.to)
      if (fl.t >= 1 || !b) {
        fl.g.remove()
        flights.splice(i, 1)
        continue
      }
      const e = fl.t < 0.5 ? 2 * fl.t * fl.t : 1 - Math.pow(-2 * fl.t + 2, 2) / 2
      const c = { x: (fl.a.x + b.x) / 2, y: Math.min(fl.a.y, b.y) - 40 }
      const x = (1 - e) * (1 - e) * fl.a.x + 2 * (1 - e) * e * c.x + e * e * b.x
      const y = (1 - e) * (1 - e) * fl.a.y + 2 * (1 - e) * e * c.y + e * e * b.y
      fl.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')')
    }
  }
  function bubble(x, y) {
    const dur = Math.max(0.5, (y - SURF) / 40)
    const g = effect(svg('g', { class: 't-bub', style: '--rise:' + r2(-(y - SURF - 4)) + 'px;--dur:' + r2(dur) + 's' }, fxArt), dur * 1000 + 100)
    svg('circle', { cx: r2(x), cy: r2(y), r: 2 }, g)
  }
  function splash(x) {
    if (!wantLoop() || !fxArt) return
    for (let i = 0; i < 6; i++) effect(svg('circle', { class: 't-drop', cx: r2(x), cy: SURF, r: 2, style: '--dx:' + (i - 2.5) * 9 + 'px;--dy:' + (-10 - (i % 3) * 7) + 'px' }, fxArt), 700)
  }
  const targetOf = (to) => {
    const f = fish.get(to)
    return f ? { x: f.x, y: f.y - 6 } : null
  }

  // ---- reduced motion (or a still team): a message is a ~3 s outline on sender and receiver ----
  function outline(key) {
    if (!fxPx) return
    const f = fish.get(key)
    if (!f) return
    const box = f.lbl && f.at ? { x: f.at.x - 2, y: f.at.y - 2, w: f.at.w + 4, h: f.at.h + 4 } : { x: X(f.x) - 22, y: Y(f.y) - 16, w: 44, h: 32 }
    effect(svg('rect', { class: 't-outline', x: r2(box.x), y: r2(box.y), width: r2(box.w), height: r2(box.h), rx: 4 }, fxPx), OUTLINE_MS)
  }

  // ---- the interface ----
  /** The top svg's classes: the team's state, and the lead at home (its label then covers the cave's plate). */
  function setClass() {
    if (!top) return
    const lead = geo && geo.hasLead ? model.crew[0] : null
    const home = !!lead && ['idle', 'closed', 'unknown'].includes(lead.status)
    top.setAttribute('class', 'tank ' + model.state + (home ? ' lead-home' : '') + (running ? '' : ' stopped'))
  }
  function team() {
    if (!top) return
    setClass()
    if (wantLoop()) startLoop()
    else {
      stopLoop()
      for (const fl of flights) fl.g.remove()
      flights.length = 0
      for (const f of fish.values()) snap(f)
    }
  }
  function repaint(m, keys) {
    model = m
    const plan = planOf(m)
    if (!samePlan(plan, geo) || plan.mode === 'roster') return draw()
    geo = { ...geo, two: plan.two }
    m.crew.forEach((c, i) => {
      const f = fish.get(c.key)
      if (!f) return
      f.m = c
      if (keys && !keys.has(c.key) && f.two === plan.two[i]) return
      f.two = plan.two[i]
      paint(f)
      if (!raf) snap(f)
      else place(f)
    })
    setClass()
  }
  return {
    build(m) {
      model = m
      flights.length = 0
      draw()
    },
    layout(m) {
      model = m
      draw()
    },
    status(m, key) {
      repaint(m, new Set([key]))
    },
    team(m) {
      repaint(m, new Set())
      team()
    },
    star(m, key) {
      repaint(m, new Set([key]))
      drawStars(key)
    },
    fly(fromKey, toKey) {
      if (!top) return
      const a = targetOf(fromKey)
      const b = targetOf(toKey)
      if (!a || !b) return
      if (!wantLoop() || !raf) {
        outline(fromKey)
        outline(toKey)
        return
      }
      const g = effect(svg('g', { class: 't-flight' }, fxArt), FLIGHT_MS + 200)
      svg('circle', { r: 9, class: 't-flight-bub' }, g)
      svg('rect', { x: -5, y: -3.5, width: 10, height: 7, rx: 1 }, g)
      svg('path', { d: 'M -5 -3.5 L 0 0.5 L 5 -3.5' }, g)
      g.setAttribute('transform', 'translate(' + a.x.toFixed(1) + ' ' + a.y.toFixed(1) + ')')
      flights.push({ a, from: fromKey, to: toKey, t: 0, g })
    },
    got(key) {
      const f = fish.get(key)
      if (!f || reduced() || !raf) return
      f.body.classList.add('got')
      later(() => f.body.classList.remove('got'), 520)
    },
    resize(w, h) {
      size = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
      draw()
    },
    run(on) {
      running = !!on
      // stopped: every CSS animation of the view is held while it is not running (the panel hidden)
      if (top) top.classList.toggle('stopped', !running)
      if (!running) {
        stopAll()
        for (const f of fish.values()) snap(f)
      } else startLoop()
    },
    destroy() {
      running = false
      stopAll()
      while (root.firstChild) root.removeChild(root.firstChild)
      rosterEl = null
      fish.clear()
      motion.clear()
      top = null
    },
  }
}

/** The words of the strip over a paused or an ended team. */
export const halt = { paused: '‖ PAUSED — the tank is still', ended: '■ ENDED — lights out' }
