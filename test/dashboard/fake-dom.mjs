// A small DOM for the dashboard's tests (no jsdom in this repo): elements with namespaces and attributes, classList,
// dataset, textContent, the tree calls the page and the scenes use, events, simple selectors, a no-op getBBox, and a
// manual clock with setTimeout / setInterval / requestAnimationFrame that counts what is live, so a test can say
// "nothing runs while hidden". install() puts document, window and the clock on globalThis; restore() takes them off.

export const SVG_NS = 'http://www.w3.org/2000/svg'
const HTML_NS = 'http://www.w3.org/1999/xhtml'

class Text {
  constructor(t) {
    this.nodeType = 3
    this.data = String(t)
    this.parentNode = null
  }
  get textContent() { return this.data }
  set textContent(v) { this.data = String(v) }
  remove() { if (this.parentNode) this.parentNode.removeChild(this) }
}

export class Element {
  constructor(doc, ns, tag) {
    this.nodeType = 1
    this.ownerDocument = doc
    this.namespaceURI = ns
    this.localName = tag
    this.tagName = ns === HTML_NS ? tag.toUpperCase() : tag
    this.attrs = new Map()
    this.childNodes = []
    this.parentNode = null
    this.listeners = new Map()
    this.style = { setProperty(k, v) { this[k] = String(v) }, removeProperty(k) { delete this[k] } }
    this.clientWidth = 0
    this.clientHeight = 0
    this.scrollWidth = 0
    const el = this
    this.dataset = new Proxy({}, {
      get: (_, k) => el.getAttribute('data-' + dash(k)) ?? undefined,
      set: (_, k, v) => { el.setAttribute('data-' + dash(k), v); return true },
      deleteProperty: (_, k) => { el.removeAttribute('data-' + dash(k)); return true },
    })
    this.classList = {
      contains: (c) => el.classes().includes(c),
      add: (...cs) => el.setAttribute('class', [...new Set([...el.classes(), ...cs])].join(' ')),
      remove: (...cs) => el.setAttribute('class', el.classes().filter((c) => !cs.includes(c)).join(' ')),
      toggle: (c, on) => { const want = on === undefined ? !el.classes().includes(c) : !!on; el.classList[want ? 'add' : 'remove'](c); return want },
    }
  }
  classes() { return (this.getAttribute('class') || '').split(/\s+/).filter(Boolean) }
  get className() { return this.getAttribute('class') || '' }
  set className(v) { this.setAttribute('class', v) }
  get id() { return this.getAttribute('id') || '' }
  set id(v) { this.setAttribute('id', v) }
  get hidden() { return this.attrs.has('hidden') }
  set hidden(v) { if (v) this.setAttribute('hidden', ''); else this.removeAttribute('hidden') }
  get title() { return this.getAttribute('title') || '' }
  set title(v) { this.setAttribute('title', v) }
  get tabIndex() { return this.attrs.has('tabindex') ? Number(this.getAttribute('tabindex')) : (this.localName === 'button' || this.localName === 'select' ? 0 : -1) }
  set tabIndex(v) { this.setAttribute('tabindex', v) }
  get src() { return this.getAttribute('src') || '' }
  set src(v) { this.setAttribute('src', v) }
  get disabled() { return this.attrs.has('disabled') }
  set disabled(v) { if (v) this.setAttribute('disabled', ''); else this.removeAttribute('disabled') }
  setAttribute(k, v) { this.attrs.set(String(k), String(v)) }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null }
  hasAttribute(k) { return this.attrs.has(k) }
  removeAttribute(k) { this.attrs.delete(k) }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1) }
  get firstChild() { return this.childNodes[0] || null }
  get parentElement() { return this.parentNode }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === this.ownerDocument.documentElement }
  appendChild(n) {
    if (n.parentNode) n.parentNode.removeChild(n)
    n.parentNode = this
    this.childNodes.push(n)
    return n
  }
  append(...ns) { for (const n of ns) this.appendChild(typeof n === 'string' ? new Text(n) : n) }
  insertBefore(n, ref) {
    if (!ref) return this.appendChild(n)
    if (n.parentNode) n.parentNode.removeChild(n)
    n.parentNode = this
    this.childNodes.splice(this.childNodes.indexOf(ref), 0, n)
    return n
  }
  removeChild(n) {
    const i = this.childNodes.indexOf(n)
    if (i < 0) throw new Error('removeChild: not a child')
    this.childNodes.splice(i, 1)
    n.parentNode = null
    return n
  }
  remove() { if (this.parentNode) this.parentNode.removeChild(this) }
  replaceChildren(...ns) { for (const c of [...this.childNodes]) this.removeChild(c); this.append(...ns) }
  get textContent() { return this.childNodes.map((n) => n.textContent).join('') }
  set textContent(v) { for (const c of [...this.childNodes]) this.removeChild(c); if (String(v) !== '') this.appendChild(new Text(v)) }
  addEventListener(t, f) { if (!this.listeners.has(t)) this.listeners.set(t, []); this.listeners.get(t).push(f) }
  removeEventListener(t, f) { const l = this.listeners.get(t); if (l && l.includes(f)) l.splice(l.indexOf(f), 1) }
  dispatchEvent(e) {
    if (!e.target) e.target = this
    e.currentTarget = this
    for (const f of [...(this.listeners.get(e.type) || [])]) f.call(this, e)
    if (e.bubbles && !e.stopped && this.parentNode && this.parentNode.dispatchEvent) this.parentNode.dispatchEvent(e)
    return !e.defaultPrevented
  }
  click() { this.dispatchEvent(event('click', { bubbles: true })) }
  focus() { this.ownerDocument.activeElement = this }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null }
  getBBox() { return { x: 0, y: 0, width: 0, height: 0 } }
  getComputedTextLength() { return 0 }
  getBoundingClientRect() { return { x: 0, y: 0, left: 0, top: 0, right: this.clientWidth, bottom: this.clientHeight, width: this.clientWidth, height: this.clientHeight } }
  scrollIntoView() {}
  /** Every element below this one, depth first. */
  descendants(out = []) { for (const c of this.children) { out.push(c); c.descendants(out) } return out }
  matches(sel) { return sel.split(',').some((s) => matchChain(this, s.trim().split(/\s+/))) }
  querySelectorAll(sel) { return this.descendants().filter((e) => e.matches(sel)) }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null }
  contains(n) { for (; n; n = n.parentNode) if (n === this) return true; return false }
  closest(sel) { let n = this; while (n && n.nodeType === 1) { if (n.matches(sel)) return n; n = n.parentNode } return null }
}
const dash = (k) => String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

