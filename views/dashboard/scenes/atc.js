// Air traffic, the default dashboard view. You are the control tower: each member is a plane with its callsign, the
// lead the big gold one. Working members fly their own route under the radar sweep, waiting ones land and park at a
// gate of your terminal, one that needs you circles in a holding pattern near the tower, idle ones sit in the
// hangar. The strip board on the left keeps every member's name, state and stars in a fixed place (real flight strips).
//
// The airport is drawn in units of a 1290 x 250 field, scaled to fit the root and anchored to the bottom (extra height
// is sky); strips, callsigns and words are in real pixels above it, so text never shrinks with the art.
// Callsigns move with their planes: placeTags (pure, exported, fuzzed under node) puts each one where it covers no
// other callsign and, when it can, no plane; when a crowd leaves no free spot it falls back to a grid of cells, which
// cannot overlap. One requestAnimationFrame loop at most 30 times a second while shown and live; none while paused,
// ended, hidden or in reduced motion (then every plane sits at a fixed spot of its state).
import * as C from './common.js'

/** The field in art units: width, height, the ground's top, the tower. */
const ART = { w: 1290, h: 250, ground: 204, towerX: 1196, towerY: 150 }
/** The strip board's width in px (none beside the roster). */
const BOARD_PX = 250
/** A callsign's height in px, and the most characters of a name it shows (the strip and the roster have it all). */
export const TAG_H = 17
const CALL_CHARS = 14
const CALL_PX = 10
/** The callsign's text starts here, past its badge (centre TAG_H / 2 + 1, radius BADGE_MIN_R) and a 2 px gap. */
const CALL_X = 19
const FRAME_MS = 1000 / 30
/** Reduced motion, or a team that is not moving: a message is an outline on sender and receiver for this long. */
const OUTLINE_MS = 3000
const FLASH_MS = 900
const LEAD_COLOUR = '#e0af68'
/** Where a callsign may sit around its plane: side (1 right, -1 left, 0 centred) and the line's offset in px. */
const SPOTS = [[1, -17], [1, 17], [-1, -17], [-1, 17], [1, 0], [-1, 0], [1, -34], [-1, -34], [1, 34], [-1, 34], [0, -30], [0, 30], [1, -52], [-1, -52], [1, 52], [-1, 52]]

/**
 * The view's geometry at a size: roster or strip board (the row rule; a paused or ended team may pack rows a little
 * tighter), the art's scale s and its offset oy in px, the field's width in units, and the strips' pitch.
 */
export function geometry(n, width, height, halted = false) {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const count = Math.max(1, n)
  const f = rowFit(count, w, h, halted)
  const roster = f.mode === 'roster'
  const sceneW = roster ? Math.max(1, f.sceneWidth) : w
  const s = Math.min(sceneW / ART.w, h / ART.h)
  const board = roster ? 0 : BOARD_PX
  const W = sceneW / s
  return { w, h, f, roster, sceneW, s, oy: h - ART.h * s, W, e: W - ART.w, board, boardU: board / s, towerX: ART.towerX + (W - ART.w), pitch: roster ? 0 : Math.min(30 * s, (h - 4) / count) }
}

/**
 * The row rule as the mock-up measures it: a row's share of the art's height less its 12-unit margin, at the art's
 * scale. C.fit takes the margin in px, which put 10 + lead at 180 px into the roster about half a px early.
 */
function rowFit(count, w, h, halted) {
  const f = C.fit({ kind: 'row', n: count, width: w, height: h, halted })
  const slot = ((ART.h - 12) / count) * Math.min(w / ART.w, h / ART.h)
  if (f.mode === 'roster' && slot >= (halted ? C.SPACE.rowHalted : C.SPACE.row)) return { mode: 'full', cols: 0, slot, sceneWidth: w }
  return f
}

/** The members' label boxes in px: the strips on the board, or the roster's cells. */
export function slots(n, width, height, halted = false) {
  const g = geometry(n, width, height, halted)
  if (g.roster) return Array.from({ length: n }, (_, i) => ({ x: Math.floor(i / g.f.rows) * C.ROSTER.colPx, y: (i % g.f.rows) * C.ROSTER.rowPx, w: C.ROSTER.colPx, h: C.ROSTER.rowPx }))
  // A 3 px gap between strips: the board reads as separate strips without a loud border on each.
  return Array.from({ length: n }, (_, i) => ({ x: 4, y: 2 + i * g.pitch, w: g.board - 14, h: g.pitch - 3 }))
}

/** Boxes closer than 1 px count as touching: the drawn tags are rounded to 0.1 px, so edge to edge is not enough. */
const hit = (a, b) => a.x < b.x + b.w + 1 && b.x < a.x + a.w + 1 && a.y < b.y + b.h + 1 && b.y < a.y + a.h + 1
const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y))
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/**
 * Callsign placement, pure. items: [{ x, y, w, gap, rank, spot }] in px: the plane's centre, the tag's width, how far
 * from the centre a side tag starts, its priority (lower places first: needs you, then waiting) and the spot
 * it took last time (-1: none), so a tag stays put while it can. area: { x0, y0, x1, y1 }, where tags may go. keep:
 * boxes no tag may cover (the tower's words); bodies: the planes' boxes, aligned with items, covered only when nothing else is
 * free. Returns per item { x, y, w, h, spot, hidden }. Never two tags overlap: when a spot run fails, every tag goes
 * to the nearest free cell of a grid (cells cannot overlap); hidden only when even the grid has no cell left.
 */
