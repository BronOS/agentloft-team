// The Team dashboard's shell: the line on top (the HUD) with its two pickers, and the wiring between what the backend pushes,
// the feed and the pacer (model.js) and the picked scene (scenes/<key>.js). A scene draws; this file owns the model, the
// timing (flights, a leaving member's 1.7 s) and when anything moves at all (hidden, resized, reduced motion).
//
// What goes between the page and the backend (backend/dashboard.js):
//   to it:   { type: 'hello', room (the picked one, or null), shown (the one on show, or null) } on connecting and when shown again; { type: 'team', room }; { type: 'view', key };
//            and asked for an answer, { type: 'show', room, name }: that member's tab, in this window
//   from it: { type: 'dash', now (its clock), view, teams, room, team, sends }, whole every time; { type: 'hidden' }, for the panel behind
//            another tab: the browser does not tell the page that
//
// A scene is `createView(root, { svg, reduced(), now() })` with build(model), layout(model), status(model, key), team(model),
// star(model, key), fly(from, to), got(key), resize(w, h), run(on) and destroy(). Whatever order they come in, it looks as
// build of the latest model does; fly and got only decorate.

import { state, svg, SVG_NS } from './scenes/common.js'
import { createFeed, createPacer, FAN_MS, FLIGHT_MS, LEAVE_MS, sendDuration, toModel, VIEW_KEYS, VIEW_NAMES, viewKeyOf } from './model.js'

/** How long a refusal stays in the HUD. */
export const ERROR_MS = 8000
/** "+N" (events not animated) clears once shown this long: it never sticks beside later events. */
export const MORE_MS = 10_000
/** The last event narrower than this is hidden rather than cut to a stub. */
const LAST_MIN_PX = 110
/** The HUD's and the paused / ended strip's heights in px (dashboard.css keeps them): a scene has the panel's height less these. */
export const HUD_PX = 27
export const STRIP_PX = 16
export const NO_TEAM = 'No team in this project yet. Ask one of your agents to lead one.'

const isObj = (v) => v !== null && typeof v === 'object'
/** What an error says, for the person. */
const words = (e) => String((e && e.message) || e)

/** 42s, 3m 07s, 1h 04m. */
export function duration(ms) {
  const total = Math.round(Math.max(0, ms) / 1000)
  if (total < 60) return `${total}s`
  const two = (n) => String(n).padStart(2, '0')
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  return h > 0 ? `${h}h ${two(m)}m` : `${m}m ${two(total % 60)}s`
}

/** One line about an event, for the HUD; null for one not worth a line. */
export function describeEvent(ev) {
  switch (ev.type) {
    case 'arrive':
      return `${ev.name} · joined`
    case 'leave':
      return `${ev.name} · left`
    case 'status':
      return ev.to === 'needs-permission' ? `${ev.name} · ${state(ev.to).word}` : null
    case 'send':
      return `${ev.from} → ${ev.to[0]}${ev.to.length > 1 ? ` +${ev.to.length - 1}` : ''} · message`
    case 'star':
      return `${ev.name} · ✦ star`
    case 'team':
      return `team · ${{ pause: 'paused', resume: 'resumed', end: 'ended' }[ev.what]}`
    default:
      return null
  }
}

/** The HUD's items as text; one that is not there is null. d: { model, team, wall, now, last: { text, at }, dropped, overflow }. */
export function hudText({ model, team, wall, now, last, dropped, overflow }) {
  const count = (s) => model.crew.filter((c) => c.status === s).length
  const [needs, wait] = [count('needs-permission'), count('waiting')]
  // When a team whose room the person ended did end is not known: no time then, rather than one that runs on.
  const end = model.state === 'ended' ? team?.endedAt : wall
  const known = typeof team?.started === 'number' && typeof end === 'number'
  return {
    chip: { live: '● LIVE', paused: '‖ PAUSED', ended: '■ ENDED' }[model.state],
    needs: needs > 0 ? `⚠ ${needs} ${needs > 1 ? 'need' : 'needs'} you` : null,
    wait: wait > 0 ? `◆ ${wait} waiting` : null,
    time: known ? `T+ ${duration(end - team.started)}` : null,
    last: last ? `${last.text} · ${duration(now - last.at)}` : null,
    more: dropped > 0 || overflow ? `+${dropped > 0 ? dropped : ''}` : null,
  }
}

