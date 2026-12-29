// The plugin's screenshot: the running app with a made-up team, the stand-in as its agents. Nothing in it may name this computer or
// its person.

import { chmodSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { load, PLUGIN } from '../../testkit/agentloft.mjs'
import { expect, freshProject, inStrip, linkAndApprove, sync, test, typeLine, untilStatus, type Daemon, type PluginId, type TerminalId } from '../agentloft.ts'

const { startDaemon, STAND_IN }: typeof import('../../../agentloft/client/e2e/fixture.ts') = await load('client/e2e/fixture.ts')
const { approveBundled, BUNDLED_ROOTS, openAgent }: typeof import('../../../agentloft/client/e2e/goals/agent-helpers.ts') = await load('client/e2e/goals/agent-helpers.ts')
const { ownSettings, signIn }: typeof import('../../../agentloft/client/e2e/pages.ts') = await load('client/e2e/pages.ts')

const TEAM = 'bronos.team' as PluginId
/** What the lead told the person. */
const LEAD = `The checkout has a team of five now, and each has one part:

  dev-tara    the cart keeps its prices while the shop changes them
  dev-milo    a payment that failed is tried again, once
  qa-ines     buys with every test card, on a phone and on a desktop
  design-kai  the page after a payment, with a mock-up for you first
  review-ash  reads every change before it goes in

The plan is in shared/plan.md. Next I wait for qa-ines's report, then I put
the parts together. design-kai has a question for you.
`

let daemon: Daemon
let fakes: string
test.afterAll(async () => {
  await daemon?.stop()
  if (fakes) rmSync(fakes, { recursive: true, force: true })
})

test('Team', async ({ context, page }) => {
  fakes = mkdtempSync('/tmp/al-e2e-fakes-')
  // The stand-in as Claude Code: never the real one.
  writeFileSync(join(fakes, 'claude'), `#!/bin/sh\nexec '${STAND_IN}' --as claude --state "$HOME/../stand-in" "$@"\n`)
  chmodSync(join(fakes, 'claude'), 0o755)
  daemon = await startDaemon({ plugins: { bundledRoots: BUNDLED_ROOTS }, fakes: [fakes] })
  const owner = await daemon.trusted()
  const { project } = await freshProject(daemon, owner, 'harbor', 0)
  await approveBundled(daemon, [project])
  const dir = join(daemon.home, 'plugins', TEAM)
  for (const part of ['plugin.json', 'backend', 'skills', 'views']) cpSync(join(PLUGIN, part), join(dir, part), { recursive: true })
  await linkAndApprove(daemon, dir, [project])
  // The helper closes the panel that comes with the plugin; switched on again, it is there.
  for (const on of [false, true]) await owner.call('plugin.enable', { plugin: TEAM, project, on })

  let runs = 0
  const as = async (terminal: TerminalId, command: string) => {
    const file = join(daemon.home, `out-${++runs}`)
    await untilStatus(owner, terminal, 'waiting')
    await typeLine(owner, terminal, `run { ${command}; } > ${file} 2>&1; echo $? > ${file}.code`)
    await expect.poll(() => existsSync(`${file}.code`) && readFileSync(`${file}.code`, 'utf8').trim(), { timeout: 35_000 }).toBe('0')
    return readFileSync(file, 'utf8')
  }
  const lead = await openAgent(owner, project, 'claude', 'lead')
  await as(lead, /aloft room join \S+/.exec(await as(lead, 'aloft team start "Checkout v2"'))![0])
  const kickoff = join(daemon.home, 'kickoff.md')
  writeFileSync(kickoff, 'Wait.')
  for (const name of ['dev-tara', 'dev-milo', 'qa-ines', 'design-kai', 'review-ash']) await as(lead, `aloft --stdin team hire ${name} --agent claude < ${kickoff}`)
  const of = async (name: string) => (await sync(owner)).rooms[0]!.members.find((m) => m.name === name)!.terminal
  await as(lead, 'aloft team star qa-ines "found the double payment"')
  await as(lead, 'aloft room send all "The plan is in shared/plan.md. Ask me before you change what two of you use."')
  await as(await of('dev-tara'), 'aloft room send qa-ines "The cart is ready to test, on the branch cart-prices."')
  await as(await of('qa-ines'), 'aloft room send dev-tara "Thanks. Eleven of twelve cards work; the last one pays twice."')
  await as(await of('design-kai'), 'aloft room send lead "The mock-up is ready. One question for the person first."')

  for (const name of ['lead', 'dev-tara', 'dev-milo', 'qa-ines', 'design-kai', 'review-ash']) await as(await of(name), 'aloft room read')

  const words = join(daemon.home, 'lead.txt')
  writeFileSync(words, LEAD)
  await untilStatus(owner, lead, 'waiting')
  // To the terminal itself, and it goes on working: nothing of the stand-in's own is printed around it.
  await typeLine(owner, lead, `run { printf '\\033[2J\\033[3J\\033[H'; cat ${words}; } > /dev/tty; sleep 80`)
  for (const name of ['dev-tara', 'dev-milo', 'review-ash']) {
    await untilStatus(owner, await of(name), 'waiting')
    await typeLine(owner, await of(name), 'sleep 80000')
  }
  await untilStatus(owner, await of('design-kai'), 'waiting')
  await typeLine(owner, await of('design-kai'), 'ask')

  await ownSettings(context, { scheme: 'light' })
  await signIn(page, daemon)
  await page.goto(`${daemon.url}/p/${project}/t/${lead}`)
  await page.getByRole('button', { name: 'Left panel', exact: true }).click()
  // A window that never showed the project opens what its panels hold, so a click may close one.
  for (const [side, name] of [['right', /Checkout v2/], ['bottom', /Team dashboard/]] as const) {
    const button = inStrip(page, side, name)
    if ((await button.getAttribute('aria-pressed')) !== 'true') await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
  }
  const dash = page.locator('.vframe:not([hidden]) iframe[title$="a view from Team"]').contentFrame()
  await dash.locator('.viewpick select').selectOption({ label: 'Metro map' })
  await expect(dash.getByRole('button', { name: /^design-kai: needs you/ })).toBeVisible()
  await expect(dash.getByRole('button', { name: /^lead: / })).toHaveAttribute('aria-current', 'true')
  // Room for the team: the person drags the panel's edge up.
  const edge = (await page.locator('.panel.bottom').boundingBox())!
  await page.mouse.move(edge.x + 500, edge.y - 3)
  await page.mouse.down()
  await page.mouse.move(edge.x + 500, edge.y - 113, { steps: 5 })
  await page.mouse.up()
  await page.getByRole('button', { name: 'Fit to this screen' }).click()
  await page.evaluate(async () => void (await document.fonts.ready))
  // The trains go to their places first.
  await page.waitForTimeout(4000)
  await page.screenshot({ path: join(PLUGIN, 'screenshot.png'), caret: 'hide' })
})
