// The whole of a small run against a real daemon, with stand-in agents: a lead makes a team in its own tab, joins,
// hires, marks, gives a star, and exports into the folder the person chose. No real agent runs.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLUGIN } from '../testkit/agentloft.mjs'
import {
  expect, freshProject, installAgentPlugins, linkAndApprove, openQa, pluginDaemon, standInLog, standInSessions, sync, test, typeLine,
  untilStatus, type Client, type Daemon, type PluginId, type ProjectId, type TerminalId,
} from './agentloft.ts'

const TEAM = 'bronos.team' as PluginId
let daemon: Daemon
let owner: Client
let project: ProjectId
let lead: TerminalId
let runs = 0

test.beforeEach(async () => {
  daemon = await pluginDaemon()
  owner = await daemon.trusted()
  project = (await freshProject(daemon, owner, 'harbor', 0)).project
  await installAgentPlugins(daemon, [project])
  await linkAndApprove(daemon, PLUGIN, [project])
  lead = await openQa(owner, project, 'lead')
  await untilStatus(owner, lead, 'waiting')
})
test.afterEach(() => daemon?.stop())

/** Runs a command as the agent in `terminal`, in its own tab; answers what it printed and its exit code. */
async function as(terminal: TerminalId, command: string): Promise<{ out: string; code: number }> {
  const file = join(daemon.home, `out-${++runs}`)
  await untilStatus(owner, terminal, 'waiting')
  await typeLine(owner, terminal, `run { ${command}; } > ${file} 2>&1; echo $? > ${file}.code`)
  await expect.poll(() => existsSync(`${file}.code`) && readFileSync(`${file}.code`, 'utf8').trim() !== '', { timeout: 35_000 }).toBe(true)
  await untilStatus(owner, terminal, 'waiting')
  return { out: readFileSync(file, 'utf8'), code: Number(readFileSync(`${file}.code`, 'utf8')) }
}

async function begin() {
  const made = await as(lead, 'aloft team start "Webhook retries"')
  expect(made.code, made.out).toBe(0)
  const joined = await as(lead, /aloft room join \S+/.exec(made.out)![0])
  expect(joined.code, joined.out).toBe(0)
}

async function hire(name: string, kickoff: string, more = '') {
  const file = join(daemon.home, `${name}.md`)
  writeFileSync(file, kickoff)
  const hired = await as(lead, `aloft --stdin team hire ${name} --agent qa ${more} < ${file}`)
  expect(hired.code, hired.out).toBe(0)
  return (await sync(owner)).rooms[0]!.members.find((m) => m.name === name)!.terminal
}

