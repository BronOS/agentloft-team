// The Team dashboard over a real daemon with stand-in agents: it shows who is hired and what they do, a message between two of
// them, a member's tab at a click, a member let go, and every one of its views, and lets the plugin stop once it is closed.

import { ctrlKeysEverywhere, expect, inStrip, signInTrusted, sync, test, untilHosts, type Page } from './agentloft.ts'
import { running, TEAM } from './run.ts'

let r: Awaited<ReturnType<typeof running>>
test.beforeEach(async () => {
  r = await running()
})
test.afterEach(() => r?.daemon.stop())
test.describe.configure({ timeout: 150_000 })

const dash = (page: Page) => page.locator('.vframe:not([hidden]) iframe[title$="a view from Team"]').contentFrame()
const member = (page: Page, name: string) => dash(page).getByRole('button', { name: new RegExp(`^${name}: `) })

/** In the project's window, opens the dashboard with its command. Answers its button on the bottom panel's strip. */
async function opened(page: Page) {
  await page.goto(`${r.daemon.url}/p/${r.project}`)
  await page.getByRole('tabpanel').locator('.xterm').click()
  await page.keyboard.press('Control+Alt+Shift+KeyP')
  const palette = page.getByRole('dialog', { name: 'Command palette' })
  await palette.getByRole('combobox', { name: 'Command' }).fill('team dashboard')
  await palette.getByRole('option', { name: /Team › Show Team dashboard/ }).click()
  const button = inStrip(page, 'bottom', /Team dashboard/)
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  return button
}

test('it shows the team at work: hires, a message, a click to a tab, a member let go, and five views without an error', async ({ context, page }) => {
  const wrong: string[] = []
  // The browser's own question for an icon of the app is not the page's.
  page.on('console', (m) => m.type() === 'error' && !m.location().url.endsWith('/favicon.ico') && wrong.push(`${m.text()} ${m.location().url}`))
  page.on('pageerror', (e) => wrong.push(String(e)))
  ctrlKeysEverywhere(r.daemon)
  await signInTrusted(context, page, r.daemon)
  await opened(page)
  await expect(dash(page).getByText('No team in this project yet.')).toBeVisible()

  await r.begin()
  const bob = await r.hire('dev-bob', 'Wait.')
  await r.hire('dev-eve', 'Wait.')
  await expect(dash(page).locator('.hud')).toContainText('LIVE')
  await expect(dash(page).locator('.hud')).toContainText('Webhook retries')
  for (const name of ['lead', 'dev-bob', 'dev-eve']) await expect(member(page, name)).toBeVisible()
  await expect(member(page, 'dev-bob')).toHaveAccessibleName(/^dev-bob: waiting\. Show dev-bob’s tab/)

  const said = await r.as(bob, 'aloft room send dev-eve "a secret plan"')
  expect(said.code, said.out).toBe(0)
  await expect(dash(page).locator('.last')).toContainText('dev-bob → dev-eve · message')
  await expect(dash(page).locator('body')).not.toContainText('secret')

  await expect(page.getByRole('main'), 'the tab on show').toHaveAccessibleName('lead')
  await expect(member(page, 'lead'), 'its tab is on show').toHaveAttribute('aria-current', 'true')
  await member(page, 'dev-bob').click()
  await expect(page.getByRole('main')).toHaveAccessibleName('dev-bob')
  await expect(member(page, 'lead')).not.toHaveAttribute('aria-current')

  const pick = dash(page).getByLabel('View')
  for (const [key, name] of [['metro', 'Metro map'], ['ship', 'Starship'], ['tank', 'Aquarium'], ['garden', 'Greenhouse'], ['atc', 'Air traffic']] as const) {
    await pick.selectOption({ label: name })
    await expect(dash(page).locator('.scene')).toHaveAttribute('data-view', key)
    for (const who of ['lead', 'dev-bob', 'dev-eve']) await expect(member(page, who)).toBeVisible()
    await expect(member(page, 'dev-bob')).toHaveAttribute('aria-current', 'true')
    await expect(dash(page).locator('[data-member][data-shown]')).toHaveCount(1)
    await expect(dash(page).locator('.dash-line')).toBeHidden()
  }

  expect((await r.as(r.lead, 'aloft team fire dev-eve')).code).toBe(0)
  await expect(member(page, 'dev-eve')).toHaveCount(0)
  await expect(member(page, 'dev-bob')).toBeVisible()

  // The person's choice of view outlives the page.
  await pick.selectOption({ label: 'Aquarium' })
  await page.reload()
  await expect(dash(page).locator('.scene')).toHaveAttribute('data-view', 'tank')
  expect(wrong).toEqual([])
})

test('closed, it leaves nothing running: the plugin stops while its team is open', async ({ context, page }) => {
  ctrlKeysEverywhere(r.daemon)
  await signInTrusted(context, page, r.daemon)
  const button = await opened(page)
  await r.begin()
  await expect(dash(page).locator('.hud')).toContainText('LIVE')
  await button.press('Delete')
  await expect(button).toHaveCount(0)
  await untilHosts(r.owner, TEAM, (hosts) => hosts.every((h) => h.state === 'absent'), 'the backend stopped')
  expect((await sync(r.owner)).rooms[0]!.ended).toBe(false)
})

test('it is on the bottom strip as new once the plugin is on, once only, and one that the person closed stays closed', async ({ context, page }) => {
  await signInTrusted(context, page, r.daemon)
  await page.goto(`${r.daemon.url}/p/${r.project}`)
  const button = inStrip(page, 'bottom', /Team dashboard/)
  await expect(page.getByRole('tabpanel').locator('.xterm')).toBeVisible()
  // The helper that installs it closes what comes with it, so it is switched on again, as a person does.
  for (const on of [false, true]) await r.owner.call('plugin.enable', { plugin: TEAM, project: r.project, on })
  // It covers nothing until it is clicked.
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  await expect(button).toContainText('new')
  await r.begin()
  await expect(button, 'a team opens no second one').toHaveCount(1)
  await button.click()
  await expect(dash(page).locator('.hud')).toContainText('LIVE')
  await button.press('Delete')
  await expect(button).toHaveCount(0)
  expect((await r.as(r.lead, 'aloft team end --no-export')).code).toBe(0)
  await r.begin()
  await expect(page.getByText('Webhook retries').first()).toBeVisible()
  await expect(button).toHaveCount(0)
})
