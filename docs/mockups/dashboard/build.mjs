// Writes index.html beside it, the demo in one file that opens by itself: demo.* with the plugin's own page, the stylesheet and
// the default theme of agentloft, and nothing asked of the network. Run it again after a change of the page.

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { AGENTLOFT, load, PLUGIN } from '../../../testkit/agentloft.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { build } = await load('sdk/node_modules/esbuild/lib/main.js')
const read = (...path) => readFileSync(join(...path), 'utf8')

const themes = read(AGENTLOFT, 'docs/ux/system/themes.js')
const { light, dark } = vm.runInNewContext(`(${themes.slice(themes.indexOf('const THEMES = ') + 15, themes.indexOf('  const q ='))})`).hearth
const vars = (colours) => Object.entries(colours).map(([k, v]) => `--al-${k}: ${v};`).join(' ')
const theme = `:root { color-scheme: light; ${vars(light)} --al-font-ui: Inter, system-ui, sans-serif; --al-font-mono: 'JetBrains Mono', ui-monospace, monospace; }
:root[data-scheme='dark'] { color-scheme: dark; ${vars(dark)} }`
const al = read(AGENTLOFT, 'sdk/releases/1.0.0-dev/al.css').replace(/@font-face \{[^}]*\}/g, '')

const out = await build({ entryPoints: [join(here, 'demo.js')], bundle: true, format: 'esm', write: false, charset: 'utf8', legalComments: 'none', minify: true })
const styles = [al, theme, read(PLUGIN, 'views/dashboard/dashboard.css'), read(here, 'demo.css')].join('\n').replace(/<\//g, '<\\/')
const script = out.outputFiles[0].text.replace(/<\/script/g, '<\\/script')
writeFileSync(join(here, 'index.html'), read(here, 'demo.html').replace('/*STYLES*/', () => styles).replace('/*SCRIPT*/', () => script))