export function placeTags(items, area, { keep = [], bodies = [] } = {}) {
  const order = items.map((_, i) => i).sort((a, b) => items[a].rank - items[b].rank || a - b)
  const aw = Math.max(0, area.x1 - area.x0)
  const box = (it, x, cy) => {
    const w = Math.min(it.w, aw)
    return { x: clamp(x, area.x0, area.x1 - w), y: clamp(cy - TAG_H / 2, area.y0, area.y1 - TAG_H), w, h: TAG_H }
  }
  const out = Array.from(items, () => null)
  const taken = [...keep]
  for (const i of order) {
    const it = items[i]
    let best = null
    const tries = it.spot >= 0 && it.spot < SPOTS.length ? [it.spot, ...SPOTS.keys()] : [...SPOTS.keys()]
    for (const k of tries) {
      const [side, dy] = SPOTS[k]
      const b = box(it, side > 0 ? it.x + it.gap : side < 0 ? it.x - it.gap - it.w : it.x - it.w / 2, it.y + dy)
      if (taken.some((t) => hit(t, b))) continue
      let cost = 0
      bodies.forEach((p, j) => { if (j !== i && p) cost += overlapArea(p, b) })
      if (!best || cost < best.cost) best = { b, k, cost }
      if (cost === 0) break
    }
    if (!best) return gridTags(items, order, area, keep, bodies)
    out[i] = { ...best.b, spot: best.k, hidden: false }
    taken.push(best.b)
  }
  return out
}

/** The fallback: cells as wide as the widest tag; each tag takes the free cell nearest its plane, off the tower's words. */
function gridTags(items, order, area, keep, bodies) {
  const aw = Math.max(0, area.x1 - area.x0)
  // A cell is the widest tag plus 1 px, and a row TAG_H plus 1 px: neighbours never touch.
  const cw = Math.min(aw, Math.max(1, ...items.map((it) => it.w)))
  const cols = Math.floor((aw + 1) / (cw + 1))
  const rows = Math.max(0, Math.floor((area.y1 - area.y0 + 1) / (TAG_H + 1)))
  const cells = []
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push({ x: area.x0 + c * (cw + 1), y: area.y0 + r * (TAG_H + 1), w: cw, h: TAG_H, free: true })
  const out = Array.from(items, () => null)
  for (const i of order) {
    const it = items[i]
    let best = null
    for (const cell of cells) {
      if (!cell.free) continue
      let cost = Math.hypot(cell.x + cw / 2 - it.x, cell.y + TAG_H / 2 - it.y)
      if (keep.some((k) => hit(k, cell))) cost += 1e6
      bodies.forEach((p, j) => { if (j !== i && p && hit(p, cell)) cost += 1e3 })
      if (!best || cost < best.cost) best = { cell, cost }
    }
    if (!best) { out[i] = { x: 0, y: 0, w: 0, h: 0, spot: -1, hidden: true }; continue }
    best.cell.free = false
    out[i] = { x: best.cell.x, y: best.cell.y, w: Math.min(it.w, cw), h: TAG_H, spot: -1, hidden: false }
  }
  return out
}

/** A member's colour: the lead's own, else C.hue (no two of up to ten share one; each kept while in the crew). */
const suitOf = (model, m) => (m.lead ? LEAD_COLOUR : C.hue(model, m.key))
/** The callsign's text: ★ for a coordinator, the name cut to CALL_CHARS, the stars. */
function callText(m) {
  const name = Array.from(m.name).length > CALL_CHARS ? Array.from(m.name).slice(0, CALL_CHARS - 1).join('') + '…' : m.name
  const star = m.lead || m.coordinator ? '★ ' : ''
  return { text: star + name, star, name, cut: name !== m.name, extra: C.extras(m) }
}

/** A callsign's width in px: the badge, the text and the plate's padding. */
export const callWidth = (m) => { const c = callText(m); return CALL_X + C.textWidth(c.text + c.extra, CALL_PX) + 5 }