test('a lead hires, the member gets its kickoff and nobody else, and the run is exported and ended', async () => {
  const exports = join(daemon.home, 'exports')
  mkdirSync(exports)
  await begin()
  const bob = await hire('dev-bob', 'Fix the retries.\n\nWork in the worktree wt/bob.')
  const pasted = () => standInSessions(daemon).flatMap((s) => standInLog(daemon, s, 'paste.log')).map((l) => String(l.paste ?? ''))
  await expect.poll(() => pasted().filter((p) => p.includes('Work in the worktree wt/bob.')).length).toBe(1)
  expect(pasted().find((p) => p.includes('wt/bob'))).toContain('You are "dev-bob", a member of the team "Webhook retries"')
  await expect.poll(async () => (await as(lead, 'aloft team list')).out).not.toContain('kickoff waiting')

  expect((await as(bob, 'aloft team session s-123')).out).toContain('recorded dev-bob')
  const no = await as(bob, 'aloft team mark sneaky')
  expect([no.code, no.out]).toEqual([1, 'only a coordinator of the team may do that\n'])
  expect((await as(lead, 'aloft team mark "plan done"')).code).toBe(0)
  expect((await as(lead, 'aloft team star dev-bob "found the race"')).code).toBe(0)
  expect((await as(bob, 'aloft room read')).out).toContain('The person gave you a star: found the race')
  expect((await as(lead, 'aloft room doc put shared/plans/one.md "step one"')).code).toBe(0)
  expect((await as(bob, 'aloft room doc ls')).out, 'no kickoff among the documents').not.toContain('kickoff')

  // No folder chosen: nothing ends.
  const early = await as(lead, 'aloft team end')
  expect(early.code).toBe(1)
  expect(early.out).toContain('no export folder is set')
  expect((await sync(owner)).rooms[0]!.ended).toBe(false)

  await owner.call('plugin.settings.grant', { plugin: TEAM, key: 'exportDir', value: exports })
  const ended = await as(lead, 'aloft team end')
  expect(ended.code, ended.out).toBe(0)
  expect((await sync(owner)).rooms[0]!.ended).toBe(true)
  const [dir] = readdirSync(exports)
  const read = (path: string) => readFileSync(join(exports, dir!, path), 'utf8')
  expect(dir).toMatch(/^webhook-retries-\d{8}-\d{4}$/)
  expect(read('docs/shared/plans/one.md')).toBe('step one')
  expect(read('kickoffs/dev-bob.md')).toBe('Fix the retries.\n\nWork in the worktree wt/bob.')
  expect(read('log.jsonl')).toContain('found the race')
  const team = JSON.parse(read('team.json'))
  expect(team.members).toMatchObject([
    { name: 'lead', coordinator: true, lead: true, agent: 'qa' },
    { name: 'dev-bob', coordinator: false, agent: 'qa', kickoff: 'delivered', sessions: ['s-123'] },
  ])
  expect(team.marks).toMatchObject([{ label: 'plan done', by: 'lead' }])
  expect(team.stars).toMatchObject([{ name: 'dev-bob', reason: 'found the race' }])
})

test('a room the person ended, after a restart of the daemon, is still exported by its lead', async () => {
  await begin()
  await hire('dev-bob', 'Wait.')
  await as(lead, 'aloft team mark "half way"')
  await daemon.restart()
  owner = await daemon.trusted()
  const listed = await as(lead, 'aloft team list')
  expect(listed.out).toContain('Webhook retries (paused')
  expect(listed.out).toContain('dev-bob')
  await owner.call('room.end', { room: (await sync(owner)).rooms[0]!.id })
  const exports = join(daemon.home, 'exports')
  mkdirSync(exports)
  await owner.call('plugin.settings.grant', { plugin: TEAM, key: 'exportDir', value: exports })
  for (let i = 0; i < 2; i++) {
    const done = await as(lead, 'aloft team export')
    expect(done.code, done.out).toBe(0)
  }
  const dirs = readdirSync(exports)
  expect(dirs, 'a second export writes over nothing').toHaveLength(2)
  expect(JSON.parse(readFileSync(join(exports, dirs[0]!, 'team.json'), 'utf8')).marks).toMatchObject([{ label: 'half way' }])
})

test('a member in a worktree is let go: its tab closes, but not one the person typed in', async () => {
  await begin()
  const { folder } = (await sync(owner)).projects.find((p) => p.id === project)!
  mkdirSync(join(folder!, 'wt/bob'), { recursive: true })
  const bob = await hire('dev-bob', 'Wait.', '--cwd wt/bob')
  const eve = await hire('dev-eve', 'Wait.')
  expect((await as(eve, 'pwd')).out.trim(), 'the project’s folder without --cwd').not.toContain('wt/bob')
  const no = await as(lead, `aloft --stdin team hire dev-kim --agent qa --cwd ../.. < ${join(daemon.home, 'dev-bob.md')}`)
  expect([no.code, no.out]).toEqual([1, expect.stringContaining('not a folder in the project')])
  const fired = await as(lead, 'aloft team fire dev-bob')
  expect([fired.code, fired.out]).toEqual([0, 'dev-bob is out of the team; its tab is closed\n'])
  expect((await as(lead, 'aloft team fire dev-eve')).out).toContain('stays open')
  const { tabs, rooms } = await sync(owner)
  expect(tabs.map((t) => t.terminal)).not.toContain(bob)
  expect(tabs.map((t) => t.terminal)).toContain(eve)
  expect(rooms[0]!.members.map((m) => m.name)).toEqual(['lead'])
})
