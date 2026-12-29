import { load } from '../testkit/agentloft.mjs'

const { defineConfig }: typeof import('@playwright/test') = await load('client/node_modules/@playwright/test/index.mjs')

// No browser: the plugin has no page. Playwright only runs the spec, with agentloft's own test daemon, one a test.
export default defineConfig({ testDir: '.', testMatch: '*.spec.ts', fullyParallel: true, workers: 2, timeout: 90_000, expect: { timeout: 15_000 }, retries: 0, reporter: 'list' })