/** A team's line in the team picker. */
export const teamOption = (t) => [t.title || 'team', t.ended ? 'ended' : t.paused ? 'paused' : null].filter(Boolean).join(' · ')

/**
 * The shell. env: { document, view (agentloft's: post, request, onMessage, onReconnect, and from 0.6 onShownTab), load(key) -> a scene's module,
 * clock: { now, wall, setTimeout, clearTimeout, setInterval, clearInterval }, matchMedia, ResizeObserver }.
 */
export function createShell({ document: doc, view: link, load, clock, matchMedia, ResizeObserver }) {
  // ---- what it holds ----
  let teams = []
  /** The room on show, as the backend said, and the one the person picked here. */
  let room = null
  let chosen = null
  let snap = null
  let model = toModel(null)
  const feed = createFeed()
  const pacer = createPacer({ now: clock.now })
  /** key -> { row, timer } of the members on their way out. */
  const leaving = new Map()
  /** The timers of flights and landings. */
  const flights = new Set()
  let pacerTimer = null
  let tickTimer = null
  let viewKey = null
  let view = null
  const scenes = {}
  let lastPushedView
  /** This page has heard from the backend: until then nothing is said, not even that there is no team. */
  let heard = false
  let panelShown = true
  const isShown = () => panelShown && doc.visibilityState !== 'hidden'
  let shown = isShown()
  const mq = matchMedia('(prefers-reduced-motion: reduce)')
  let last = null
  let overflow = false
  let shownMore = null
  let moreTimer = null
  let size = { w: 0, h: 0 }
  let refusal = ''
  let refusalTimer = null
  /** The backend's clock less this computer's: the page may be another computer's than the times it is told. */
  let ahead = 0
  let loadError = ''
  let teamSel = null
  let teamOpts = null

  /** The terminal whose tab this window shows, or null; no window before agentloft 0.6 says it. */
  let tabShown = null

  const hasTeam = () => snap !== null
  const inCrew = (key) => model.crew.some((c) => c.key === key)
  const drop = (timer) => {
    if (timer !== null) clock.clearTimeout(timer)
    return null
  }
  const later = (f, ms) => {
    const t = clock.setTimeout(() => {
      flights.delete(t)
      f()
    }, ms)
    flights.add(t)
  }
  const wall = () => clock.wall() + ahead
  const tell = (message) => link.post(message).catch((e) => refuse(words(e)))
  const remodel = () => {
    model = toModel(snap, new Map([...leaving].map(([k, v]) => [k, v.row])), wall())
  }

  // ---- the page ----
  const el = (tag, cls, parent, text) => {
    const e = doc.createElement(tag)
    if (cls) e.className = cls
    if (text !== undefined) e.textContent = text
    if (parent) parent.appendChild(e)
    return e
  }
  const page = el('div', 'dash', doc.getElementById('root'))
  const hud = el('div', 'hud', page)
  hud.setAttribute('role', 'toolbar')
  hud.setAttribute('aria-label', 'Team dashboard')
  const h = {
    chip: el('span', 'chip', hud),
    teamBox: el('span', 'team', hud),
    needs: el('span', 'needs', hud),
    wait: el('span', 'wait', hud),
    time: el('span', 'num time', hud),
    lastBox: el('span', 'lastbox', hud),
  }
  h.last = el('span', 'last', h.lastBox)
  h.more = el('b', 'more', h.lastBox)
  h.more.setAttribute('title', 'events not animated')
  const pickBox = el('label', 'viewpick', hud, 'View ')
  const pick = el('select', '', pickBox)
  for (const k of VIEW_KEYS) el('option', '', pick, VIEW_NAMES[k]).setAttribute('value', k)
  const line = el('div', 'dash-line', page)
  line.hidden = true
  const scene = el('div', 'scene', page)
  const halt = el('div', 'halt', scene)
  halt.hidden = true
  const viewRoot = el('div', 'view-root', scene)

  pick.addEventListener('change', () => {
    void tell({ type: 'view', key: pick.value })
    setView(pick.value)
  })
  viewRoot.addEventListener('click', (e) => showTab(targetOf(e.target)))
  viewRoot.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat) return
    const t = targetOf(e.target)
    if (!t) return
    e.preventDefault()
    showTab(t)
  })
  // The cursor and the tip go on the root while the pointer is over a member, so the shell never writes inside the
  // scene's moving art (a scene may rebuild it at any frame).
  viewRoot.addEventListener('mouseover', (e) => hover(targetOf(e.target)))
  viewRoot.addEventListener('mouseleave', () => hover(null))

  // ---- a click on a member, or Enter / Space on its label, shows its tab ----
  const tipOf = (m) => `Show ${m.name}’s tab${m.runs ? ` (${m.runs})` : ''}`
  const inView = (e) => viewRoot.contains(e)
  /** The member a click or key at `at` means, or null: by its key, never by text of the drawing. */
  function targetOf(at) {
    if (!snap || model.state === 'ended' || !at || typeof at.closest !== 'function') return null
    const hit = at.closest('[data-member], [data-hit]')
    if (!hit || hit.closest('[data-fx]') || !inView(hit)) return null
    const key = hit.getAttribute(hit.hasAttribute('data-hit') ? 'data-hit' : 'data-member')
    const m = model.crew.find((c) => c.key === key)
    return m && m.status !== 'left' ? m : null
  }
  function showTab(m) {
    if (m) link.request({ type: 'show', room: snap.room, name: m.name }).catch((e) => refuse(words(e)))
  }
  function hover(m) {
    viewRoot.style.cursor = m ? 'pointer' : ''
    if (m) viewRoot.setAttribute('title', tipOf(m))
    else viewRoot.removeAttribute('title')
  }
  /** The members' labels take the keyboard (Tab, then Enter or Space) while they can be clicked, and say so. */
  function decorate() {
    markShown()
    for (const e of viewRoot.querySelectorAll('[data-member]')) {
      const m = targetOf(e)
      const row = e.namespaceURI !== SVG_NS // a roster's row: its own title would win over the root's
      if (m) {
        // A label's own words are lost under aria-label, so it says the state too.
        const says = `${m.name}: ${state(m.status).word}. ${tipOf(m)}`
        if (e.getAttribute('aria-label') === says) continue
        e.setAttribute('tabindex', '0')
        e.setAttribute('role', 'button')
        e.setAttribute('aria-label', says)
        e.setAttribute('data-click', '')
        if (row) e.setAttribute('title', tipOf(m))
      } else if (e.hasAttribute('data-click')) {
        for (const a of ['tabindex', 'role', 'aria-label', 'data-click', ...(row ? ['title'] : [])]) e.removeAttribute(a)
      }
    }
  }
  /** The member whose tab this window shows, as the room's pane marks it: on all that stands for it, drawn by dashboard.css. */
  function markShown() {
    const key = tabShown === null ? null : (model.crew.find((c) => c.terminal === tabShown && c.status !== 'left')?.key ?? null)
    for (const e of viewRoot.querySelectorAll('[data-member], [data-hit]')) {
      const label = e.hasAttribute('data-member')
      const on = key !== null && e.getAttribute(label ? 'data-member' : 'data-hit') === key
      if (on === e.hasAttribute('data-shown')) continue
      if (on) {
        e.setAttribute('data-shown', '')
        if (label) e.setAttribute('aria-current', 'true')
      } else for (const a of ['data-shown', 'aria-current']) e.removeAttribute(a)
    }
  }
  function refuse(text) {
    if (!shown) return // nobody sees it, and nothing is armed while hidden
    refusal = text
    drop(refusalTimer)
    refusalTimer = clock.setTimeout(() => {
      refusalTimer = null
      refusal = ''
      render()
    }, ERROR_MS)
    render()
  }

  // ---- the scene ----
  const sceneApi = { svg, reduced: () => mq.matches, now: () => clock.now() }
  function stopMotion() {
    for (const t of flights) clock.clearTimeout(t)
    flights.clear()
    pacer.clear()
    pacerTimer = drop(pacerTimer)
  }
  function unmount() {
    stopMotion()
    const v = view
    view = null
    // A scene that throws on its way out still goes.
    try {
      v?.destroy()
    } catch (e) {
      console.error('dashboard: destroy failed', e)
    }
    viewRoot.replaceChildren()
  }
  /** Builds the scene from the model, sized and running as it should be. One that cannot is dropped, and the line says so. */
  function build() {
    try {
      view.build(model)
      if (size.w > 0 && size.h > 0) view.resize(size.w, size.h)
      view.run(shown && hasTeam())
      loadError = ''
    } catch (e) {
      console.error('dashboard: a scene could not be drawn', e)
      unmount()
      loadError = `Could not draw the ${VIEW_NAMES[viewKey]} view: ${words(e)}`
    }
  }
  /**
   * A call of the scene. One that throws must not stop the rest of a push: the scene is built again from the model, which is
   * what any order of calls must equal.
   */
  function vc(name, ...args) {
    if (!view) return
    const held = focused()
    try {
      view[name](...args)
    } catch (e) {
      console.error(`dashboard: ${name} failed; building the scene again`, e)
      build()
    }
    if (held) refocus(held)
  }
  /** The member's label that has the keyboard, while this page has it: { key, el }. */
  function focused() {
    const a = doc.activeElement
    if (!shown || !doc.hasFocus() || !a?.hasAttribute?.('data-member') || !inView(a)) return null
    return { key: a.getAttribute('data-member'), el: a }
  }
  /** A scene that drew the focused label anew threw its element away: the same member's new one gets the keyboard back. */
  function refocus(held) {
    // Only when the redraw is what took it: never from another control or tab.
    if (!doc.hasFocus() || inView(held.el)) return
    const a = doc.activeElement
    if (a && a !== held.el && a !== doc.body) return
    decorate()
    for (const e of viewRoot.querySelectorAll('[data-click]')) if (e.getAttribute('data-member') === held.key) return e.focus()
  }
  function mount() {
    unmount()
    view = scenes[viewKey].createView(viewRoot, sceneApi)
    build()
    render()
  }
  function setView(key) {
    const k = viewKeyOf(key)
    pick.value = k
    if (k === viewKey && view) return
    viewKey = k
    scene.setAttribute('data-view', k)
    unmount()
    if (scenes[k]) return mount()
    load(k).then(
      (made) => {
        scenes[k] = made
        if (viewKey === k && !view) mount()
      },
      () => {
        if (viewKey !== k) return
        loadError = `Could not load the ${VIEW_NAMES[k]} view.`
        render()
      },
    )
  }

  // ---- the team and its events ----
  function reset() {
    for (const { timer } of leaving.values()) clock.clearTimeout(timer)
    leaving.clear()
    stopMotion()
    pacer.resetDropped()
    overflow = false
    last = null
  }
  function leaveLater(key, row) {
    const timer = clock.setTimeout(() => {
      leaving.delete(key)
      remodel()
      vc('layout', model)
      render()
    }, LEAVE_MS)
    leaving.set(key, { row, timer })
  }

  function applyTeam(team, sends) {
    if (!shown) {
      // Hidden: nothing is said and nothing draws; shown again, the page starts from a baseline.
      feed.baseline()
      snap = team
      return
    }
    const r = feed.apply(team, sends)
    const prev = model
    snap = r.snap
    if (r.baseline) {
      reset()
      remodel()
      vc('build', model)
      vc('run', hasTeam())
      return
    }
    for (const ev of r.events) if (ev.type === 'leave' && !leaving.has(ev.key)) leaveLater(ev.key, ev.member)
    remodel()
    if (r.overflow) overflow = true
    for (const ev of r.events) {
      const text = describeEvent(ev)
      if (text) last = { text, at: clock.now() }
    }
    if (view) dispatch(prev, r.events)
  }

  /** Tells the scene what changed: the crew, states and the team at once, flights and stars through the pacer. */
  function dispatch(prev, events) {
    // A hire, a leave, the lead's spot, a ★ or a count of stars: laid out at once. A star's count never waits for the pacer
    // (one the pacer drops would never show); only its effect does.
    const sig = (m) => m.crew.map((c) => `${c.key}|${c.lead}|${c.coordinator}|${c.stars}`).join()
    if (sig(prev) !== sig(model)) vc('layout', model)
    const before = new Map(prev.crew.map((c) => [c.key, c.status]))
    for (const c of model.crew) if (before.has(c.key) && before.get(c.key) !== c.status) vc('status', model, c.key)
    if (prev.state !== model.state) vc('team', model)
    for (const ev of events) {
      if (ev.type === 'send') pacer.push(ev, sendDuration(ev.to.length))
      else if (ev.type === 'star') pacer.push(ev)
    }
    pump()
  }

  function pump() {
    pacerTimer = drop(pacerTimer)
    if (!view || !shown) return
    for (let item = pacer.take(); item; item = pacer.take()) launch(item)
    const wait = pacer.wait()
    if (wait === null) return
    pacerTimer = clock.setTimeout(() => {
      pacerTimer = null
      pump()
      render()
    }, Math.max(1, wait))
  }
  /** One paced item takes off: a send's flights (80 ms apart) and landings, or a star. */
  function launch(ev) {
    if (ev.type === 'star') {
      if (inCrew(ev.key)) vc('star', model, ev.key)
      return
    }
    ev.to.forEach((key, i) => {
      const fly = () => {
        if (inCrew(ev.from) && inCrew(key)) vc('fly', ev.from, key)
      }
      if (i === 0) fly()
      else later(fly, i * FAN_MS)
      later(() => {
        if (inCrew(key)) vc('got', key)
      }, i * FAN_MS + FLIGHT_MS)
    })
  }

  // ---- the HUD ----
  function setText(e, text) {
    e.hidden = text === null
    e.textContent = text ?? ''
  }
  function renderHalt() {
    const st = model.state
    halt.hidden = st === 'live' || !hasTeam()
    halt.className = `halt ${st}`
    halt.textContent = halt.hidden ? '' : (scenes[viewKey]?.halt[st] ?? '')
    scene.classList.toggle('halted', !halt.hidden)
  }
  /**
   * The team's name, or a select of the teams. It is made once and changed only where it differs: drawn every second, a new
   * one would close an open list and drop the keyboard.
   */
  function renderTeam() {
    if (teams.length < 2) {
      teamSel = teamOpts = null
      if (h.teamBox.textContent !== model.title || h.teamBox.children.length) h.teamBox.textContent = model.title
      return
    }
    if (!teamSel) {
      h.teamBox.replaceChildren()
      teamSel = el('select', 'team-pick', h.teamBox)
      teamSel.setAttribute('aria-label', 'Team')
      const made = teamSel
      made.addEventListener('change', () => {
        const was = { room, chosen }
        const mine = (room = chosen = Number(made.value))
        link.post({ type: 'team', room: mine }).catch((e) => {
          if (chosen === mine) ({ room, chosen } = was)
          refuse(words(e))
        })
      })
    }
    const opts = teams.map((t) => [String(t.room), teamOption(t)])
    const key = JSON.stringify(opts)
    if (key !== teamOpts) {
      teamOpts = key
      while (teamSel.children.length > opts.length) teamSel.lastChild.remove()
      opts.forEach(([value, text], i) => {
        const o = teamSel.children[i] ?? el('option', '', teamSel)
        if (o.getAttribute('value') !== value) o.setAttribute('value', value)
        if (o.textContent !== text) o.textContent = text
      })
    }
    if (teamSel.value !== String(room)) teamSel.value = String(room)
  }
  function render() {
    const none = teams.length === 0
    line.textContent = heard && none ? NO_TEAM : loadError
    line.hidden = line.textContent === ''
    scene.hidden = none
    for (const k of ['chip', 'teamBox', 'needs', 'wait', 'time', 'lastBox']) h[k].hidden = !hasTeam()
    if (hasTeam()) {
      renderTeam()
      const t = hudText({ model, team: snap, now: clock.now(), wall: wall(), last, dropped: pacer.dropped, overflow })
      h.chip.textContent = t.chip
      h.chip.className = `chip ${model.state}`
      for (const k of ['needs', 'wait', 'time', 'more']) setText(h[k], t[k])
      setText(h.last, refusal || t.last)
      moreDecay(t.more)
      h.lastBox.hidden = !refusal && t.last === null && t.more === null
    } else if (refusal) {
      h.lastBox.hidden = false
      setText(h.last, refusal)
    }
    h.lastBox.classList.toggle('refused', refusal !== '')
    renderHalt()
    decorate()
    fitHud()
  }
  /** "+N" clears MORE_MS after it shows (a new count shows its own MORE_MS). */
  function moreDecay(text) {
    if (text === shownMore) return
    shownMore = text
    moreTimer = drop(moreTimer)
    if (text === null || !shown) return
    moreTimer = clock.setTimeout(() => {
      moreTimer = null
      pacer.resetDropped()
      overflow = false
      render()
    }, MORE_MS)
  }
  /**
   * One line, never wrapped: when it overflows, the last event goes first, then the time, then the team's name. The team
   * select never goes: it is the only way to another team. A refusal the person just caused outlives the time.
   */
  function fitHud() {
    if (!(hud.clientWidth > 0)) return
    const order = refusal ? [h.time, h.lastBox] : [h.lastBox, h.time]
    if (teams.length < 2) order.push(h.teamBox)
    for (const e of order) {
      if (hud.scrollWidth <= hud.clientWidth) break
      e.hidden = true
    }
    // The last event shrinks instead of overflowing.
    if (h.lastBox.hidden || h.lastBox.clientWidth >= LAST_MIN_PX) return
    if (refusal) h.time.hidden = true
    else h.lastBox.hidden = true
  }

  // ---- the backend's messages, and when the page is seen ----
  function onDash(m) {
    const listed = Array.isArray(m.teams) ? m.teams.filter(isObj) : []
    // The backend shows the picked team whenever there is one: a push of another was on its way before it heard of the pick.
    if (m.room !== chosen && listed.some((t) => t.room === chosen)) return
    heard = true
    teams = listed
    if (Number.isFinite(m.now)) ahead = m.now - clock.wall()
    room = m.room ?? null
    applyTeam(isObj(m.team) ? m.team : null, m.sends)
    // The kept pick is followed only when it moved since the last push: a push already on its way does not undo a switch made
    // here. After the team, so that a first scene is built once, from the state.
    if (viewKey === null || m.view !== lastPushedView) setView(m.view)
    lastPushedView = m.view
    render()
  }
  function onMessage(m) {
    if (!isObj(m)) return
    if (m.type === 'hidden') seen(false)
    else if (m.type === 'dash') {
      if (!panelShown) seen(true)
      onDash(m)
    }
  }
  function seen(on) {
    panelShown = on
    visibility()
  }
  const hello = () => {
    feed.baseline()
    void tell({ type: 'hello', room: chosen, shown: room })
  }
  function visibility() {
    if (isShown() === shown) return
    shown = !shown
    if (shown) {
      feed.baseline()
      tickTimer ??= clock.setInterval(render, 1000)
      vc('run', hasTeam())
      return
    }
    clock.clearInterval(tickTimer)
    tickTimer = null
    reset()
    remodel()
    refusalTimer = drop(refusalTimer)
    refusal = ''
    moreTimer = drop(moreTimer)
    shownMore = null
    vc('run', false)
    feed.baseline()
  }

  return {
    start() {
      link.onMessage(onMessage)
      link.onReconnect(hello)
      link.onShownTab?.((terminal) => {
        tabShown = terminal
        markShown()
      })
      doc.addEventListener('visibilitychange', () => {
        const was = shown
        visibility()
        if (shown && !was) hello()
      })
      // A scene reads reduced() as it is built.
      mq.addEventListener('change', () => {
        if (view) mount()
      })
      new ResizeObserver((entries) => {
        const { width, height } = entries.at(-1).contentRect
        const next = { w: Math.round(width), h: Math.round(height) }
        if (next.w === size.w && next.h === size.h) return
        size = next
        if (size.w > 0 && size.h > 0) vc('resize', size.w, size.h)
        decorate() // a scene may draw its members anew
        fitHud()
      }).observe(viewRoot)
      if (shown) tickTimer = clock.setInterval(render, 1000)
      hello()
      render()
    },
    // What it holds now, for the tests.
    get view() {
      return view
    },
    get viewKey() {
      return viewKey
    },
    get model() {
      return model
    },
    els: { h, hud, pick, line, scene, halt, viewRoot },
  }
}
