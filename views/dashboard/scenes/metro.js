// Metro map. Each member is a train on its own coloured line, named on the left with its state; the lead's line is the
// thick gold one. Every line runs into one interchange: YOU. A working train runs its line, stopping at its stations; a
// waiting one runs express to your station and waits at the platform; one that needs you stops at the red
// signal at the end of its line; an idle one goes back to its depot and stays still there. A star (✦, the person's;
// ★ is the lead's) stamps a station where the train was. The labels never move: one fixed row per member, which is
// why this view reads best at a glance.
//
// Laid out in real pixels from the root's size: rows down the height, the lanes and the hub across the width, sizes of
// trains and stops scaled with the scene (s), text always in px. One requestAnimationFrame loop at most 30 times a
// second while shown and live; none while paused, ended, hidden or in reduced motion (trains at a fixed spot each).
import * as C from './common.js'

/** The mock-up's field (1290 x 250): sizes scale with the scene against it. */
const ART = { w: 1290, h: 250 }
const FRAME_MS = 1000 / 30
const FLIGHT_MS = 1400
const OUTLINE_MS = 3000
/** A train's speed in field units a second: working (stop to stop), and express (to the hub, the depot, a signal). */
const SPEED = { working: 150, express: 260 }
/** The most starred stations a line shows (the label counts them all: ✦ n). */
const STAR_MARKS = 6
const LEAD_COLOUR = '#e0af68'

/**
 * The view's geometry at a size: roster or rows (the row rule, the same paused or live, so a halt never swaps the
 * labels for a roster), the scale s, the rows, the hub and each line's polyline in px.
 */
export function geometry(n, width, height) {
  const h = Math.max(1, height)
  const count = Math.max(1, n)
  const f = rowFit(count, Math.max(1, width), h)
  const roster = f.mode === 'roster'
  const w = roster ? Math.max(1, f.sceneWidth) : Math.max(1, width)
  const s = Math.min(w / ART.w, h / ART.h)
  const rowH = (h - 12) / count
  const hubX = w - 160 * s
  const hubY = (h * 128) / ART.h
  const gap = Math.min(13 * s, (h - 40) / count)
  const rows = Array.from({ length: count }, (_, i) => ({ y: 6 + (i + 0.5) * rowH, ty: hubY + (i - (count - 1) / 2) * gap }))
  const bend = Math.max(0, ...rows.map((r) => Math.abs(r.ty - r.y)))
  const xh = Math.max(60, Math.min(w - 430 * s, hubX - bend - 20 * s))
  // The name column: room for a 10-character name with its stars beside the longest state word ("◆ waiting for
  // input"), at every width: at 215 px an 800 px panel cut short names to "dev-…" (the mock-up shows them whole).
  const x0 = roster ? 40 : Math.max(120, Math.min(xh - 160, 250))
  // Rows under 24 px have no room for the badge above the train: it rides ahead of it instead.
  return { w, h, f, roster, s, rowH, hubX, hubY, gap, rows, x0, xh, stop: 140 * s, tight: rowH < 24 }
}

/**
 * The row rule as the mock-up measures it: a row's share of the art's height less its 12-unit margin, at the art's
 * scale (the same live or halted here). C.fit takes the margin in px, which put 10 + lead at 180 px into the roster
 * about half a px early.
 */
function rowFit(count, w, h) {
  const f = C.fit({ kind: 'row', n: count, width: w, height: h })
  const slot = ((ART.h - 12) / count) * Math.min(w / ART.w, h / ART.h)
  if (f.mode === 'roster' && slot >= C.SPACE.row) return { mode: 'full', cols: 0, slot, sceneWidth: w }
  return f
}

/** The members' label boxes in px: one row each in the name column, or the roster's cells. */
export function slots(n, width, height) {
  const g = geometry(n, width, height)
  if (g.roster) return Array.from({ length: n }, (_, i) => ({ x: Math.floor(i / g.f.rows) * C.ROSTER.colPx, y: (i % g.f.rows) * C.ROSTER.rowPx, w: C.ROSTER.colPx, h: C.ROSTER.rowPx }))
  return Array.from({ length: n }, (_, i) => ({ x: 2, y: 6 + i * g.rowH, w: g.x0 - 8, h: g.rowH - 1 }))
}

