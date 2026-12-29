// A test daemon with this plugin on, a project and a stand-in agent to lead, which runs `aloft team` in its own tab.

import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PLUGIN } from '../testkit/agentloft.mjs'
import {
  expect, freshProject, installAgentPlugins, linkAndApprove, openQa, pluginDaemon, sync, typeLine, untilStatus, type Client, type PluginId, type TerminalId,
} from './agentloft.ts'

export const TEAM = 'bronos.team' as PluginId

export async function running() {
  const daemon = await pluginDaemon()
  const owner = await daemon.trusted()
  const { project } = await freshProject(daemon, owner, 'harbor', 0)
  await installAgentPlugins(daemon, [project])
  // A copy, as a person would have it: without the tests.
  const dir = join(daemon.home, 'plugins', TEAM)
  for (const part of ['plugin.json', 'backend', 'skills', 'views']) cpSync(join(PLUGIN, part), join(dir, part), { recursive: true })
  await linkAndApprove(daemon, dir, [project])
  const lead = await openQa(owner, project, 'lead')
  await untilStatus(owner, lead, 'waiting')
  let runs = 0
  const r = {
    daemon, project, lead,
    /** Connect it again after a restart of the daemon. */
    owner: owner as Client,
    /** Runs a command as the agent in `terminal`, in its own tab; answers what it printed and its exit code. */
    async as(terminal: TerminalId, command: string): Promise<{ out: string; code: number }> {
      const file = join(daemon.home, `out-${++runs}`)
      await untilStatus(r.owner, terminal, 'waiting')
      await typeLine(r.owner, terminal, `run { ${command}; } > ${file} 2>&1; echo $? > ${file}.code`)
      await expect.poll(() => existsSync(`${file}.code`) && readFileSync(`${file}.code`, 'utf8').trim() !== '', { timeout: 35_000 }).toBe(true)
      await untilStatus(r.owner, terminal, 'waiting')
      return { out: readFileSync(file, 'utf8'), code: Number(readFileSync(`${file}.code`, 'utf8')) }
    },
    async begin() {
      const made = await r.as(lead, 'aloft team start "Webhook retries"')
      expect(made.code, made.out).toBe(0)
      const joined = await r.as(lead, /aloft room join \S+/.exec(made.out)![0])
      expect(joined.code, joined.out).toBe(0)
    },
    async hire(name: string, kickoff: string, more = '') {
      const file = join(daemon.home, `${name}.md`)
      writeFileSync(file, kickoff)
      const hired = await r.as(lead, `aloft --stdin team hire ${name} --agent qa ${more} < ${file}`)
      expect(hired.code, hired.out).toBe(0)
      return (await sync(r.owner)).rooms[0]!.members.find((m) => m.name === name)!.terminal
    },
  }
  return r
}
