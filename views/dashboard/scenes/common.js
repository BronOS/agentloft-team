// What every scene shares: svg(), the states as shapes and words, the state badge, member labels with their plates, the
// compact roster and the space rule (fit). Pure where it can be; the rest goes through the global document (the page's, or
// the fake one in tests).

export const SVG_NS = 'http://www.w3.org/2000/svg'

/** Text sizes in screen pixels: names, state words, and the floor nothing goes under. */
export const PX = { name: 11, word: 10, min: 9 }
/** The badge's glyph is r * 1.2 high, so this radius (px) keeps it at PX.min. */
export const BADGE_MIN_R = PX.min / 1.2
/** A character is about this wide in em, for measuring labels without a layout (and in tests). */
const CHAR_EM = 0.6
/** The roster: one row per member, this tall, columns this wide. */
export const ROSTER = { rowPx: 13, colPx: 198 }
/** The space rule: a column view needs this much per member for one-line labels, else two lines, else the roster;
 *  a row view needs rows this tall. */
export const SPACE = { oneLine: 110, twoLines: 64, row: 13, rowHalted: 11.5 }
/** The members' colours (suits, lines, planes, fish, pots), one per member up to ten; the lead has its own. */
export const SUITS = ['#5b7fd6', '#9a6fd6', '#3fa7c4', '#d6834a', '#4fb59b', '#c95a72', '#b8953e', '#6f9e4a', '#7f86a8', '#c47ab0']
/** State colours for the scenes (fixed dark art). Never the only signal: every state also has a shape and a word. */
export const COLOURS = { working: '#7aa2f7', waiting: '#9ece6a', 'needs-permission': '#e0af68', idle: '#7a82a8', starting: '#7a82a8', left: '#7a82a8', closed: '#7a82a8', unknown: '#7a82a8' }

/**
 * Each state as { icon, word, shape, glyph }: agentloft's own word for it, an icon beside the word, and the badge's shape
 * with its glyph, so that no state rests on a colour. `idle` is the crew of an ended team, at rest; `left` a member on its
 * way out. starting has "…" in its dashed ring, so it is not idle's twin.
 */
const STATES = {
  working: { icon: '▶', word: 'working', shape: 'filled', glyph: '▶' },
  waiting: { icon: '◆', word: 'waiting', shape: 'ring', glyph: '✓' },
  'needs-permission': { icon: '⚠', word: 'needs you', shape: 'square', glyph: '!' },
  idle: { icon: '○', word: 'idle', shape: 'dashed', glyph: '' },
  starting: { icon: '…', word: 'starting', shape: 'dashed', glyph: '…' },
  closed: { icon: '✕', word: 'exited', shape: 'gone', glyph: '✕' },
  left: { icon: '–', word: 'left', shape: 'gone', glyph: '✕' },
  unknown: { icon: '?', word: 'unknown', shape: 'unknown', glyph: '?' },
}
export const state = (status) => (Object.hasOwn(STATES, status) ? STATES[status] : STATES.unknown)

export function svg(tag, attrs, parent) {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) el.setAttribute(k, String(v))
  if (parent) parent.appendChild(el)
  return el
}
function html(tag, cls, parent) {
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (parent) parent.appendChild(el)
  return el
}
export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild) }

/**
 * The state badge in g (a fresh group each call: its old content goes): filled circle (working), ring (waiting),
 * rounded square (needs you), dashed ring (idle, starting with "…"), a cross (gone), "?" (unknown). r is the
 * radius in the caller's units (8 for about 16 px); u is one screen pixel in those units (as for label). The glyph is
 * never under PX.min (9 px, the readability floor), so the radius is at least BADGE_MIN_R px: the glyph must fit its
 * shape. glyph: false draws the shape alone, at the radius asked (where a word beside it says the state and there is
 * no room for a 9 px glyph: the roster). Returns the shape's name.
 */