/** A member's own places in art units: its route, gate, hangar bay, holding fix and its still spot for a hold. */
function placesOf(i, m, n, g) {
  const k = m.lead ? 0 : i
  const air0 = g.boardU + 90
  const air1 = Math.max(air0 + 60, 940 + g.e)
  const gatew = Math.max(150, n * 26)
  const gate0 = g.towerX - 30 - gatew
  return {
    route: { cx: air0 + ((k + 0.5) * (air1 - air0)) / n, cy: 74 + ((k * 2) % 5) * 22, rx: 70 + (k % 4) * 14, ry: 28 + (k % 3) * 8 },
    gate: { x: gate0 + ((i + 0.5) * gatew) / n, y: ART.ground + 1, park: -Math.PI / 2 },
    // Six bays in the hangar, one row: parked at HANGAR_SCALE they never overlap, the lead's bigger plane included.
    // The seventh member on parks on the apron just past the hangar, above the runway: a second row inside fell off
    // the scene's bottom edge below the first, or poked through the roof above it (the roof is 15 units lower at
    // the walls than at its peak).
    hangar: i < 6
      ? { x: g.boardU + 26 + i * 23.4, y: ART.ground + 25, park: 0 }
      : { x: g.boardU + 182 + ((i - 6) % 6) * 24, y: ART.ground + 5, park: 0 },
    hold: { cx: g.towerX - 190 - (i % 4) * 150, cy: 52 + (Math.floor(i / 4) % 3) * 44, r: 18 },
    // Still (reduced motion, a halted team): a row above every route's centre, one column per member.
    still: { x: g.towerX - 190 - (i % 4) * 150 - Math.floor(i / 4) * 50, y: 30 },
  }
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * The kept label elements put in the crew's order (their DOM order is the Tab order: top to bottom, also after a
 * lead change reorders the crew), without moving the focused one: a node taken out of the page loses the focus.
 */
function orderKept(parent, els) {
  const now = [...parent.children].filter((e) => els.includes(e))
  if (now.length === els.length && now.every((e, i) => e === els[i])) return
  const active = parent.ownerDocument && parent.ownerDocument.activeElement
  const k = els.indexOf(active)
  if (k < 0) { for (const e of els) parent.appendChild(e); return }
  for (let i = 0; i < k; i++) parent.insertBefore(els[i], active)
  let after = active
  for (let i = k + 1; i < els.length; i++) { parent.insertBefore(els[i], after.nextSibling); after = els[i] }
}
/** A plane parked in the hangar is drawn this much smaller (eased in over its last FINAL units of taxi). */
const HANGAR_SCALE = 0.85
const FINAL = 46

let uid = 0

