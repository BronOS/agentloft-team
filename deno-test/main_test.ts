// `backend/main.ts` against a fake ctx: what it asks of agentloft for a hire and an export. Deno runs it.

import plugin from '../backend/main.ts'

// deno-lint-ignore no-explicit-any -- the fake plays agentloft's side of every call
type Any = any
const same = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${JSON.stringify(a)} != ${JSON.stringify(b)}`)
}

Deno.test('it hires into the room, keeps the late outcome, pages the store and writes only to the export folder', async () => {
  const stored = new Map<string, Any>()
  const asked: Any[] = []
  let command: Any, outcome: Any, settle: Any, pages: Any, message: Any, show: Any
  const watching = new Set<Any>()
  const members: Any[] = []
  const ctx: Any = {
    log: { warn: (m: string) => asked.push(['warn', m]) },
    storage: {
      app: {
        get: (k: string) => Promise.resolve(stored.has(k) ? { value: structuredClone(stored.get(k)), revision: '1' } : null),
        set: (k: string, v: Any) => (stored.set(k, structuredClone(v)), Promise.resolve({ revision: '1' })),
        delete: (k: string) => (stored.delete(k), Promise.resolve()),
        // One key a page.
        list: ({ prefix, after = '' }: Any) => {
          const keys = [...stored.keys()].filter((k) => k.startsWith(prefix) && k > after).sort()
          return Promise.resolve({ keys: keys.slice(0, 1).map((key) => ({ key, revision: '1' })), ...(keys.length > 1 ? { next: keys[0] } : {}) })
        },
      },
    },
    settings: { get: () => Promise.resolve({ exportDir: '/x' }) },
    commands: { register: (_: string, h: Any) => (command = h) },
    agents: {
      kinds: () => Promise.resolve([{ id: 'claude', label: 'Claude Code', state: 'ready' }]),
      list: () => Promise.resolve([{ terminal: 1, agent: 'claude', isolated: false }]),
      send: () => Promise.resolve({ id: 's1', outcome: new Promise((r) => (settle = r)) }),
      onSendOutcome: (h: Any) => (outcome = h),
      watch: (h: Any, o: Any) => {
        same(o, { project: 'p' })
        watching.add(h)
        h([{ terminal: 1, status: 'busy' }, { terminal: 7, status: 'needsYou' }])
        return Promise.resolve({ dispose: () => watching.delete(h) })
      },
    },
    actions: { on: (id: string, h: Any) => (same(id, 'show'), (show = h)) },
    terminals: { reveal: (terminal: number, o: Any) => (asked.push(['reveal', terminal, o]), Promise.resolve()) },
    views: {
      onMessage: (view: string, h: Any) => (same(view, 'dashboard'), (message = h)),
      watch: (view: string, h: Any) => (same(view, 'dashboard'), (pages = h), h([]), Promise.resolve({ dispose() {} })),
      open: (o: Any) => (asked.push(['view', o]), Promise.resolve({})),
    },
    rooms: {
      list: () => Promise.resolve([{ id: 5, ended: false, paused: false, members }]),
      create: () => Promise.resolve(5),
      invite: () => Promise.resolve({ command: 'aloft room join x' }),
      open: (room: number, how: Any) => {
        asked.push(['open', room, how])
        members.push({ name: how.name, terminal: 7, coordinator: false, unread: 0 })
        return Promise.resolve({ terminal: 7 })
      },
      log: () => Promise.resolve({ messages: [], more: false }),
      docs: () => ({ list: () => Promise.resolve([]) }),
    },
    files: {
      stat: (_: string, o: Any) => (same(o, { root: { setting: 'exportDir' } }), Promise.resolve(null)),
      write: (path: string, _: string, o: Any) => {
        same(o, { root: { setting: 'exportDir' }, ifRevision: null, private: true })
        asked.push(['write', path.split('/').slice(1).join('/')])
        return Promise.resolve({ revision: '1' })
      },
    },
  }
  await (plugin as Any).activate(ctx)
  const run = async (argv: string[], stdin: string | null = null) => {
    const r = await command({ argv, stdin: stdin && new TextEncoder().encode(stdin), from: { principal: { kind: 'agent', terminal: 1 }, project: 'p' } })
    if (r.code !== 0) throw new Error(r.stdout)
  }
  await run(['start', 'T'])
  members.push({ name: 'lead', terminal: 1, coordinator: true, unread: 0 })
  await run(['hire', 'bob', '--agent', 'claude'], 'Go.')
  same(asked.shift(), ['view', { view: 'dashboard', host: 'zone', key: 'dashboard', project: 'p', focus: 'none' }])
  same(asked[0], ['open', 5, { agent: 'claude', name: 'bob', coordinator: false }])
  same(stored.get('team/5').members.bob.kickoff, 'waiting')
  settle({ id: 's1', outcome: 'delivered' })
  await new Promise((r) => setTimeout(r, 20))
  same(stored.get('team/5').members.bob.kickoff, 'delivered')
  outcome({ id: 'unknown', outcome: 'dropped' })
  await run(['export'])
  same(asked.slice(1), [['write', 'kickoffs/bob.md'], ['write', 'log.jsonl'], ['write', 'team.json']])

  // The Team dashboard: opened by the owner's action, told of the team while it is seen, and quiet after.
  const owner = { principal: { kind: 'owner' }, project: 'p', client: 'c' }
  await show({ view: null }, { ...owner, guest: 'read' })
  await show({ view: null }, owner)
  same(asked.at(-1), ['view', { view: 'dashboard', host: 'zone', key: 'dashboard', project: 'p', focus: 'take' }])
  same(asked.length, 5)
  const got: Any[] = []
  const page = { instance: 'i', shown: true, from: owner, post: (m: Any) => (got.push(structuredClone(m)), Promise.resolve()) }
  const told = () => new Promise((r) => setTimeout(r, 20))
  pages([page])
  await told()
  same(got.at(-1).team.members.map((m: Any) => [m.name, m.status]), [['lead', 'working'], ['bob', 'needs-permission']])
  await message({ type: 'view', key: 'ship' }, page)
  same(stored.get('dashboard/view'), 'ship')
  await message({ type: 'show', room: 5, name: 'bob' }, page)
  same(asked.at(-1), ['reveal', 7, { client: 'c' }])
  pages([])
  await told()
  // Deno fails the test on a timer left running.
  same(watching.size, 0)
})
