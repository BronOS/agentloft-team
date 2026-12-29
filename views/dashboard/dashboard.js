// The page's start: the shell with this page's own globals.

import { view } from '/sdk/1/view.js'
import { VIEW_KEYS } from './model.js'
import { createShell } from './shell.js'

createShell({
  document,
  view,
  // Only the picked scene is loaded, and only a name of the list ever becomes an address.
  load: (key) => (VIEW_KEYS.includes(key) ? import(`./scenes/${key}.js`) : Promise.reject(new Error('no such view'))),
  clock: {
    now: () => performance.now(),
    wall: () => Date.now(),
    setTimeout: (f, ms) => setTimeout(f, ms),
    clearTimeout: (t) => clearTimeout(t),
    setInterval: (f, ms) => setInterval(f, ms),
    clearInterval: (t) => clearInterval(t),
  },
  matchMedia: (q) => matchMedia(q),
  ResizeObserver,
}).start()