export function badgeShape(g, status, r = 8, { u = 1, glyph = true } = {}) {
  clear(g)
  if (glyph) r = Math.max(r, BADGE_MIN_R * (u > 0 ? u : 1))
  const st = state(status)
  const c = COLOURS[status] || COLOURS.unknown
  g.setAttribute('data-shape', st.shape)
  if (st.shape === 'filled') svg('circle', { r, fill: c, stroke: '#0c0e1a' }, g)
  else if (st.shape === 'ring') svg('circle', { r: r * 0.94, fill: '#0b1a30', stroke: c, 'stroke-width': r * 0.32 }, g)
  else if (st.shape === 'square') svg('rect', { x: -r, y: -r, width: 2 * r, height: 2 * r, rx: r / 2, fill: c, stroke: '#0c0e1a' }, g)
  else if (st.shape === 'dashed') svg('circle', { r: r * 0.94, fill: '#0b0d17', stroke: c, 'stroke-width': r / 4, 'stroke-dasharray': '3 3' }, g)
  else if (st.shape === 'unknown') svg('circle', { r: r * 0.94, fill: '#0b0d17', stroke: c, 'stroke-width': r / 4 }, g)
  // gone has no shape of its own but its glyph: without the glyph, the cross is drawn as two strokes
  if (st.shape === 'gone' && !glyph) {
    const k = r * 0.6
    svg('path', { d: 'M ' + -k + ' ' + -k + ' L ' + k + ' ' + k + ' M ' + k + ' ' + -k + ' L ' + -k + ' ' + k, fill: 'none', stroke: c, 'stroke-width': r / 3.5, 'stroke-linecap': 'round' }, g)
  }
  // starting is not idle's twin: without its "…" glyph, three dots in the dashed ring, drawn as shapes
  if (status === 'starting' && !glyph) for (const x of [-0.42, 0, 0.42]) svg('circle', { cx: x * r, cy: 0, r: r * 0.13, fill: c }, g)
  if (st.glyph && glyph) {
    const dark = st.shape === 'filled' || st.shape === 'square'
    const t = svg('text', { class: 'glyph', 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': r * 1.2, fill: st.shape === 'gone' ? c : dark ? '#1a1b26' : '#e6e9f5' }, g)
    t.textContent = st.glyph
  }
  return st.shape
}

/** "★ name" for the lead and any other coordinator, else the name. */
export const displayName = (m) => (m.lead || m.coordinator ? '★ ' : '') + m.name
/** " ✦ 2" for the person's stars. */
export const extras = (m) => (m.stars > 0 ? ' ✦ ' + m.stars : '')

/** A text's width in px at a font size, by characters (no layout needed; wide enough for the UI font). */
export const textWidth = (text, px = PX.name) => Array.from(String(text)).length * CHAR_EM * px
/** The text cut with "…" to fit maxPx (at least 4 characters stay), or as is. */
export function ellipsize(text, maxPx, px = PX.name) {
  const chars = Array.from(String(text))
  if (!(maxPx > 0) || textWidth(text, px) <= maxPx) return String(text)
  const keep = Math.max(4, Math.floor(maxPx / (CHAR_EM * px)) - 1)
  return keep >= chars.length ? String(text) : chars.slice(0, keep).join('') + '…'
}

/** Marks the element that stands for a member: its key, its state's shape and a class per state. */
export function mark(el, m) {
  el.setAttribute('data-member', m.key)
  el.setAttribute('data-shape', state(m.status).shape)
  const cls = (el.getAttribute('class') || '').split(/\s+/).filter((c) => c && !c.startsWith('ls-'))
  el.setAttribute('class', [...cls, 'ls-' + m.status].join(' '))
  return el
}

/**
 * The member's label box, as attributes on its data-member element: x, y, width, height in the view's px. The
 * contract test compares them with the view's slots(), so labels are known not to overlap without a layout.
 */
export function place(el, box) {
  for (const k of ['x', 'y', 'w', 'h']) el.setAttribute(k === 'w' ? 'width' : k === 'h' ? 'height' : k, String(Math.round(box[k] * 100) / 100))
  return el
}

/**
 * A member's label in g (its old content goes): the name (★ lead, ✦ stars), then the state icon and word,
 * on a plate for the two states that need the person: filled for needs you, outlined for waiting. x is the
 * centre (or the left edge when inline), y the first baseline; u is one screen pixel in the caller's units, so text
 * stays in real pixels. two: the state word on two lines. maxPx: the name is cut to fit, the full name in a title.
 * Returns the plate's box { x, y, w, h } in the caller's units.
 */
export function label(g, m, { x = 0, y = 0, inline = false, maxPx = 0, two = false, u = 1 } = {}) {
  clear(g)
  g.setAttribute('class', 'lbl ls-' + m.status)
  const st = state(m.status)
  const plate = svg('rect', { class: m.status === 'needs-permission' ? 'plate plate-fill' : m.status === 'waiting' ? 'plate plate-line' : 'plate' }, g)
  const anchor = inline ? 'start' : 'middle'
  const full = displayName(m)
  const nameText = ellipsize(full, maxPx ? maxPx - 6 - textWidth(extras(m), PX.name) : 0, PX.name)
  const name = svg('text', { class: 'l-name', x, y, 'text-anchor': anchor, 'font-size': PX.name * u }, g)
  svg('tspan', {}, name).textContent = nameText
  if (extras(m)) svg('tspan', { class: 'l-extra' }, name).textContent = extras(m)
  if (nameText !== full) svg('title', {}, g).textContent = m.name
  let lines = [st.icon + ' ' + st.word]
  if (two && st.word.includes(' ')) { const [a, ...rest] = st.word.split(' '); lines = [st.icon + ' ' + a, rest.join(' ')] }
  let w = textWidth(nameText + extras(m), PX.name)
  let h = PX.name
  if (inline) {
    svg('tspan', { class: 'l-state', dx: 5 * u, 'font-size': PX.word * u }, name).textContent = lines.join(' ')
    w += 5 + textWidth(lines.join(' '), PX.word)
  } else {
    lines.forEach((t, i) => { svg('text', { class: 'l-state', x, y: y + (12 + i * 11) * u, 'text-anchor': anchor, 'font-size': PX.word * u }, g).textContent = t })
    w = Math.max(w, ...lines.map((t) => textWidth(t, PX.word)))
    h += 12 * lines.length - 1
  }
  const box = { x: inline ? x - 3 * u : x - (w / 2 + 3) * u, y: y - (PX.name + 1) * u, w: (w + 6) * u, h: (h + 4) * u }
  plate.setAttribute('x', box.x)
  plate.setAttribute('y', box.y)
  plate.setAttribute('width', box.w)
  plate.setAttribute('height', box.h)
  plate.setAttribute('rx', 3 * u)
  return box
}

/**
 * The space rule. kind 'column': members side by side (n slots across width); 'row': one row each (n rows down
 * height). Gives mode 'full' (one-line labels), 'two' (state on a second line, name cut) or 'roster' (too little
 * room: a roster of cols columns beside a smaller scene of sceneWidth px). halted: the team is paused or ended, so
 * nothing moves between the rows and a row view may pack them tighter.
 */
export function fit({ kind = 'column', n = 1, width = 0, height = 0, halted = false } = {}) {
  const count = Math.max(1, n)
  const slot = kind === 'row' ? (height - 12) / count : width / count
  if (kind === 'row' ? slot >= (halted ? SPACE.rowHalted : SPACE.row) : slot >= SPACE.twoLines) {
    return { mode: kind === 'column' && slot < SPACE.oneLine ? 'two' : 'full', cols: 0, slot, sceneWidth: width }
  }
  const per = Math.max(1, Math.floor(height / ROSTER.rowPx))
  const cols = Math.max(1, Math.min(Math.ceil(count / per), Math.floor((width * 0.6) / ROSTER.colPx)))
  return { mode: 'roster', cols, slot, rows: per, sceneWidth: Math.max(0, width - cols * ROSTER.colPx) }
}

/**
 * The compact roster: one row per member (badge, name with its marks, state word), as HTML in parent. prev: the box
 * this returned last time; while it is still in parent it is updated in place and returned, its rows kept by member
 * key (a row's content is drawn again, the row itself stays, so a focused row keeps the keyboard and the shell's
 * click marks). Otherwise a new box is made in parent.
 */
export function roster(parent, crew, { cols = 1, rows = 0 } = {}, prev = null) {
  const reuse = !!prev && prev.parentNode === parent && (prev.getAttribute('class') || '').split(/\s+/).includes('dash-roster')
  const box = reuse ? prev : html('div', 'dash-roster', parent)
  box.style.setProperty('--roster-cols', String(cols))
  if (rows > 0) box.style.setProperty('--roster-rows', String(rows))
  else box.style.removeProperty('--roster-rows')
  // Rows by key; the gone ones out first, so a row that stays is never moved for them (moving a focused element
  // drops the focus). Only an order change (a new lead) moves one.
  const old = new Map()
  const keys = new Set(crew.map((m) => m.key))
  if (reuse) for (const r of [...box.children]) {
    const k = r.getAttribute('data-member')
    if (keys.has(k) && !old.has(k)) old.set(k, r)
    else r.remove()
  }
  crew.forEach((m, i) => {
    const row = old.get(m.key) || html('div', 'r-row')
    if (box.children[i] !== row) box.insertBefore(row, box.children[i] || null)
    rosterRow(row, m)
  })
  return box
}
function rosterRow(row, m) {
  clear(row)
  mark(row, m)
  const sv = svg('svg', { viewBox: '-9 -9 18 18', width: 12, height: 12, 'aria-hidden': 'true' }, row)
  // the shape alone: in a 13 px row a glyph would be under 9 px, and the state's word is beside it
  badgeShape(svg('g', {}, sv), m.status, 8, { glyph: false })
  const nameBox = html('span', 'r-name', row)
  nameBox.textContent = displayName(m)
  if (extras(m)) nameBox.append(extras(m))
  // the word alone: the badge beside it is the state's shape (the mock-up's roster)
  html('span', 'r-state', row).textContent = state(m.status).word
  // the shell's tip wins on a clickable row (its own title would hide "Show …'s tab")
  if (!row.hasAttribute('data-click')) row.setAttribute('title', m.name + ': ' + state(m.status).word)
}

/** A small stable number from a member key. */
function keyHash(s) {
  let h = 2166136261
  for (const ch of String(s)) h = Math.imul(h ^ ch.codePointAt(0), 16777619)
  return h >>> 0
}
// key -> SUITS index of every member in the last crew seen, so a member keeps its colour while it is in (a hire or a
// leave never repaints the others). Shared by the page's views: one crew at a time.
const hues = new Map()
/**
 * A member's colour: the hash of its key when no other member has it, else the next free one, so up to ten members
 * (the lead apart: it has its own colour) never share one; each keeps it while in the crew, a leaving member until
 * it is gone. More than ten: the hash's colour.
 */
export function hue(model, key) {
  const crew = model && Array.isArray(model.crew) ? model.crew.filter((c) => !c.lead) : []
  const keys = new Set(crew.map((c) => c.key))
  for (const k of [...hues.keys()]) if (!keys.has(k)) hues.delete(k)
  const used = new Set(hues.values())
  for (const c of crew) {
    if (hues.has(c.key)) continue
    let i = keyHash(c.key) % SUITS.length
    for (let n = 0; n < SUITS.length && used.has(i); n++) i = (i + 1) % SUITS.length
    hues.set(c.key, i)
    used.add(i)
  }
  return SUITS[hues.has(key) ? hues.get(key) : keyHash(key) % SUITS.length]
}
