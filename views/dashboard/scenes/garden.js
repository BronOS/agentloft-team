// The Greenhouse view of the Team dashboard (the mock-up's view E). A potting bench: each member is a plant in its own
// pot, always in the same place, with its name and state on the bench's front board under it. The lead is the big
// plant in the gold pot next to the person, the gardener with the watering can. A plant's pose is its state (leaves out
// and sap running: working; the bud opens into a flower turned to the person: waiting; flopped over dry, cracked soil:
// needs you; leaves folded up and "z z z": idle), its height is the member's time in the team against the
// longest in it, and the person's stars ripen on it as star fruit.
//
// The cheapest view: no loop. Poses are CSS; a bee (a message) is the only requestAnimationFrame, for as long as one is
// in the air. Labels never move, each in its own slot on the board (slots()). Node budget: about 50 per plant, so 10 + lead stays far under 1000 (no hidden decoration is created: the
// snow only once the team ended, the night sky only while paused).
import * as C from './common.js'

// The art, in the mock-up's units: BASE_W x H at the base width; a wider view widens the bench (ex).
const BASE_W = 1290
const H = 250
const BENCH = 196
const X0 = 22
/** The crew's stretch of bench at the base width; the lead's pot and the gardener are to its right. */
const DECK = 968
const LEAD_X = 1050
const YOU_X = 1200
/** Stem length range and the neck above it. */
const MAXL = 62
const LMIN = 12
const U = 22
const SNOW_S = 10 // an ended team's snow falls this long, then stays still
const FLIGHT_MS = 1400
const OUTLINE_MS = 3000
/** A label is at most this tall (name and a state word on two lines, with its plate). */
const LABEL_MAX_H = 38

const r2 = (v) => Math.round(v * 100) / 100
// Beside the roster the art is shrunk: badges a little smaller, but their glyph (1.2 r) never under 9 px.
const BADGE_ROSTER_R = 7.5
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
function hash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}

function sceneOf(width, height) {
  const s = Math.min(width / BASE_W, height / H)
  return { s, ex: Math.max(0, width / s - BASE_W), oy: Math.max(0, (height - H * s) / 2), width, height }
}

/**
 * The view's layout for n members (lead first when lead) in width x height px: 'full' or 'two' (the space rule on
 * the crew's stretch of bench, as the mock-up) with a slot on the board under each pot, or 'roster' (too little
 * bench per plant, or forced) with the roster's cells and a narrower scene beside it. Pots are spaced at most 330
 * units apart, centred on the stretch; the lead's slot runs from the stretch's end to just before the gardener.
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
    const sc = sceneOf(Math.max(1, width - cols * C.ROSTER.colPx), height)
    return { mode: 'roster', rows, cols, sc, boxes, crewN, hasLead, ...bench(sc, crewN) }
  }
  const sc = full
  const b = bench(sc, crewN)
  // The board under the pots; on a short view the slot rises so a two-line label still fits.
  const top = r2(Math.min((BENCH + 3) * sc.s + sc.oy - 2, height - LABEL_MAX_H - 1))
  const col = (u0, u1) => {
    const x0 = r2(u0 * sc.s)
    return { x: x0, y: top, w: r2(u1 * sc.s - x0 - 1), h: r2(height - top) }
  }
  const boxes = []
  if (hasLead) boxes.push(col(b.x1, YOU_X + sc.ex - 30))
  for (let i = 0; i < crewN; i++) boxes.push(col(b.start + i * b.slot, b.start + (i + 1) * b.slot))
  return { mode, rows: 0, cols: 0, sc, boxes, crewN, hasLead, ...b }
}
/** Where the crew's pots stand on the bench (units). */
function bench(sc, crewN) {
  const x1 = X0 + DECK + sc.ex
  const slot = Math.min(330, (x1 - X0) / Math.max(1, crewN))
  return { x1, slot, start: (X0 + x1) / 2 - (slot * crewN) / 2 }
}

/** Label boxes for n members (the lead first) in width x height: the board slots, or the roster's cells. */
export function slots(n, width, height) {
  return geometry(n, width, height).boxes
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
/** n petals as one path: ellipses rx x ry, their centres dist from (0, cy), turned evenly around it. */
function petalsPath(n, rx, ry, dist, cy) {
  let d = ''
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n
    const sx = Math.sin(a)
    const syn = -Math.cos(a)
    const p = (k) => (sx * k).toFixed(2) + ' ' + (cy + syn * k).toFixed(2)
    const deg = ((a * 180) / Math.PI).toFixed(1)
    d += 'M ' + p(dist - ry) + ' A ' + rx + ' ' + ry + ' ' + deg + ' 1 0 ' + p(dist + ry) + ' A ' + rx + ' ' + ry + ' ' + deg + ' 1 0 ' + p(dist - ry) + ' Z '
  }
  return d.trim()
}

