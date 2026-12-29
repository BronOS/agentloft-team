// Team: the `aloft team` command, with which one of the person's agents runs a team in a room. Core keeps the room, its
// messages and documents; this plugin hires, keeps who was hired, the timeline and the stars, and writes the export.
// The work is in `team.js`; this file gives it `ctx`.

import { definePlugin } from 'agentloft:plugin'
import type { Ctx, Json, ProjectId, RoomId, SendHandle, SendOutcome, TerminalId } from 'agentloft:plugin'
import { run, settled } from './team.js'

const EXPORT = { root: { setting: 'exportDir' } } as const
/** Kickoffs whose outcome a `hire` may still wait for. */
const KEPT_SENDS = 50

type Team = { room: RoomId }

export default definePlugin({
  activate(ctx: Ctx) {
    const store = ctx.storage.app
    const keys = async (prefix: string) => {
      const all: string[] = []
      let after: string | undefined
      do {
        const page = await store.list({ prefix, ...(after === undefined ? {} : { after }) })
        all.push(...page.keys.map((k) => k.key))
        after = page.next
      } while (after !== undefined)
      return all
    }
    const value = async (key: string) => (await store.get(key))?.value
    const sends = new Map<string, SendHandle>()
    let last: Promise<unknown> = Promise.resolve()

    const host = {
      now: () => Date.now(),
      alone: <T>(work: () => T | Promise<T>): Promise<T> => {
        const mine = last.then(work)
        last = mine.catch(() => {})
        return mine
      },
      rooms: (project: ProjectId) => ctx.rooms.list({ project }),
      create: (project: ProjectId, title: string) => ctx.rooms.create({ project, title }),
      invite: async (room: RoomId, name: string) => (await ctx.rooms.invite(room, { name, coordinator: true })).command,
      hire: async (room: RoomId, how: { agent: string; name: string; coordinator: boolean; model?: string; effort?: string; cwd?: string; mode?: string }) =>
        (await ctx.rooms.open(room, how)).terminal,
      // Before 0.5 there was no `remove`, and `open` did not know `cwd` and `mode`.
      newer: typeof ctx.rooms.remove === 'function',
      remove: async (room: RoomId, name: string) => (await ctx.rooms.remove(room, name, { close: true })).closed,
      send: async (terminal: TerminalId, text: string) => {
        const handle = await ctx.agents.send(terminal, text)
        sends.set(handle.id, handle)
        while (sends.size > KEPT_SENDS) sends.delete(sends.keys().next().value!)
        handle.outcome.then(noted, (e) => ctx.log.warn(`a kickoff's outcome: ${e}`))
        return handle.id
      },
      outcome: async (id: string, ms: number): Promise<SendOutcome | null> => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const late = new Promise<null>((r) => (timer = setTimeout(() => r(null), ms)))
        try {
          return await Promise.race([sends.get(id)?.outcome ?? late, late])
        } finally {
          clearTimeout(timer)
        }
      },
      tell: async (room: RoomId, name: string, text: string) => (await ctx.rooms.send(room, name, text))[0]?.sent ?? 'full',
      end: (room: RoomId) => ctx.rooms.end(room),
      drop: async (room: RoomId) => {
        await ctx.rooms.end(room)
        await ctx.rooms.delete(room)
      },
      log: (room: RoomId, after: number) => ctx.rooms.log(room, { after }),
      docs: (room: RoomId) => ctx.rooms.docs(room).list(),
      doc: (room: RoomId, path: string) => ctx.rooms.docs(room).get(path),
      kinds: () => ctx.agents.kinds(),
      agents: (project: ProjectId) => ctx.agents.list({ project }),
      folder: async () => (await ctx.settings.get()).exportDir,
      exists: async (path: string) => (await ctx.files.stat(path, EXPORT)) !== null,
      write: async (path: string, text: string) => {
        await ctx.files.write(path, text, { ...EXPORT, ifRevision: null, private: true })
      },
      teams: {
        all: async () => (await Promise.all((await keys('team/')).map(value))).filter((t) => t !== undefined),
        save: async (team: Team) => {
          await store.set(`team/${team.room}`, team as unknown as Json)
        },
        forget: async (room: RoomId) => {
          for (const key of await keys(`kickoff/${room}/`)) await store.delete(key)
          await store.delete(`team/${room}`)
        },
      },
      kickoffs: {
        of: async (room: RoomId) => {
          const prefix = `kickoff/${room}/`
          return Object.fromEntries(await Promise.all((await keys(prefix)).map(async (k) => [k.slice(prefix.length), await value(k)])))
        },
        save: async (room: RoomId, name: string, text: string) => {
          await store.set(`kickoff/${room}/${name}`, text)
        },
      },
    }
    const noted = (outcome: SendOutcome) => settled(host, outcome).catch((e: unknown) => ctx.log.warn(`keeping a kickoff's outcome: ${e}`))
    // One sent before this backend was started again.
    ctx.agents.onSendOutcome((outcome) => void noted(outcome))
    ctx.commands.register('team', (call) => run(host, call))
  },
})