// One compound selector: tag, #id, .class, [attr], [attr="v"]; descendant chains of them.
function matchOne(el, sel) {
  const m = /^([a-zA-Z][\w-]*|\*)?((?:#[\w-]+|\.[\w-]+|\[[\w-]+(?:="[^"]*")?\])*)$/.exec(sel)
  if (!m) throw new Error('fake-dom selector: ' + sel)
  if (m[1] && m[1] !== '*' && el.localName !== m[1]) return false
  for (const part of m[2].match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []) {
    if (part[0] === '#' && el.id !== part.slice(1)) return false
    if (part[0] === '.' && !el.classes().includes(part.slice(1))) return false
    if (part[0] === '[') {
      const [k, v] = part.slice(1, -1).split('=')
      if (!el.hasAttribute(k)) return false
      if (v !== undefined && el.getAttribute(k) !== v.slice(1, -1)) return false
    }
  }
  return true
}
function matchChain(el, chain) {
  if (!matchOne(el, chain[chain.length - 1])) return false
  let i = chain.length - 2
  for (let a = el.parentNode; i >= 0 && a && a.nodeType === 1; a = a.parentNode) if (matchOne(a, chain[i])) i--
  return i < 0
}

export function event(type, init = {}) {
  return { type, bubbles: !!init.bubbles, key: init.key, target: null, defaultPrevented: false, stopped: false, preventDefault() { this.defaultPrevented = true }, stopPropagation() { this.stopped = true } }
}

/** A manual clock: nothing runs until advance(ms). live() counts what is pending, by kind. */
function createClock(start = 1000) {
  let t = start
  let id = 0
  const pending = new Map()
  const add = (kind, f, ms) => { pending.set(++id, { kind, f, at: t + Math.max(0, Number(ms) || 0), every: kind === 'interval' ? Math.max(1, Number(ms) || 0) : 0 }); return id }
  const clock = {
    now: () => t,
    setTimeout: (f, ms) => add('timeout', f, ms),
    setInterval: (f, ms) => add('interval', f, ms),
    requestAnimationFrame: (f) => add('raf', f, 16),
    clearTimeout: (i) => { pending.delete(i) },
    clearInterval: (i) => { pending.delete(i) },
    cancelAnimationFrame: (i) => { pending.delete(i) },
    /** Run everything due up to now + ms, in time order (a cap stops a runaway loop). */
    advance(ms) {
      const end = t + ms
      for (let guard = 0; guard < 100000; guard++) {
        let next = null
        for (const [k, p] of pending) if (p.at <= end && (!next || p.at < next[1].at)) next = [k, p]
        if (!next) break
        const [k, p] = next
        t = Math.max(t, p.at)
        if (p.kind === 'interval') p.at += p.every
        else pending.delete(k)
        p.f(p.kind === 'raf' ? t : undefined)
      }
      t = end
    },
    live() {
      const out = { timeout: 0, interval: 0, raf: 0 }
      for (const p of pending.values()) out[p.kind]++
      return out
    },
  }
  return clock
}

/** A document with a head and a body; script elements appended to the head are kept in loaded[] for the test. */
function createDocument() {
  const doc = {
    activeElement: null,
    visibilityState: 'visible',
    listeners: new Map(),
    createElement: (tag) => new Element(doc, HTML_NS, String(tag).toLowerCase()),
    createElementNS: (ns, tag) => new Element(doc, ns, String(tag)),
    createTextNode: (t) => new Text(t),
    addEventListener: (t, f) => { if (!doc.listeners.has(t)) doc.listeners.set(t, []); doc.listeners.get(t).push(f) },
    removeEventListener: (t, f) => { const l = doc.listeners.get(t); if (l && l.includes(f)) l.splice(l.indexOf(f), 1) },
    dispatch: (type) => { for (const f of [...(doc.listeners.get(type) || [])]) f(event(type)) },
    getElementById: (id) => doc.documentElement.querySelector('#' + id),
    querySelector: (s) => doc.documentElement.querySelector(s),
    querySelectorAll: (s) => doc.documentElement.querySelectorAll(s),
  }
  doc.documentElement = doc.createElement('html')
  doc.head = doc.documentElement.appendChild(doc.createElement('head'))
  doc.body = doc.documentElement.appendChild(doc.createElement('body'))
  doc.hasFocus = () => false
  return doc
}

/** A matchMedia whose answer the test sets (set(true) fires the change listeners). */
function createMedia(matches = false) {
  const listeners = []
  const mq = { get matches() { return matches }, addEventListener: (t, f) => listeners.push(f), removeEventListener() {} }
  return { matchMedia: () => mq, set(v) { matches = !!v; for (const f of listeners) f({ matches }) } }
}

/** A ResizeObserver the test drives: resize(el, w, h) sets the size and calls the observers of el. */
function createResize() {
  const observers = []
  class ResizeObserver {
    constructor(cb) { this.cb = cb; this.els = new Set(); observers.push(this) }
    observe(el) { this.els.add(el) }
    unobserve(el) { this.els.delete(el) }
    disconnect() { this.els.clear() }
  }
  return {
    ResizeObserver,
    resize(el, w, h) {
      el.clientWidth = w
      el.clientHeight = h
      for (const o of observers) if (o.els.has(el)) o.cb([{ target: el, contentRect: { width: w, height: h } }])
    },
  }
}

/** Put a document, window and clock on globalThis; returns them and restore(). */
export function install({ reduced = false } = {}) {
  const document = createDocument()
  const clock = createClock()
  const media = createMedia(reduced)
  const resize = createResize()
  // The timers too: a view uses the page's globals, and the contract test counts what it leaves running.
  const names = ['document', 'window', 'requestAnimationFrame', 'cancelAnimationFrame', 'matchMedia', 'ResizeObserver', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']
  const saved = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)])
  const window = { document, matchMedia: media.matchMedia, ResizeObserver: resize.ResizeObserver, requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, setInterval: clock.setInterval, clearInterval: clock.clearInterval, performance: { now: clock.now } }
  const set = (n, v) => Object.defineProperty(globalThis, n, { value: v, configurable: true, writable: true })
  set('document', document)
  set('window', window)
  set('requestAnimationFrame', clock.requestAnimationFrame)
  set('cancelAnimationFrame', clock.cancelAnimationFrame)
  set('matchMedia', media.matchMedia)
  set('ResizeObserver', resize.ResizeObserver)
  for (const n of ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval']) set(n, clock[n])
  const restore = () => { for (const [n, d] of saved) { if (d) Object.defineProperty(globalThis, n, d); else delete globalThis[n] } }
  return { document, window, clock, media, resize, restore }
}