export function createView(root, api) {
  const svg = api.svg
  let model = null
  let size = { w: 800, h: 233 }
  let running = false
  let rosterEl = null // the roster's box while the view shows one, kept across redraws
  let endedAt = null // when this view first saw the team ended (api.now()), for the snow's one fall
  let raf = 0
  let geo = null
  let top = null
  let plantsG = null
  let memberLayer = null
  let fxArt = null
  let fxPx = null
  let skyG = null
  const plants = new Map()
  const flights = []
  const timers = new Set()

  const reduced = () => !!api.reduced()
  const motionOk = () => running && !reduced() && !!model && model.state === 'live'
  const X = (u) => u * geo.sc.s
  const Y = (u) => u * geo.sc.s + geo.sc.oy
  const E = () => geo.sc.ex

  function later(fn, ms) {
    const t = setTimeout(() => {
      timers.delete(t)
      fn()
    }, ms)
    timers.add(t)
  }
  function effect(el, ms) {
    el.setAttribute('data-fx', '1')
    later(() => el.remove(), ms)
    return el
  }
  function stopFlights() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    for (const fl of flights) fl.g.remove()
    flights.length = 0
  }
  /** Everything timed stops, and what it would have finished is finished now (a sown plant is up, the can put away). */
  function stopAll() {
    stopFlights()
    for (const t of timers) clearTimeout(t)
    timers.clear()
    if (top) {
      for (const el of top.querySelectorAll('[data-fx]')) el.remove()
      top.classList.remove('pour')
    }
    for (const P of plants.values()) {
      P.g.classList.remove('got')
      P.inn.classList.remove('fresh')
      if (P.seed) {
        P.seed = false
        setL(P)
      }
    }
  }

  // ---- labels: one line when it fits the slot, else two, else the whole view goes to the roster ----
  const labelBox = (m, lane, two) => C.label(svg('g'), m, { two }) // its whole width: a name is shown whole or the view goes to the roster
  function twoOf(m, lane, mode) {
    if (mode === 'full' && labelBox(m, lane, false).w <= lane.w) return false
    return labelBox(m, lane, true).w <= lane.w ? true : null
  }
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

  // ---- the greenhouse ----
  function drawArt(parent, sc) {
    const e = sc.ex
    const W = BASE_W + e
    const defs = svg('defs', {}, parent)
    const sky = svg('linearGradient', { id: 'garden-sky', x1: 0, x2: 0, y1: 0, y2: 1 }, defs)
    svg('stop', { offset: '0', 'stop-color': '#122c47' }, sky)
    svg('stop', { offset: '1', 'stop-color': '#25595c' }, sky)
    // A plant is clipped at its pot's rim: growing is the plant rising out of the soil.
    svg('rect', { x: -70, y: -240, width: 140, height: 241.5 }, svg('clipPath', { id: 'garden-clip' }, defs))
    // The letterbox of a tall panel (px): sky above, floor below.
    svg('rect', { class: 'g-sky-top', x: 0, y: 0, width: sc.width, height: Math.ceil(sc.oy) + 1 }, parent)
    svg('rect', { class: 'g-floor', x: 0, y: Math.floor(BENCH * sc.s + sc.oy), width: sc.width, height: Math.ceil(sc.height - BENCH * sc.s - sc.oy) + 1 }, parent)
    const art = svg('g', { class: 'g-art', transform: 'translate(0 ' + r2(sc.oy) + ') scale(' + sc.s + ')' }, parent)
    svg('rect', { x: 0, y: 0, width: W, height: BENCH, fill: 'url(#garden-sky)' }, art)
    const sun = svg('g', { class: 'g-sun' }, svg('g', { transform: 'translate(' + (1256 + e) + ' 42)' }, art))
    svg('circle', { r: 30, class: 'g-halo' }, sun)
    let rays = ''
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      rays += 'M ' + (Math.sin(a) * 21).toFixed(1) + ' ' + (-Math.cos(a) * 21).toFixed(1) + ' L ' + (Math.sin(a) * 27).toFixed(1) + ' ' + (-Math.cos(a) * 27).toFixed(1) + ' '
    }
    svg('path', { class: 'g-rays', d: rays.trim() }, sun)
    svg('circle', { r: 17, class: 'g-disc' }, sun)
    svg('path', { class: 'g-hills', d: 'M 0 ' + BENCH + ' L 0 124 Q 120 148 120 148 Q 330 172 560 138 Q 800 108 1010 146 Q 1200 172 ' + (1690 + e) + ' 128 L ' + W + ' 140 L ' + W + ' ' + BENCH + ' Z' }, art)
    skyG = svg('g', { class: 'g-skyfx' }, art)
    // The glass house: mullions and rails, one path.
    let glass = ''
    for (let x = 0; x < W; x += 129) glass += 'M ' + x + ' 0 L ' + x + ' ' + BENCH + ' '
    svg('path', { class: 'g-glass', d: glass + 'M 0 16 L ' + W + ' 16' }, art)
    svg('path', { class: 'g-glass thin', d: 'M 0 104 L ' + W + ' 104' }, art)
    svg('rect', { class: 'g-floor', x: 0, y: BENCH, width: W, height: H - BENCH }, art)
    for (const x of [22, 380 + e / 3, 740 + (e * 2) / 3, 1092 + e]) svg('rect', { class: 'g-leg', x: r2(x), y: BENCH + 52, width: 10, height: 18 }, art)
    svg('rect', { class: 'g-board', x: 10, y: BENCH + 3, width: r2(1100 + e), height: 51, rx: 2 }, art)
    svg('rect', { class: 'g-plank', x: 4, y: BENCH - 1, width: r2(1112 + e), height: 6, rx: 2 }, art)
    plantsG = svg('g', { class: 'g-plants' }, art)
    drawGardener(art, YOU_X + e)
    fxArt = svg('g', { class: 'g-fx' }, art)
  }
  /** The person: the gardener with the can; the arm lifts to water a plant. */
  function drawGardener(parent, x) {
    const you = svg('g', { class: 'g-you', transform: 'translate(' + x + ' 0) translate(0 222) scale(1.1) translate(0 -228)' }, parent)
    svg('rect', { class: 'g-boot', x: -9, y: 221, width: 8, height: 7, rx: 2 }, you)
    svg('rect', { class: 'g-boot', x: 1, y: 221, width: 8, height: 7, rx: 2 }, you)
    svg('path', { class: 'g-overall', d: 'M -8 190 L -1 190 L -1 223 L -8 223 Z M 1 190 L 8 190 L 8 223 L 1 223 Z' }, you)
    svg('rect', { class: 'g-shirt', x: -11, y: 157, width: 22, height: 24, rx: 7 }, you)
    svg('path', { class: 'g-overall', d: 'M -11 174 L -6 164 L 6 164 L 11 174 L 11 194 L -11 194 Z' }, you)
    svg('circle', { class: 'g-face', cx: 0, cy: 147, r: 9 }, you)
    svg('path', { class: 'g-hat', d: 'M -10 141 Q -9 127 0 127 Q 9 127 10 141 Z' }, you)
    svg('ellipse', { class: 'g-hat', cx: 0, cy: 141, rx: 20, ry: 4.6 }, you)
    svg('path', { class: 'g-hatband', d: 'M -10 137.5 L 10 137.5' }, you)
    const arm = svg('g', { class: 'g-arm' }, svg('g', { transform: 'translate(-8 165)' }, you))
    svg('path', { class: 'g-sleeve', d: 'M 0 0 L -22 11' }, arm)
    can(svg('g', { transform: 'translate(-33 12)' }, arm))
  }
  /** A watering can, spout to the left, centred on its body. */
  function can(g) {
    svg('path', { class: 'g-can-line', d: 'M -7 3 L -21 -8' }, g)
    svg('ellipse', { class: 'g-can', cx: -22, cy: -9, rx: 2.4, ry: 4.2, transform: 'rotate(-38 -22 -9)' }, g)
    svg('path', { class: 'g-can-thin', d: 'M 8 -5 Q 16 0 8 6 M -4 -8 Q 1 -16 6 -8' }, g)
    svg('rect', { class: 'g-can', x: -7, y: -8, width: 15, height: 16, rx: 2 }, g)
  }
  /** Night (paused: moon and stars) and winter (ended: snow), drawn only while they show. */
  function drawSky() {
    if (!skyG) return
    while (skyG.firstChild) skyG.removeChild(skyG.firstChild)
    const e = E()
    const W = BASE_W + e
    // The snow falls once per end: a redraw (a resize, a hire) picks it up where it is, never from the top again.
    if (model.state !== 'ended') endedAt = null
    else if (endedAt === null) endedAt = api.now()
    const sinceEnd = endedAt === null ? 0 : Math.max(0, (api.now() - endedAt) / 1000)
    if (model.state === 'paused') {
      svg('rect', { class: 'g-night', x: 0, y: 0, width: W, height: BENCH }, skyG)
      const moon = svg('g', { class: 'g-moon', transform: 'translate(' + (1256 + e) + ' 42)' }, skyG)
      svg('path', { d: 'M 0 -15 A 15 15 0 1 0 14.2 4.9 A 13 13 0 1 1 0 -15 Z', fill: '#f1eed6' }, moon)
      ;[[330, 30, 0], [470 + e / 4, 58, 1.1], [640 + e / 2, 26, 0.4], [820 + e * 0.7, 50, 1.7], [960 + e, 22, 0.8]].forEach(([x, y, d]) => svg('circle', { class: 'g-nstar', cx: r2(x), cy: y, r: 1.5, style: 'animation-delay:-' + d + 's' }, skyG))
    } else if (model.state === 'ended') {
      svg('rect', { class: 'g-winter', x: 0, y: 0, width: W, height: BENCH }, skyG)
      // Snow in three sheets, one animation each (the view's budget of running animations).
      for (let k = 0; k < 3; k++) {
        // Falls about 10 s from the end, then stays still: the count of passes ends each sheet 10 s after the end
        // (the negative delay starts it part way, and by the time since the end), and forwards keeps it where it stopped.
        const passes = (SNOW_S + k * 2.3) / (6 + k)
        const sheet = svg('g', { class: 'g-snow', style: 'animation-delay:-' + r2(k * 2.3 + sinceEnd) + 's;animation-duration:' + (6 + k) + 's;animation-iteration-count:' + r2(passes) + ';animation-fill-mode:forwards' }, skyG)
        for (let i = 0; i < 8; i++) svg('circle', { cx: r2(((i * 3 + k) * W) / 24 + ((i * 37 + k * 11) % 30)), cy: -6 - ((i * 53 + k * 29) % 190), r: 1.4 + k * 0.6 }, sheet)
      }
    }
  }

  // ---- a plant ----
  function drawPlant(m) {
    const k = m.lead ? 1.22 : 1.15
    const rim = BENCH - 30 * k
    // a colour of its own while the member stays (no two of up to ten crew share one)
    const colour = m.lead ? '#f3ead0' : C.hue(model, m.key)
    const v = hash(m.key)
    // data-hit: a click on the plant shows the member's tab (the shell's one listener maps the key).
    const g = svg('g', { class: 'g-plant', 'data-hit': m.key }, plantsG)
    const inn = svg('g', { class: 'g-in' }, g)
    const sc = svg('g', { transform: 'scale(' + k + ')' }, inn)
    svg('ellipse', { class: 'g-soil', cx: 0, cy: 2, rx: 14.5, ry: 3.2 }, sc)
    const grow = svg('g', { class: 'g-grow' }, svg('g', { class: 'g-wilt', 'clip-path': 'url(#garden-clip)' }, sc))
    svg('line', { class: 'g-stem', x1: 0, y1: 2, x2: 0, y2: -MAXL }, grow)
    svg('line', { class: 'g-sap', x1: 0, y1: 2, x2: 0, y2: -MAXL }, grow)
    // Leaves hang on the stem at fixed places under the neck, so new ones come out of the soil as it grows; the rib
    // is part of the leaf's path.
    const shape = ['M 0 0 Q 7 -9 21 -6 Q 15 4 0 0 Z', 'M 0 0 Q 4 -12 17 -9 Q 20 1 0 0 Z', 'M 0 0 Q 10 -7 26 -4 Q 12 3 0 0 Z'][v % 3] + ' M 2 -1 L 14 -4.5'
    for (let j = 0; j < 4; j++) {
      const side = (j + v) % 2 ? 1 : -1
      const z = 0.82 + j * 0.1
      svg('path', { class: 'g-leaf-p', d: shape, style: 'animation-delay:' + (j * 0.12).toFixed(2) + 's' }, svg('g', { class: 'g-leaf' }, svg('g', { transform: 'translate(0 ' + (-MAXL + 14 + j * 15) + ') scale(' + side * z + ' ' + z + ')' }, grow)))
    }
    const fruits = svg('g', { transform: 'translate(0 ' + -MAXL + ')' }, grow)
    // The top: a neck that bends by state, and the head (a closed bud, or the open flower when waiting).
    const topG = svg('g', { class: 'g-top' }, svg('g', { transform: 'translate(0 ' + -MAXL + ')' }, grow))
    svg('line', { class: 'g-stem', x1: 0, y1: 0, x2: 0, y2: -U }, topG)
    svg('path', { class: 'g-coty', d: 'M 0 -3 Q 8 -11 16 -6 Q 8 1 0 -3 Z M 0 -3 Q -8 -11 -16 -6 Q -8 1 0 -3 Z' }, topG)
    const hpop = svg('g', { class: 'g-hpop' }, svg('g', { transform: 'translate(0 ' + -U + ')' }, topG))
    const bud = svg('g', { class: 'g-bud' }, hpop)
    svg('ellipse', { cx: 0, cy: -9, rx: 6, ry: 8.5, fill: colour, class: 'g-petal' }, bud)
    svg('path', { d: 'M 0 -17 Q -3 -9 0 -2', class: 'g-fold' }, bud)
    svg('path', { d: 'M 0 0 Q -9 -2 -7 -10 Q -1 -5 0 0 Z M 0 0 Q 9 -2 7 -10 Q 1 -5 0 0 Z', class: 'g-sepal' }, bud)
    const bloom = svg('g', { class: 'g-bloom' }, hpop)
    const n = [8, 10, 7, 12][v % 4]
    svg('path', { class: 'g-petal', fill: colour, d: petalsPath(n, n > 9 ? 3.2 : 4.2, 7.5, 10, -9) }, bloom)
    svg('circle', { class: 'g-eye', cx: 0, cy: -9, r: 5.2 }, bloom)
    // The pot, in front of the stem's foot; a band in the member's colour, the lead's gold with a star.
    svg('path', { class: 'g-pot', d: 'M -15 5 L 15 5 L 11 30 L -11 30 Z' }, sc)
    svg('rect', { class: 'g-band', x: -13.6, y: 10, width: 27.2, height: 5, fill: m.lead ? '#e0af68' : colour }, sc)
    svg('rect', { class: 'g-rim', x: -17, y: 0, width: 34, height: 6, rx: 2 }, sc)
    svg('path', { class: 'g-crack', d: 'M -9 2 l 3 1.6 l 3 -1.8 l 4 2 l 3 -1.4 l 4 1' }, sc)
    // The lead's pot star is decoration (its label says "★ lead"): drawn only where it reads at 9 px or more.
    if (m.lead && k * geo.sc.s >= 1) svg('text', { class: 'g-potstar', x: 0, y: 23.5 }, sc).textContent = '★'
    return { m, g, inn, grow, fruits, k, rim, x: 0, L: LMIN, seed: false, status: null }
  }

  /** Height: the member's time in the team against the longest in it; half when unknown; a sprout when new. */
  function setL(P) {
    const most = Math.max(0, ...model.crew.map((c) => (c.ageMs > 0 ? c.ageMs : 0)))
    const share = P.m.ageMs !== null && most > 0 ? clamp(P.m.ageMs / most, 0, 1) : 0.5
    P.L = P.seed ? -70 : P.m.status === 'starting' ? LMIN : LMIN + (MAXL - LMIN) * share
    P.grow.style.transform = 'translateY(' + (MAXL - P.L).toFixed(1) + 'px)'
    if (P.badge) placeBadge(P)
  }
  /** The badge over the head (it drops with a flopped head), in px; hidden while the seed is in the soil. */
  function placeBadge(P) {
    const st = P.m.status
    const drop = st === 'needs-permission' ? 30 : st === 'starting' ? 27 : 0
    const y = P.rim - (P.L + U + 28 - drop) * P.k
    P.badge.style.transform = 'translate(' + r2(X(P.x)) + 'px,' + r2(Y(y)) + 'px)'
    P.badge.style.visibility = P.seed ? 'hidden' : ''
  }

  /** The member's px parts: its slot (data-member, unless the roster stands for it), badge, "z z z" and label. */
  function drawMember(P, lane) {
    const pg = svg('g', { class: 'g-member' }, memberLayer)
    P.pg = pg
    P.lane = lane
    if (lane) C.place(pg, lane)
    P.badge = svg('g', { class: 'g-badge' }, pg)
    P.bin = svg('g', { class: 'badge-in' }, P.badge)
    P.lbl = lane ? svg('g', {}, pg) : null
    paint(P)
  }
  function paint(P) {
    const m = P.m
    P.g.setAttribute('class', 'g-plant st-' + m.status + (m.lead ? ' lead' : ''))
    if (P.lane) C.mark(P.pg, m)
    else P.pg.setAttribute('class', 'g-member ls-' + m.status)
    // 16 px badges, smaller only when the art is shrunk beside the roster (the roster carries the shapes then).
    C.badgeShape(P.bin, m.status, geo.mode === 'roster' ? BADGE_ROSTER_R : 8)
    if (m.status === 'idle' || m.status === 'closed') svg('text', { class: 'g-zz', x: 11, y: -4 }, P.bin).textContent = 'z z z'
    if (P.lbl) {
      const box = C.label(P.lbl, m, { two: P.two, maxPx: P.lane.w })
      const x = clamp(X(P.x) - box.w / 2, P.lane.x, P.lane.x + P.lane.w - box.w)
      P.lbl.setAttribute('transform', 'translate(' + r2(x - box.x) + ' ' + r2(P.lane.y - box.y) + ')')
      P.at = { x, y: P.lane.y, w: box.w, h: box.h }
    }
    P.status = m.status
    setL(P)
  }
  function drawFruits(P, fresh) {
    while (P.fruits.firstChild) P.fruits.removeChild(P.fruits.firstChild)
    const n = Math.min(6, Math.max(0, P.m.stars | 0))
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? -1 : 1
      const y = 7 + i * 8
      svg('path', { class: 'g-stalk', d: 'M 0 ' + (y - 5) + ' Q ' + side * 7 + ' ' + (y - 8) + ' ' + side * 9 + ' ' + (y - 4) }, P.fruits)
      svg('path', { class: 'g-fruit' + (fresh && i === n - 1 ? ' fresh' : ''), d: starPath(7, 3), transform: 'translate(' + side * 9 + ' ' + y + ')' }, P.fruits)
    }
  }

  // ---- the whole view, from the model ----
  function draw() {
    // Everything but the roster goes: its box is handed back to C.roster, which keeps its rows by key (a focused row
    // keeps the keyboard through a redraw).
    for (const c of [...root.children]) if (c !== rosterEl) root.removeChild(c)
    plants.clear()
    top = plantsG = memberLayer = fxArt = fxPx = skyG = null
    if (!model) return
    geo = planOf(model)
    const sc = geo.sc
    if (geo.mode === 'roster') {
      rosterEl = C.roster(root, model.crew, { cols: geo.cols, rows: geo.rows }, rosterEl)
      if (root.firstChild !== rosterEl) root.insertBefore(rosterEl, root.firstChild)
    } else if (rosterEl) {
      rosterEl.remove()
      rosterEl = null
    }
    top = svg('svg', { class: 'garden', width: r2(sc.width), height: size.h }, root)
    drawArt(top, sc)
    // A message in flight goes on in the new drawing, unless one of its two is gone.
    for (const fl of flights.splice(0)) {
      if (![fl.from, fl.to].every((k) => model.crew.some((m) => m.key === k))) continue
      fxArt.appendChild(fl.g)
      flights.push(fl)
    }
    memberLayer = svg('g', { class: 'g-members' }, top)
    fxPx = svg('g', { class: 'g-fxpx' }, top)
    const fs = Math.max(11, r2(14 * sc.s))
    svg('text', { class: 'g-youname', x: r2(X(YOU_X + E())), y: r2(Math.min(Y(241), size.h - 3)), 'font-size': fs }, memberLayer).textContent = 'YOU'
    if (sc.s >= 0.8) svg('text', { class: 'g-tag', x: r2(X(16)), y: r2(Y(11) + 2) }, memberLayer).textContent = C.ellipsize(('GREENHOUSE · ' + model.title).toUpperCase(), X(YOU_X + E() - 260), 9)
    let ci = 0
    model.crew.forEach((m, i) => {
      const isLead = geo.hasLead && i === 0
      const P = drawPlant(m)
      P.x = isLead ? LEAD_X + E() : geo.start + geo.slot * (ci++ + 0.5)
      P.two = geo.two[i]
      P.g.style.transform = 'translate(' + r2(P.x) + 'px,' + r2(P.rim) + 'px)'
      plants.set(m.key, P)
      drawMember(P, geo.mode === 'roster' ? null : geo.boxes[i])
      drawFruits(P, false)
    })
    drawSky()
    setClass()
  }

  function bee(g) {
    svg('path', { class: 'g-bwing', d: 'M -3 -8 m -3.6 0 a 3.6 6 0 1 0 7.2 0 a 3.6 6 0 1 0 -7.2 0 M 2 -8 m -3.6 0 a 3.6 6 0 1 0 7.2 0 a 3.6 6 0 1 0 -7.2 0' }, g)
    svg('ellipse', { class: 'g-bee', cx: 0, cy: 0, rx: 7.5, ry: 5.2 }, g)
    svg('path', { class: 'g-bee-stripe', d: 'M -3 -4.6 L -3 4.6 M 1.5 -5 L 1.5 5' }, g)
    svg('circle', { class: 'g-bee-head', cx: 7, cy: -0.5, r: 3.2 }, g)
    svg('rect', { class: 'g-env', x: -6.5, y: 6.5, width: 13, height: 9, rx: 1.2 }, g)
    svg('path', { class: 'g-env-flap', d: 'M -6.5 6.5 L 0 11.5 L 6.5 6.5' }, g)
  }

  function setClass() {
    if (!top) return
    top.setAttribute('class', 'garden ' + model.state + (running ? '' : ' stopped'))
    if (!motionOk()) stopFlights()
  }

  // ---- events ----
  /** Hire: the pot drops onto the bench, a seed falls in, the sprout comes up. */
  function sow(P) {
    P.seed = true
    setL(P)
    P.inn.classList.add('fresh')
    later(() => effect(svg('ellipse', { class: 'g-seed', cx: r2(P.x), cy: r2(P.rim - 112), rx: 3, ry: 4.4 }, fxArt), 1150), 350)
    later(() => {
      P.seed = false
      setL(P)
      puff(P.x, P.rim, 'soil')
    }, 1250)
    later(() => P.inn.classList.remove('fresh'), 1500)
  }
  function puff(x, y, cls) {
    if (!motionOk() || !fxArt) return
    for (let i = 0; i < 7; i++) effect(svg('circle', { class: 'g-puff ' + cls, cx: r2(x), cy: r2(y), r: 1.6, style: '--dx:' + (i - 3) * 6 + 'px;--dy:' + (-8 - (i % 3) * 6) + 'px' }, fxArt), 750)
  }
  /** The person answered: the can tips over the plant and waters it, the gardener's arm lifts. */
  function shower(P) {
    if (!motionOk() || !fxArt) return
    const g = effect(svg('g', { class: 'g-shower', transform: 'translate(' + r2(P.x + 30 * P.k) + ' ' + r2(P.rim - (P.L + U) * P.k - 26) + ')' }, fxArt), 1700)
    can(svg('g', { transform: 'rotate(-24)' }, g))
    for (let i = 0; i < 6; i++) svg('ellipse', { class: 'g-rain', cx: -26 - (i % 3) * 4, cy: -2, rx: 1.3, ry: 2.6, style: 'animation-delay:' + (0.25 + i * 0.13).toFixed(2) + 's' }, g)
    top.classList.add('pour')
    later(() => top && top.classList.remove('pour'), 1700)
  }
  /** Where a flight starts or lands (units): a plant's head. */
  function at(key) {
    const P = plants.get(key)
    if (!P) return null
    const st = P.m.status
    return { x: P.x + (st === 'waiting' ? 16 : st === 'needs-permission' ? 12 : 0) * P.k, y: P.rim - (P.L + (st === 'needs-permission' ? 0 : U + 6)) * P.k }
  }
  function flyStep() {
    raf = 0
    const now = api.now()
    for (let i = flights.length - 1; i >= 0; i--) {
      const fl = flights[i]
      const t = Math.min(1, (now - fl.t0) / FLIGHT_MS)
      const b = at(fl.to)
      const a = fl.a
      const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
      const c = { x: (a.x + b.x) / 2, y: Math.max(14, Math.min(a.y, b.y) - 30) }
      const wob = Math.sin(t * Math.PI)
      const x = (1 - e) * (1 - e) * a.x + 2 * (1 - e) * e * c.x + e * e * b.x + Math.sin(t * 15 + fl.ph) * 7 * wob
      const y = (1 - e) * (1 - e) * a.y + 2 * (1 - e) * e * c.y + e * e * b.y + Math.cos(t * 21 + fl.ph) * 6 * wob
      fl.g.setAttribute('transform', 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')')
      fl.turn.setAttribute('transform', 'scale(' + (b.x < a.x ? -1 : 1) + ' 1)')
      if (t >= 1) {
        fl.g.remove()
        flights.splice(i, 1)
      }
    }
    if (flights.length && motionOk()) raf = requestAnimationFrame(flyStep)
  }
  /** Reduced motion, or a still team: a message is a ~3 s outline on sender and receiver. */
  function outline(key) {
    if (!fxPx) return
    const P = plants.get(key)
    if (!P) return
    const box = P.at ? { x: P.at.x - 2, y: P.at.y - 2, w: P.at.w + 4, h: P.at.h + 4 } : { x: X(P.x) - 20, y: Y(P.rim - 80), w: 40, h: Y(P.rim + 30) - Y(P.rim - 80) }
    effect(svg('rect', { class: 'g-outline', x: r2(box.x), y: r2(box.y), width: r2(box.w), height: r2(box.h), rx: 4 }, fxPx), OUTLINE_MS)
  }

  function repaint(m, keys) {
    model = m
    const plan = planOf(m)
    if (!samePlan(plan, geo) || plan.mode === 'roster') return draw()
    geo = { ...geo, two: plan.two }
    m.crew.forEach((c, i) => {
      const P = plants.get(c.key)
      if (!P) return
      const was = P.status
      P.m = c
      if (keys && !keys.has(c.key) && P.two === plan.two[i]) {
        setL(P)
        return
      }
      P.two = plan.two[i]
      paint(P)
      if (was === 'needs-permission' && c.status === 'working') shower(P)
    })
  }

  return {
    build(m) {
      model = m
      stopFlights()
      draw()
    },
    layout(m) {
      // A hire or a leave: the plants that stay slide to their new places (CSS), a new one is sown.
      const before = new Map([...plants].map(([k, P]) => [k, P.x]))
      model = m
      draw()
      for (const [k, P] of plants) {
        if (before.has(k)) {
          if (motionOk() && before.get(k) !== P.x) {
            const to = P.g.style.transform
            P.g.style.transition = 'none'
            P.g.style.transform = 'translate(' + r2(before.get(k)) + 'px,' + r2(P.rim) + 'px)'
            later(() => {
              P.g.style.transition = ''
              P.g.style.transform = to
            }, 30)
          }
        } else if (P.m.status === 'starting' && motionOk()) sow(P)
      }
    },
    status(m, key) {
      repaint(m, new Set([key]))
    },
    team(m) {
      repaint(m, new Set())
      drawSky()
      setClass()
    },
    star(m, key) {
      repaint(m, new Set([key]))
      const P = plants.get(key)
      if (P) drawFruits(P, motionOk())
    },
    fly(fromKey, toKey) {
      if (!top) return
      const a = at(fromKey)
      const b = at(toKey)
      if (!a || !b) return
      if (!motionOk()) {
        outline(fromKey)
        outline(toKey)
        return
      }
      const g = effect(svg('g', { class: 'g-flight', transform: 'translate(' + r2(a.x) + ' ' + r2(a.y) + ')' }, fxArt), FLIGHT_MS + 200)
      const turn = svg('g', {}, g)
      bee(turn)
      flights.push({ g, turn, a, from: fromKey, to: toKey, t0: api.now(), ph: (hash(fromKey + toKey) % 600) / 100 })
      if (!raf) raf = requestAnimationFrame(flyStep)
    },
    got(key) {
      const P = plants.get(key)
      if (!P || !motionOk()) return
      P.g.classList.add('got')
      later(() => P.g.classList.remove('got'), 520)
      const p = at(key)
      if (p) puff(p.x, p.y, 'pollen')
    },
    resize(w, h) {
      size = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
      draw()
    },
    run(on) {
      running = !!on
      // stopped: every CSS animation of the view is held while it is not running (the panel hidden)
      if (top) top.classList.toggle('stopped', !running)
      if (!running) stopAll()
    },
    destroy() {
      running = false
      stopAll()
      while (root.firstChild) root.removeChild(root.firstChild)
      rosterEl = null
      plants.clear()
      top = null
    },
  }
}

/** The words of the strip over a paused or an ended team. */
export const halt = { paused: '‖ PAUSED — night, the garden rests', ended: '■ ENDED — the season is over' }