export function createView(root, api) {
  const id = 'atc' + ++uid
  let model = { title: '', state: 'live', crew: [] }
  let size = { w: 800, h: 233 }
  let geo = null
  let running = false
  let raf = 0
  let last = 0
  let staticKey = ''
  let rosterEl = null
  /** The tower's words (YOU, TOWER) in px: callsigns keep off them. */
  let youBox = null
  /** Per member: its strip (the data-member element), kept across draws. */
  const strips = new Map()
  const timers = new Set()
  /** Per member: where its plane is and where it is going (kept across redraws, dropped when it leaves the crew). */
  const sim = new Map()
  /** Per member: its drawn parts and places, rebuilt by every draw. */
  let parts = new Map()

  const svgEl = C.svg('svg', { class: 'atc' }, root)
  const bg = C.svg('rect', { class: 'atc-bg', x: 0, y: 0 }, svgEl)
  const artStatic = C.svg('g', {}, svgEl)
  const artDyn = C.svg('g', {}, svgEl)
  /** The radio calls: a layer that no draw clears, for one put in again would start its animation again. */
  const artFx = C.svg('g', {}, svgEl)
  const boardG = C.svg('g', { class: 'atc-board' }, svgEl)
  const tagsG = C.svg('g', {}, svgEl)
  const fxG = C.svg('g', {}, svgEl)
  let planesG = null

  const reduced = () => !!api.reduced()
  const moving = () => running && !reduced() && model.state === 'live' && model.crew.length > 0
  const later = (f, ms) => { const t = setTimeout(() => { timers.delete(t); f() }, ms); timers.add(t) }
  const toPx = (x, y) => ({ x: x * geo.s, y: geo.oy + y * geo.s })
  function fx(parent, tag, attrs, ms) {
    const el = C.svg(tag, { ...attrs, 'data-fx': '1' }, parent)
    later(() => el.remove(), ms)
    return el
  }
  function stopAll() {
    for (const t of timers) clearTimeout(t)
    timers.clear()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    for (const el of svgEl.querySelectorAll('[data-fx]')) el.remove()
    for (const el of svgEl.querySelectorAll('.changed')) el.classList.remove('changed')
  }

  // ---- the field that does not change with the crew: sky, radar, ground, hangar, tower ----
  function drawStatic() {
    C.clear(artStatic)
    const g = geo
    artStatic.setAttribute('transform', 'translate(0 ' + g.oy.toFixed(2) + ') scale(' + g.s.toFixed(4) + ')')
    const top = -g.oy / g.s
    const defs = C.svg('defs', {}, artStatic)
    // Centred on (0, 0): the wedge is drawn round the tower inside a group moved there, and userSpaceOnUse means the
    // wedge's own coordinates (centred on the field's tower, the gradient faded out before it reached the wedge).
    const grad = C.svg('radialGradient', { id: id + '-sweep', cx: 0, cy: 0, r: 1100, gradientUnits: 'userSpaceOnUse' }, defs)
    C.svg('stop', { offset: '0', 'stop-color': '#5dff9a', 'stop-opacity': '.18' }, grad)
    C.svg('stop', { offset: '1', 'stop-color': '#5dff9a', 'stop-opacity': '0' }, grad)
    C.svg('rect', { x: g.boardU, y: top, width: Math.max(0, g.W - g.boardU), height: ART.h - top }, C.svg('clipPath', { id: id + '-air' }, defs))
    const radar = C.svg('g', { 'clip-path': 'url(#' + id + '-air)' }, artStatic)
    for (let r = 120; r < 1100; r += 120) C.svg('circle', { class: 'ring', cx: g.towerX, cy: ART.towerY, r }, radar)
    for (let a = 150; a <= 270; a += 30) {
      const rad = (a * Math.PI) / 180
      C.svg('line', { class: 'ring', x1: g.towerX, y1: ART.towerY, x2: g.towerX + Math.cos(rad) * 1100, y2: ART.towerY + Math.sin(rad) * 1100 }, radar)
    }
    // The sweep turns round the tower: drawn round (0, 0) inside a group moved there, so the rotation needs no origin.
    const at = C.svg('g', { transform: 'translate(' + g.towerX + ' ' + ART.towerY + ')' }, radar)
    const sw = C.svg('g', { class: 'sweep' }, at)
    C.svg('path', { d: 'M 0 0 L -1100 0 A 1100 1100 0 0 1 ' + (-1100 * Math.cos(0.5)).toFixed(1) + ' ' + (-1100 * Math.sin(0.5)).toFixed(1) + ' Z', fill: 'url(#' + id + '-sweep)' }, sw)
    C.svg('line', { class: 'sweep-line', x1: 0, y1: 0, x2: -1100, y2: 0 }, sw)
    C.svg('rect', { class: 'ground', x: g.boardU, y: ART.ground, width: Math.max(0, g.W - g.boardU), height: ART.h - ART.ground }, artStatic)
    const b = g.boardU
    C.svg('path', { class: 'hangar', d: 'M ' + (b + 12) + ' ' + (ART.h - 4) + ' L ' + (b + 12) + ' ' + (ART.ground + 14) + ' Q ' + (b + 84) + ' ' + (ART.ground - 16) + ' ' + (b + 156) + ' ' + (ART.ground + 14) + ' L ' + (b + 156) + ' ' + (ART.h - 4) + ' Z' }, artStatic)
    const tw = C.svg('g', { class: 'tower' }, artStatic)
    const tx = g.towerX
    const ty = ART.towerY
    C.svg('rect', { class: 'shaft', x: tx - 5, y: ty + 14, width: 10, height: ART.ground + 30 - ty - 14 }, tw)
    C.svg('path', { class: 'cab', d: 'M ' + (tx - 22) + ' ' + (ty + 14) + ' L ' + (tx - 16) + ' ' + (ty - 6) + ' L ' + (tx + 16) + ' ' + (ty - 6) + ' L ' + (tx + 22) + ' ' + (ty + 14) + ' Z' }, tw)
    C.svg('rect', { class: 'cab-glass', x: tx - 14, y: ty - 2, width: 28, height: 8 }, tw)
    C.svg('circle', { class: 'beacon', cx: tx, cy: ty - 10, r: 3.5 }, tw)
    // Words in real px: a font size in units of 1/s.
    const word = (cls, x, y, px, text) => { C.svg('text', { class: cls, x, y, 'font-size': (px / g.s).toFixed(2) }, artStatic).textContent = text }
    word('you', tx, ty + 14 + 16 / g.s, 15, 'YOU')
    if (g.s >= 0.8) {
      word('atc-tag', tx, ty + 14 + 27 / g.s, 9, 'TOWER')
      word('atc-tag', b + 84, ART.ground + 10, 9, 'HANGAR')
    }
  }

  // ---- what changes with the crew: runway and gates (sized to the crew), strips, planes, callsigns ----
  function draw() {
    const n = model.crew.length
    geo = geometry(n, size.w, size.h, model.state !== 'live')
    const g = geo
    svgEl.setAttribute('width', g.sceneW)
    svgEl.setAttribute('height', g.h)
    svgEl.setAttribute('viewBox', '0 0 ' + g.sceneW + ' ' + g.h)
    bg.setAttribute('width', g.sceneW)
    bg.setAttribute('height', g.h)
    const key = g.sceneW + '|' + g.h + '|' + g.board
    if (key !== staticKey) { staticKey = key; drawStatic() }
    svgEl.setAttribute('class', ['atc', model.state, running ? '' : 'still', reduced() ? 'reduced' : ''].filter(Boolean).join(' '))

    if (g.roster && n > 0) {
      // The current box goes in: a helper that keeps rows by key updates it in place (the focused row stays);
      // one that builds a new box gets it swapped in.
      const next = C.roster(root, model.crew, g.f, rosterEl)
      if (next !== rosterEl) {
        if (rosterEl) rosterEl.remove()
        root.insertBefore(next, svgEl)
        rosterEl = next
      }
    } else if (rosterEl) {
      rosterEl.remove()
      rosterEl = null
    }

    C.clear(artDyn)
    for (const el of [artDyn, artFx]) el.setAttribute('transform', 'translate(0 ' + g.oy.toFixed(2) + ') scale(' + g.s.toFixed(4) + ')')
    const gatew = Math.max(150, Math.max(1, n) * 26)
    const gate0 = g.towerX - 30 - gatew
    const r0 = g.boardU + 176
    const r1 = gate0 - 30
    if (r1 > r0 + 40) {
      C.svg('rect', { class: 'runway', x: r0, y: ART.ground + 14, width: r1 - r0, height: 16 }, artDyn)
      C.svg('line', { class: 'rwy-dash', x1: r0 + 20, y1: ART.ground + 22, x2: r1 - 20, y2: ART.ground + 22 }, artDyn)
      for (const x of [r0 + 4, r1 - 14]) C.svg('path', { class: 'thr', d: [0, 1, 2, 3, 4, 5].map((i) => 'M ' + x + ' ' + (ART.ground + 16.6 + i * 2.2) + ' h 10').join(' ') }, artDyn)
      if (g.s >= 0.8) C.svg('text', { class: 'atc-tag', x: (r0 + r1) / 2, y: ART.ground + 42, 'font-size': (9 / g.s).toFixed(2) }, artDyn).textContent = 'RWY 09 — 27'
    }
    C.svg('rect', { class: 'terminal', x: gate0, y: ART.ground + 2, width: gatew, height: 14, rx: 2 }, artDyn)
    if (g.s >= 0.8) C.svg('text', { class: 'atc-tag', x: gate0 + gatew / 2, y: ART.ground + 27, 'font-size': (9 / g.s).toFixed(2) }, artDyn).textContent = 'GATES'
    planesG = C.svg('g', {}, artDyn)

    // The strips are kept across draws (redrawn inside): a strip with the keyboard focus must not be replaced.
    for (const el of [...boardG.children]) if (!el.hasAttribute('data-member')) el.remove()
    for (const [k, el] of strips) if (g.roster || !model.crew.some((m) => m.key === k)) { el.remove(); strips.delete(k) }
    C.clear(tagsG)
    if (!g.roster) boardG.insertBefore(C.svg('rect', { class: 'board', x: 0, y: 0, width: g.board - 6, height: g.h }), boardG.firstChild)
    const boxes = slots(n, size.w, size.h, model.state !== 'live')
    const keys = new Set()
    parts = new Map()
    model.crew.forEach((m, i) => {
      keys.add(m.key)
      const p = { m, i, places: placesOf(i, m, Math.max(1, n), g), colour: suitOf(model, m) }
      if (!g.roster) p.strip = drawStrip(m, boxes[i])
      drawPlane(p)
      drawTag(p)
      parts.set(m.key, p)
    })
    for (const k of [...sim.keys()]) if (!keys.has(k)) sim.delete(k)
    if (!g.roster) orderKept(boardG, model.crew.map((m) => strips.get(m.key)).filter(Boolean))

    // YOU (15 px, centred, baseline 16 px under the cab) and TOWER under it.
    const you = toPx(g.towerX, ART.towerY + 14)
    youBox = { x: you.x - 22, y: you.y + 2, w: 44, h: 30 }
  }

  function drawStrip(m, box) {
    const st = C.state(m.status)
    let g = strips.get(m.key)
    if (g) C.clear(g)
    else strips.set(m.key, (g = C.svg('g', {}, boardG)))
    g.setAttribute('class', 'strip st-' + m.status)
    g.setAttribute('transform', 'translate(' + box.x + ' ' + box.y.toFixed(2) + ')')
    C.mark(g, m)
    C.place(g, box)
    C.svg('rect', { class: 'strip-bg', x: 0, y: 0, width: box.w, height: box.h, rx: 2 }, g)
    C.svg('rect', { class: 'strip-band', x: 0, y: 0, width: 4, height: box.h, fill: suitOf(model, m) }, g)
    const mid = box.h / 2
    // The badge's glyph is never under 9 px (BADGE_MIN_R); a strip too low for that shows the shape alone, at the
    // size that fits: its state word beside it says the state.
    const roomy = mid >= C.BADGE_MIN_R
    C.badgeShape(C.svg('g', { transform: 'translate(13 ' + mid.toFixed(2) + ')' }, g), m.status, roomy ? C.BADGE_MIN_R : Math.min(6, mid - 0.5), { glyph: roomy })
    const word = st.icon + ' ' + st.word
    const full = C.displayName(m)
    const room = box.w - 23 - 6 - 5 - C.textWidth(C.extras(m), CALL_PX) - C.textWidth(word, CALL_PX)
    const name = C.ellipsize(full, room, CALL_PX)
    const t = C.svg('text', { class: 'strip-text', x: 23, y: mid.toFixed(2) }, g)
    C.svg('tspan', { class: 'strip-name' }, t).textContent = name
    if (C.extras(m)) C.svg('tspan', { class: 'strip-stars' }, t).textContent = C.extras(m)
    C.svg('tspan', { class: 'strip-state', dx: 5 }, t).textContent = word
    if (name !== full) C.svg('title', {}, g).textContent = m.name
    return g
  }

  function drawPlane(p) {
    const m = p.m
    // data-hit: a click on the plane shows the member's tab (the shell listens on the root).
    p.g = C.svg('g', { class: 'plane st-' + m.status + (m.lead ? ' lead' : ''), 'data-hit': m.key }, planesG)
    p.trail = C.svg('g', { class: 'trail' }, p.g)
    p.dots = []
    for (let i = 0; i < 6; i++) p.dots.push(C.svg('circle', { r: (1.8 - i * 0.22).toFixed(2), opacity: (0.7 - i * 0.1).toFixed(2), display: 'none' }, p.trail))
    p.body = C.svg('g', {}, p.g)
    C.svg('path', { class: 'jet', fill: p.colour, d: 'M 11 0 L 5 -1.8 L 0 -9 L -3.5 -9 L -1.2 -1.8 L -7 -1.8 L -9.5 -5 L -11 -5 L -10 0 L -11 5 L -9.5 5 L -7 1.8 L -1.2 1.8 L -3.5 9 L 0 9 L 5 1.8 Z' }, p.body)
    p.scale = m.lead ? 1.35 : 1.1
  }

  function drawTag(p) {
    const m = p.m
    const c = callText(m)
    // The callsign is the plane's moving label: a click on it shows the member's tab too.
    p.block = C.svg('g', { class: 'callblock ls-' + m.status, 'data-hit': m.key }, tagsG)
    p.leader = C.svg('line', { class: 'leader' }, p.block)
    p.tag = C.svg('g', { class: 'ctag' }, p.block)
    p.w = callWidth(m)
    // The plate is TAG_H high, so the badge (its glyph at least 9 px: radius BADGE_MIN_R) fits inside it, the name after.
    C.svg('rect', { class: 'tag-plate', x: 0, y: -TAG_H / 2, width: p.w.toFixed(1), height: TAG_H, rx: 3 }, p.tag)
    const bob = C.svg('g', { class: 'badge-bob', transform: 'translate(' + (TAG_H / 2 + 1) + ' 0)' }, p.tag)
    C.badgeShape(C.svg('g', { class: 'badge-in' }, bob), m.status, C.BADGE_MIN_R)
    const t = C.svg('text', { class: 'callsign', x: CALL_X, y: 0 }, p.tag)
    if (c.star) C.svg('tspan', {}, t).textContent = c.star
    C.svg('tspan', { class: 'call-name' }, t).textContent = c.name
    if (c.extra) C.svg('tspan', { class: 'call-extra' }, t).textContent = c.extra
    if (c.cut) C.svg('title', {}, p.tag).textContent = m.name
  }

  // ---- motion ----
  function goalOf(p, s, dt) {
    const m = p.m
    const pl = p.places
    switch (m.status) {
      case 'working':
      case 'starting': {
        const r = pl.route
        s.ph += ((dt * 105) / ((r.rx + r.ry) / 2)) * (m.status === 'starting' ? 0.6 : 1)
        return { x: r.cx + Math.cos(s.ph + 0.45) * r.rx, y: r.cy + Math.sin(s.ph + 0.45) * r.ry, air: true, v: 105 }
      }
      case 'needs-permission': {
        const h = pl.hold
        s.ph += dt * 2.6
        return { x: h.cx + Math.cos(s.ph + 0.6) * h.r, y: h.cy + Math.sin(s.ph + 0.6) * h.r, air: true, v: 60 }
      }
      case 'waiting': return { ...pl.gate, air: false, v: 110 }
      case 'left': return { x: geo.boardU - 80, y: 20, air: true, v: 150 }
      default: return { ...pl.hangar, air: false, v: 110 } // idle; closed and unknown rest there too
    }
  }
  /** Where a plane sits when nothing moves: a fixed spot per member and state, none over another. */
  function stillOf(p) {
    const pl = p.places
    switch (p.m.status) {
      case 'working':
      case 'starting': return { x: pl.route.cx, y: pl.route.cy, h: 0 }
      case 'needs-permission': return { x: pl.still.x, y: pl.still.y, h: Math.PI }
      case 'waiting': return { x: pl.gate.x, y: pl.gate.y, h: pl.gate.park }
      default: return { x: pl.hangar.x, y: pl.hangar.y, h: pl.hangar.park }
    }
  }
  function simOf(p) {
    let s = sim.get(p.m.key)
    if (!s) {
      s = { x: 0, y: 0, h: 0, ph: (p.m.lead ? 0 : p.i) * 2.3, hist: [], nextHist: 0, op: 1, spot: -1, placed: false }
      sim.set(p.m.key, s)
    }
    return s
  }
  /** Every plane at once where its state puts it: on its route while live and moving, else at its still spot. */
  function snapAll() {
    for (const p of parts.values()) snap(p)
  }
  function snap(p) {
    const s = simOf(p)
    s.hist = []
    s.placed = true
    s.op = p.m.status === 'left' ? 0 : 1
    if (moving()) {
      const gl = goalOf(p, s, 0)
      s.x = gl.x
      s.y = gl.y
      s.h = gl.air ? s.ph + 0.45 + Math.PI / 2 : gl.park
    } else {
      const st = stillOf(p)
      s.x = st.x
      s.y = st.y
      s.h = st.h
    }
  }
  /** A member new since the last draw rolls out of the hangar (a hire); at a build or when still, it is just there. */
  function placeNew() {
    for (const p of parts.values()) {
      const s = simOf(p)
      if (s.placed) continue
      if (moving()) {
        s.placed = true
        s.x = geo.boardU + 40
        s.y = ART.ground + 20
        s.h = 0
        s.op = p.m.status === 'left' ? 0 : 1
      } else snap(p)
    }
  }

  function step(dt) {
    const t = api.now() / 1000
    const still = !moving()
    for (const p of parts.values()) {
      const s = simOf(p)
      if (!still && dt > 0) {
        const gl = goalOf(p, s, dt)
        const dx = gl.x - s.x
        const dy = gl.y - s.y
        const d = Math.hypot(dx, dy)
        if (!gl.air && d < FINAL) {
          // On final: glide straight in and turn to the parking heading.
          const e = Math.min(1, dt * 2.4)
          s.x += dx * e
          s.y += dy * e
          s.h += wrap(gl.park - s.h) * e
        } else {
          s.h += clamp(wrap(Math.atan2(dy, dx) - s.h), -2.4 * dt, 2.4 * dt)
          s.x += Math.cos(s.h) * gl.v * dt
          s.y += Math.sin(s.h) * gl.v * dt
        }
        if (p.m.status === 'left') s.op = Math.max(0, s.op - dt * 0.5)
        if (t > s.nextHist) {
          s.hist.unshift({ x: s.x, y: s.y })
          s.hist.length = Math.min(s.hist.length, 7)
          s.nextHist = t + 0.28
        }
      }
      p.parked = isParked(p, s)
      p.g.setAttribute('opacity', s.op.toFixed(2))
      p.body.setAttribute('transform', 'translate(' + s.x.toFixed(1) + ' ' + s.y.toFixed(1) + ') rotate(' + ((s.h * 180) / Math.PI).toFixed(1) + ') scale(' + scaleOf(p, s).toFixed(3) + ')')
      p.dots.forEach((c, i) => {
        const h = s.hist[i + 1]
        if (h && !p.parked && !still) {
          c.setAttribute('cx', h.x.toFixed(1))
          c.setAttribute('cy', h.y.toFixed(1))
          c.setAttribute('display', 'inline')
        } else c.setAttribute('display', 'none')
      })
    }
    placeCalls()
  }
  /** The plane's drawn scale: smaller as it rolls into its hangar bay (idle, closed and unknown rest there). */
  function scaleOf(p, s) {
    const st = p.m.status
    if (st === 'working' || st === 'starting' || st === 'needs-permission' || st === 'waiting' || st === 'left') return p.scale
    const at = p.places.hangar
    const f = clamp(1 - Math.hypot(at.x - s.x, at.y - s.y) / FINAL, 0, 1)
    return p.scale * (1 - (1 - HANGAR_SCALE) * f)
  }
  function isParked(p, s) {
    const st = p.m.status
    if (st === 'left') return s.op < 0.4
    if (st === 'working' || st === 'starting' || st === 'needs-permission') return false
    const at = st === 'waiting' ? p.places.gate : p.places.hangar
    return Math.hypot(at.x - s.x, at.y - s.y) < 3
  }
  /** The callsigns of the planes in the air, placed clear of each other (placeTags), with a leader to the plane. */
  function placeCalls() {
    const list = [...parts.values()].filter((p) => !p.parked)
    for (const p of parts.values()) if (p.parked) p.block.setAttribute('display', 'none')
    const rank = (p) => (p.m.status === 'needs-permission' ? 0 : p.m.status === 'waiting' ? 1 : 2)
    const items = list.map((p) => {
      const s = sim.get(p.m.key)
      const at = toPx(s.x, s.y)
      return { x: at.x, y: at.y, w: p.w, gap: 11 * p.scale * geo.s + 4, rank: rank(p), spot: s.spot }
    })
    const bodies = items.map((it, i) => { const r = 11 * list[i].scale * geo.s + 1; return { x: it.x - r, y: it.y - r, w: 2 * r, h: 2 * r } })
    const area = { x0: geo.board + 2, y0: 2, x1: geo.sceneW - 2, y1: geo.h - 2 }
    const got = placeTags(items, area, { keep: youBox ? [youBox] : [], bodies })
    got.forEach((b, i) => {
      const p = list[i]
      sim.get(p.m.key).spot = b.spot
      if (b.hidden) { p.block.setAttribute('display', 'none'); return }
      p.block.setAttribute('display', 'inline')
      const cy = b.y + TAG_H / 2
      p.tag.setAttribute('transform', 'translate(' + b.x.toFixed(1) + ' ' + cy.toFixed(1) + ')')
      const it = items[i]
      p.leader.setAttribute('x1', it.x.toFixed(1))
      p.leader.setAttribute('y1', it.y.toFixed(1))
      p.leader.setAttribute('x2', clamp(it.x, b.x, b.x + b.w).toFixed(1))
      p.leader.setAttribute('y2', clamp(it.y, cy - 6, cy + 6).toFixed(1))
    })
  }

  function loop() {
    raf = 0
    if (!moving()) return
    const t = api.now()
    if (t - last >= FRAME_MS - 1) {
      step(Math.min(0.05, (t - last) / 1000))
      last = t
    }
    raf = requestAnimationFrame(loop)
  }
  function startLoop() {
    if (raf || !moving()) return
    last = api.now()
    raf = requestAnimationFrame(loop)
  }
  function stopLoop() {
    if (raf) cancelAnimationFrame(raf)
    raf = 0
  }

  // ---- events ----
  const planeAt = (key) => {
    const s = sim.get(key)
    return s && parts.has(key) ? { x: s.x, y: s.y } : null
  }
  /** A message when nothing may move: an outline on the sender and on the receiver for about 3 s. */
  function outline(key) {
    const p = parts.get(key)
    if (!p) return
    if (p.strip) {
      const b = slots(model.crew.length, size.w, size.h, model.state !== 'live')[p.i]
      fx(fxG, 'rect', { class: 'atc-outline', x: b.x - 2, y: (b.y - 1).toFixed(1), width: b.w + 4, height: (b.h + 2).toFixed(1), rx: 3 }, OUTLINE_MS)
    }
    const s = sim.get(key)
    if (s && s.op > 0) {
      const at = toPx(s.x, s.y)
      fx(fxG, 'circle', { class: 'atc-outline', cx: at.x.toFixed(1), cy: at.y.toFixed(1), r: Math.max(10, 16 * geo.s) }, OUTLINE_MS)
    }
  }
  function ripple(at) {
    fx(artFx, 'circle', { class: 'radio', cx: at.x.toFixed(1), cy: at.y.toFixed(1), r: 4 }, 1000)
  }

  return {
    build(m) {
      model = m
      sim.clear()
      stopAll()
      draw()
      snapAll()
      step(0)
      startLoop()
    },
    layout(m) {
      model = m
      const was = [...parts.keys()].join()
      draw()
      // A place goes by the order in the crew. Where nothing moves nobody flies to a new one, so all are put there.
      if (!moving() && [...parts.keys()].join() !== was) snapAll()
      else placeNew()
      step(0)
      // The crew may have grown from empty: the loop stopped itself then, so start it again.
      startLoop()
    },
    status(m, key) {
      model = m
      draw()
      placeNew()
      const p = parts.get(key)
      if (p && !moving()) snap(p)
      if (p && p.strip && running && !reduced()) {
        p.strip.classList.add('changed')
        later(() => { const q = parts.get(key); if (q && q.strip) q.strip.classList.remove('changed') }, FLASH_MS)
      }
      step(0)
      startLoop()
    },
    team(m) {
      model = m
      draw()
      placeNew()
      if (!moving()) C.clear(artFx)
      if (m.state === 'ended') { snapAll(); for (const el of svgEl.querySelectorAll('[data-fx]')) el.remove() }
      step(0)
      if (moving()) startLoop()
      else stopLoop()
    },
    fly(from, to) {
      if (!running || !geo) return
      if (!moving()) {
        outline(from)
        outline(to)
        return
      }
      const a = planeAt(from)
      const b = planeAt(to)
      if (!a || !b) return
      ripple(a)
      fx(artFx, 'line', { class: 'radio-link', x1: a.x.toFixed(1), y1: a.y.toFixed(1), x2: b.x.toFixed(1), y2: b.y.toFixed(1) }, 1300)
      later(() => { const c = planeAt(to); if (c && moving()) ripple(c) }, 650)
    },
    got() {},
    star(m, key) {
      model = m
      draw()
      placeNew()
      step(0)
      startLoop()
      const s = sim.get(key)
      if (!s || !moving()) return
      const at = toPx(s.x, s.y)
      // The person's star is ✦ (★ is the lead's mark).
      fx(fxG, 'text', { class: 'starpop', x: at.x.toFixed(1), y: (at.y - 10).toFixed(1) }, 1700).textContent = '✦'
    },
    resize(w, h) {
      size = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
      draw()
      // The planes jump to their places, away from the ends of a call.
      C.clear(artFx)
      snapAll()
      step(0)
    },
    run(on) {
      running = !!on
      if (!running) stopAll()
      svgEl.classList.toggle('still', !running)
      if (running) {
        step(0)
        startLoop()
      }
    },
    destroy() {
      running = false
      stopAll()
      svgEl.remove()
      if (rosterEl) rosterEl.remove()
      rosterEl = null
      sim.clear()
      strips.clear()
    },
  }
}

/** The words of the strip over a paused or an ended team. */
export const halt = { paused: '‖ PAUSED — ground stop, all traffic holds', ended: '■ ENDED — airport closed' }
