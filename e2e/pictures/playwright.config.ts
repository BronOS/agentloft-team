import { load } from '../../testkit/agentloft.mjs'

const { defineConfig, devices }: typeof import('@playwright/test') = await load('client/node_modules/@playwright/test/index.mjs')

// Takes screenshot.png again (`node scripts/test.mjs pictures`); no suite runs it. Look at it before it is committed.
export default defineConfig({
  testDir: '.',
  testMatch: '*.shots.ts',
  workers: 1,
  timeout: 55_000,
  expect: { timeout: 15_000 },
  reporter: 'list',
  // The headless shell: full Chromium keeps a plugin's page in a process of its own, and at this scale it pictures that too small.
  // 1600 by 1000 pixels, at a size where the words can still be read when the picture is shown at half of it.
  use: { actionTimeout: 8000, ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1.25, timezoneId: 'UTC', locale: 'en-GB' },
})