/** A polyline: its points, length, and the point (with the heading in degrees) at a distance along it. */
function polyline(pts) {
  const segs = []
  let len = 0
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    segs.push({ a: pts[i - 1], b: pts[i], at: len, l })
    len += l
  }
  return {
    len,
    d: 'M ' + pts.map((p) => p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' L '),
    at(dist) {
      const d = Math.max(0, Math.min(len, dist))
      const sg = segs.find((x) => d <= x.at + x.l) || segs[segs.length - 1]
      if (!sg || sg.l === 0) return { x: pts[0].x, y: pts[0].y, ang: 0 }
      const t = (d - sg.at) / sg.l
      return { x: sg.a.x + (sg.b.x - sg.a.x) * t, y: sg.a.y + (sg.b.y - sg.a.y) * t, ang: (Math.atan2(sg.b.y - sg.a.y, sg.b.x - sg.a.x) * 180) / Math.PI }
    },
  }
}

/** The person's star (✦, a four-point sparkle; ★ is the lead's) as a shape: the glyph renders too small in most fonts. */
function sparkle(parent, x, y, r, cls) {
  const k = r * 0.22
  const d = 'M 0 ' + -r + ' Q ' + k + ' ' + -k + ' ' + r + ' 0 Q ' + k + ' ' + k + ' 0 ' + r + ' Q ' + -k + ' ' + k + ' ' + -r + ' 0 Q ' + -k + ' ' + -k + ' 0 ' + -r + ' Z'
  const g = C.svg('g', { class: cls, transform: 'translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')' }, parent)
  C.svg('path', { d }, g)
  C.svg('title', {}, g).textContent = '✦'
  return g
}

/** A line's colour: the lead's own, else C.hue (no two of up to ten share one; each kept while in the crew). */
const colourOf = (model, m) => (m.lead ? LEAD_COLOUR : C.hue(model, m.key))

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

let uid = 0

export function createView(root, api) {
  const id = 'metro' + ++uid
  let model = { title: '', state: 'live', crew: [] }
  let size = { w: 800, h: 233 }
  let geo = null
  let running = false
  let raf = 0
  let last = 0
  let rosterEl = null
  const timers = new Set()
  /** Per member: the train's place along its line, its direction and goal, its starred stations (kept across draws). */
  const sim = new Map()
  /** Keys drawn last time: a key new since then is a hire, and its line is drawn in. */
  let seen = new Set()
  let parts = new Map()
  const flights = []

  const svgEl = C.svg('svg', { class: 'metro' }, root)
  const defs = C.svg('defs', {}, svgEl)
  const pat = C.svg('pattern', { id: id + '-grid', width: 30, height: 30, patternUnits: 'userSpaceOnUse' }, defs)
  C.svg('path', { d: 'M 30 0 L 0 0 0 30', fill: 'none', stroke: '#1a1e33', 'stroke-width': 1 }, pat)
  const bg = C.svg('rect', { class: 'metro-bg', x: 0, y: 0 }, svgEl)
  const grid = C.svg('rect', { x: 0, y: 0, fill: 'url(#' + id + '-grid)' }, svgEl)
  const titleEl = C.svg('text', { class: 'metro-title' }, svgEl)
  const linesG = C.svg('g', {}, svgEl)
  const hubG = C.svg('g', {}, svgEl)
  const labelsG = C.svg('g', {}, svgEl)
  /** The name labels (the data-member elements), kept across draws: one with the keyboard focus must not be replaced. */
  const namesG = C.svg('g', {}, svgEl)
  const names = new Map()
  const trainsG = C.svg('g', {}, svgEl)
  const fxG = C.svg('g', {}, svgEl)

  const reduced = () => !!api.reduced()
  const moving = () => running && !reduced() && model.state === 'live' && model.crew.length > 0
  const later = (f, ms) => { const t = setTimeout(() => { timers.delete(t); f() }, ms); timers.add(t) }
  function fx(tag, attrs, ms, parent = fxG) {
    const el = C.svg(tag, { ...attrs, 'data-fx': '1' }, parent)
    if (ms) later(() => el.remove(), ms)
    return el
  }
  function stopAll() {
    for (const t of timers) clearTimeout(t)
    timers.clear()
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    flights.length = 0
    for (const el of svgEl.querySelectorAll('[data-fx]')) el.remove()
    for (const el of svgEl.querySelectorAll('.got')) el.classList.remove('got')
  }

  function draw() {
    const n = model.crew.length
    geo = geometry(n, size.w, size.h)
    const g = geo
    svgEl.setAttribute('width', g.w)
    svgEl.setAttribute('height', g.h)
    svgEl.setAttribute('viewBox', '0 0 ' + g.w + ' ' + g.h)
    for (const r of [bg, grid]) { r.setAttribute('width', g.w); r.setAttribute('height', g.h) }
    svgEl.setAttribute('class', ['metro', model.state, g.s < 0.8 ? 'tiny' : '', running ? '' : 'still', reduced() ? 'reduced' : ''].filter(Boolean).join(' '))
    titleEl.setAttribute('x', g.w - 10)
    titleEl.setAttribute('y', g.h - 8)
    titleEl.textContent = model.title ? 'TEAM METRO · ' + model.title : 'TEAM METRO'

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

    for (const el of [linesG, hubG, labelsG, trainsG]) C.clear(el)
    for (const [k, el] of names) if (g.roster || !model.crew.some((m) => m.key === k)) { el.remove(); names.delete(k) }
    const boxes = slots(n, size.w, size.h)
    const keys = new Set()
    const fresh = new Set()
    parts = new Map()
    model.crew.forEach((m, i) => {
      keys.add(m.key)
      if (seen.size && !seen.has(m.key)) fresh.add(m.key)
      const p = drawLine(m, i, boxes[i], fresh.has(m.key))
      parts.set(m.key, p)
    })
    seen = keys
    if (!g.roster) orderKept(namesG, model.crew.map((m) => names.get(m.key)).filter(Boolean))
    for (const k of [...sim.keys()]) if (!keys.has(k)) sim.delete(k)
    drawHub(n)
  }

  function drawLine(m, i, box, fresh) {
    const g = geo
    const r = g.rows[i]
    const colour = colourOf(model, m)
    const path = polyline([{ x: g.x0, y: r.y }, { x: g.xh, y: r.y }, { x: g.xh + Math.abs(r.ty - r.y), y: r.ty }, { x: g.hubX + 12 * g.s, y: r.ty }])
    const hz = g.xh - g.x0
    const stops = []
    for (let x = 0; x <= hz + 0.5; x += g.stop) stops.push(x)
    const p = { m, i, path, hz, stops, colour, y: r.y }
    const lg = C.svg('g', { class: 'line st-' + m.status + (m.lead ? ' lead' : '') }, linesG)
    const track = C.svg('path', { class: 'track', d: path.d, stroke: colour, 'stroke-width': Math.max(2, (m.lead ? 7 : 5) * g.s).toFixed(2) }, lg)
    if (fresh && !reduced()) {
      track.classList.add('drawin')
      track.style.setProperty('--len', path.len.toFixed(0))
    }
    for (const sx of stops) C.svg('circle', { class: 'stop', cx: (g.x0 + sx).toFixed(1), cy: r.y.toFixed(1), r: Math.max(2, (m.lead ? 4.5 : 3.6) * g.s).toFixed(2) }, lg)
    p.starsG = C.svg('g', {}, lg)
    C.svg('rect', { class: 'depot', x: (g.x0 - 10 * g.s - Math.max(3, 6 * g.s)).toFixed(1), y: (r.y - Math.min(9 * g.s, g.rowH / 2 - 1)).toFixed(1), width: Math.max(3, 6 * g.s).toFixed(1), height: Math.min(18 * g.s, g.rowH - 2).toFixed(1), rx: 1.5 }, lg)
    const sig = path.at(hz - 6 * g.s)
    const sg = C.svg('g', { class: 'signal', transform: 'translate(' + sig.x.toFixed(1) + ' ' + (sig.y - Math.min(11 * g.s, g.rowH / 2)).toFixed(1) + ')' }, lg)
    C.svg('rect', { class: 'post', x: -1, y: 0, width: 2, height: Math.max(4, 9 * g.s).toFixed(1) }, sg)
    C.svg('circle', { class: 'lamp', cy: -1, r: Math.max(2.5, 4.2 * g.s).toFixed(2) }, sg)
    // The member's fixed row: its line's colour, then the label (name, marks, state) on its plate.
    C.svg('circle', { class: 'line-dot', cx: 12, cy: r.y.toFixed(1), r: Math.max(3, Math.min(6, g.rowH / 2 - 1)).toFixed(1), fill: colour }, labelsG)
    if (!g.roster) {
      let lab = names.get(m.key)
      if (lab) C.clear(lab)
      else names.set(m.key, (lab = C.svg('g', {}, namesG)))
      lab.setAttribute('class', 'mlabel')
      C.mark(lab, m)
      C.place(lab, box)
      const st = C.state(m.status)
      const word = st.icon + ' ' + st.word
      const maxPx = g.x0 - 30 - 5 - C.textWidth(word, C.PX.word)
      C.label(C.svg('g', {}, lab), m, { x: 24, y: r.y + 4, inline: true, maxPx: Math.max(40, maxPx) })
    }
    // The train: a car in the line's colour with its state badge riding above it (ahead of it in tight rows).
    // data-hit: a click on the train shows the member's tab (the shell listens on the root).
    p.tr = C.svg('g', { class: 'train st-' + m.status, 'data-hit': m.key }, trainsG)
    p.car = C.svg('g', {}, p.tr)
    const ts = Math.max(0.55, Math.min(1.1, g.s))
    p.carRect = C.svg('rect', { class: 'car', x: -13 * ts, y: -6 * ts, width: 26 * ts, height: 12 * ts, rx: 6 * ts, fill: colour }, p.car)
    for (const wx of [-7, -1, 5]) C.svg('rect', { class: 'win', x: wx * ts, y: -3 * ts, width: 4 * ts, height: 4 * ts, rx: 1 }, p.car)
    p.badge = C.svg('g', {}, p.tr)
    const bob = C.svg('g', { class: 'badge-bob' }, p.badge)
    // In tight rows a 9 px glyph's badge (BADGE_MIN_R) would cover the rows beside it: the shape alone there, at the
    // size that fits; the row's label beside the line says the state in words.
    C.badgeShape(C.svg('g', { class: 'badge-in' }, bob), m.status, g.tight ? Math.max(4.5, Math.min(6, g.rowH / 2 - 0.5)) : 7, { glyph: !g.tight })
    p.ts = ts
    const s = simOf(p)
    // One who left fades. A redraw makes the train anew, so its fade goes on from where it was.
    if (m.status === 'left') p.tr.style.animationDelay = (s.leftAt ??= api.now()) - api.now() + 'ms'
    // Starred stations: where the train was when each star came (kept), else the line's stations in turn.
    const marks = Math.min(m.stars || 0, STAR_MARKS)
    while (s.starAt.length < marks) s.starAt.push(stops.length > 1 ? stops[Math.min(stops.length - 1, s.starAt.length + 1)] / hz : 0)
    s.starAt.length = Math.min(s.starAt.length, marks)
    const sr = Math.max(5, Math.min(8, g.rowH / 2.5))
    for (const f of s.starAt) sparkle(p.starsG, g.x0 + f * hz, r.y, sr, 'mstar')
    return p
  }

  function drawHub(n) {
    const g = geo
    const span = (Math.max(1, n) - 1) * g.gap
    const top = g.hubY - span / 2 - 14 * g.s
    C.svg('rect', { class: 'hub', x: (g.hubX - 4 * g.s).toFixed(1), y: top.toFixed(1), width: (34 * g.s).toFixed(1), height: (span + 28 * g.s).toFixed(1), rx: (17 * g.s).toFixed(1) }, hubG)
    const tx = g.hubX + 34 * g.s
    C.svg('text', { class: 'hub-name', x: tx.toFixed(1), y: (g.hubY + 2).toFixed(1), 'font-size': Math.max(13, Math.round(20 * g.s)) }, hubG).textContent = 'YOU'
    C.svg('text', { class: 'hub-sub', x: tx.toFixed(1), y: (g.hubY + 16).toFixed(1) }, hubG).textContent = 'interchange'
  }

  // ---- motion ----
  function simOf(p) {
    let s = sim.get(p.m.key)
    if (!s) {
      s = { pos: 0, dir: 1, goal: 0, dwell: 0, starAt: [], placed: false, status: null }
      sim.set(p.m.key, s)
    }
    return s
  }
  function waitingBefore(p) {
    let k = 0
    for (const q of parts.values()) if (q.m.status === 'waiting' && q.i < p.i) k++
    return k
  }
  function goalOf(p, s) {
    const g = geo
    switch (p.m.status) {
      // Trains waiting for you fan out along their platforms instead of piling up on one spot.
      case 'waiting': return Math.max(p.hz, p.path.len - 16 * p.ts - waitingBefore(p) * 36 * p.ts)
      case 'needs-permission': return Math.max(0, p.hz - 30 * g.s)
      case 'working': {
        const ahead = s.dir > 0 ? p.stops.find((x) => x > s.pos + 1) : [...p.stops].reverse().find((x) => x < s.pos - 1)
        if (ahead !== undefined) return ahead
        s.dir = -s.dir // the end of the line: turn round
        const back = s.dir > 0 ? p.stops.find((x) => x > s.pos + 1) : [...p.stops].reverse().find((x) => x < s.pos - 1)
        return back === undefined ? s.pos : back
      }
      default: return 0 // idle, starting, left, closed, unknown: the depot
    }
  }
  /** Where a train sits when nothing moves: a working one at a station of its own (by row), the rest at their goal. */
  function stillOf(p, s) {
    // Never stop 0: that is the depot, where an idle train sits.
    if (p.m.status === 'working') return p.stops.length > 1 ? p.stops[1 + (p.i % (p.stops.length - 1))] : 0
    return goalOf(p, s)
  }
  function snap(p) {
    const s = simOf(p)
    s.placed = true
    s.status = p.m.status
    s.dir = 1
    s.pos = stillOf(p, s)
    s.goal = moving() ? goalOf(p, s) : s.pos
    s.dwell = 0
  }
  function placeAll({ all = false } = {}) {
    for (const p of parts.values()) {
      const s = simOf(p)
      if (all || !s.placed) {
        // A hire comes out of its depot; anything else (a build, a still view) is at its spot at once.
        if (!all && moving()) { s.placed = true; s.pos = 0; s.status = p.m.status; s.goal = goalOf(p, s) } else snap(p)
      } else if (s.status !== p.m.status) {
        s.status = p.m.status
        s.dwell = 0
        if (moving()) { if (p.m.status === 'working' && s.pos > p.hz + 2) s.dir = -1; s.goal = goalOf(p, s) } else snap(p)
      } else if (p.m.status !== 'working') {
        // Another's hire, leave or change of state moves the platforms: the train follows its own.
        const there = s.pos === s.goal
        s.goal = goalOf(p, s)
        if (there && !moving()) s.pos = s.goal
      }
      if (s.pos > p.path.len) s.pos = p.path.len
    }
  }

  function step(dt) {
    const t = api.now() / 1000
    const go = moving() && dt > 0
    for (const p of parts.values()) {
      const s = simOf(p)
      if (go && s.dwell <= t) {
        const sp = (p.m.status === 'working' ? SPEED.working : SPEED.express) * geo.s
        const d = s.goal - s.pos
        if (Math.abs(d) <= sp * dt || Math.abs(d) < 0.5) {
          s.pos = s.goal
          if (p.m.status === 'working') {
            s.dwell = t + 0.5 + ((p.i * 7 + Math.round(s.pos)) % 7) / 10
            s.goal = goalOf(p, s)
          }
        } else s.pos += Math.sign(d) * sp * dt
      }
      const at = p.path.at(s.pos)
      p.car.setAttribute('transform', 'translate(' + at.x.toFixed(1) + ' ' + at.y.toFixed(1) + ') rotate(' + at.ang.toFixed(1) + ')')
      p.badge.setAttribute('transform', 'translate(' + (at.x + (geo.tight ? 22 * p.ts : 0)).toFixed(1) + ' ' + (geo.tight ? at.y : Math.max(9, at.y - 16 * p.ts)).toFixed(1) + ')')
    }
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i]
      f.t += dt / (FLIGHT_MS / 1000)
      const a = parts.get(f.from)
      const b = parts.get(f.to)
      if (f.t >= 1 || !a || !b) {
        f.g.remove()
        flights.splice(i, 1)
        continue
      }
      const e = f.t < 0.5 ? 2 * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 2) / 2
      // A message hops from one train to the other, on the other's current spot.
      const pa = f.a
      const pb = b.path.at(simOf(b).pos)
      const c = { x: (pa.x + pb.x) / 2, y: Math.min(pa.y, pb.y) - 30 * geo.s - 10 }
      const q = { x: (1 - e) * (1 - e) * pa.x + 2 * (1 - e) * e * c.x + e * e * pb.x, y: (1 - e) * (1 - e) * pa.y + 2 * (1 - e) * e * c.y + e * e * pb.y }
      f.g.setAttribute('transform', 'translate(' + q.x.toFixed(1) + ' ' + q.y.toFixed(1) + ')')
    }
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

  /** A message when nothing may move: an outline on the sender's and the receiver's rows for ~3 s. */
  function outline(key) {
    const p = parts.get(key)
    if (!p) return
    // The row's label (the name column; beside a roster, the line's start up to the train).
    const w = geo.roster ? Math.max(0, p.path.at(simOf(p).pos).x - geo.x0 + 20) + geo.x0 : geo.x0 - 6
    fx('rect', { class: 'metro-outline', x: 2, y: (p.y - geo.rowH / 2 + 0.5).toFixed(1), width: Math.max(20, w).toFixed(1), height: Math.max(4, geo.rowH - 1).toFixed(1), rx: 3 }, OUTLINE_MS)
    const at = p.path.at(simOf(p).pos)
    fx('circle', { class: 'metro-outline', cx: at.x.toFixed(1), cy: at.y.toFixed(1), r: (14 * p.ts).toFixed(1) }, OUTLINE_MS)
  }

  function redraw() {
    draw()
    placeAll()
    step(0)
    // The crew may have grown from empty: the loop stopped itself then, so start it again (a no-op when running).
    startLoop()
  }

  return {
    build(m) {
      model = m
      sim.clear()
      stopAll()
      seen = new Set()
      draw()
      placeAll({ all: true })
      step(0)
      startLoop()
    },
    layout(m) { model = m; redraw() },
    status(m) { model = m; redraw() },
    team(m) {
      model = m
      if (m.state !== 'live') {
        flights.length = 0
        for (const el of svgEl.querySelectorAll('[data-fx]')) if (m.state === 'ended' || el.classList.contains('mflight')) el.remove()
      }
      draw()
      placeAll({ all: m.state === 'ended' })
      step(0)
      if (moving()) startLoop()
      else if (raf) {
        cancelAnimationFrame(raf)
        raf = 0
      }
    },
    fly(from, to) {
      if (!running || !geo) return
      if (!moving()) {
        outline(from)
        outline(to)
        return
      }
      const a = parts.get(from)
      if (!a || !parts.get(to)) return
      const g = fx('g', { class: 'mflight' }, 0)
      C.svg('rect', { x: -7, y: -5, width: 14, height: 10, rx: 1.5 }, g)
      C.svg('path', { d: 'M -7 -5 L 0 1 L 7 -5' }, g)
      flights.push({ from, to, t: 0, g, a: a.path.at(simOf(a).pos) })
      // Only frames move and end a flight: without one its data-fx would stay for good.
      startLoop()
    },
    got(key) {
      const p = parts.get(key)
      if (!p || !moving()) return
      p.carRect.classList.add('got')
      later(() => { const q = parts.get(key); if (q) q.carRect.classList.remove('got') }, 520)
    },
    star(m, key) {
      const p = parts.get(key)
      // The star is stamped where the train is now, and stays: the run's highlights remain on the map.
      if (p) {
        const s = simOf(p)
        const at = Math.max(0, Math.min(1, s.pos / Math.max(1, p.hz)))
        // The shell may have laid out the new count already (a padded station for the new star, or the cap): then
        // the newest mark moves to the train; else the train's spot is the new mark (the redraw trims to the count).
        const c = m.crew.find((x) => x.key === key)
        const marks = Math.min((c && c.stars) || 0, STAR_MARKS)
        if (s.starAt.length > 0 && s.starAt.length >= marks) s.starAt[s.starAt.length - 1] = at
        else s.starAt.push(at)
      }
      model = m
      redraw()
      const q = parts.get(key)
      if (q && moving()) {
        const s = simOf(q)
        const f = s.starAt.length ? s.starAt[s.starAt.length - 1] : 0
        const el = sparkle(fxG, geo.x0 + f * q.hz, q.y, Math.max(5, Math.min(8, geo.rowH / 2.5)), 'mstar fresh')
        el.setAttribute('data-fx', '1')
        later(() => el.remove(), 700)
      }
    },
    resize(w, h) {
      size = { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) }
      draw()
      placeAll({ all: true })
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
      names.clear()
    },
  }
}

/** The words of the strip over a paused or an ended team. */
export const halt = { paused: '‖ PAUSED — service suspended', ended: '■ ENDED — end of service' }
