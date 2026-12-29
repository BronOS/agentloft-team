// `aloft team`, over a small host: what `main.ts` gives it from `ctx` (tests give a fake). Plain JavaScript so node runs
// its tests. A team is one room this plugin made and a record beside it: members with their sessions, marks and stars.

import { record, writeExport } from './export.js'
import { kickoffText, line, oneLine, parse, prompt, Refusal } from './text.js'

export const MAX_MARKS = 200
export const MAX_STARS = 200
const MAX_SESSIONS = 20
const NEWER = 'agentloft 0.5 or later: update it first'
/** How long `hire` looks for its kickoff's outcome: a refusal comes at once. */
const KICKOFF_CHECK_MS = 2000

export const USAGE = [
  'aloft team start "<title>" [--as <name>]          make a team; then run the join command it prints',
  'aloft --stdin team hire <name> --agent <id> [--model <id>] [--effort <id>] [--coordinator]',
  '      [--cwd <folder in the project>] [--mode code] < kickoff.md',
  'aloft team fire <name>                            take a member out, and close its tab unless the person used it',
  'aloft team kickoff <name>                         send a kickoff again that never arrived (--stdin: another text)',
  'aloft team list [--json]                          the members, past ones too',
  'aloft team session <id>                           record your own session id',
  'aloft team mark "<label>"                         a point on the timeline',
  'aloft team star <name> "<reason>"                 the person’s star for a member',
  'aloft team export                                 write the export, also after the room has ended (the person may, in a shell of their own)',
  'aloft team end [--no-export]                      export, then end the room',
  'Only a coordinator hires, fires, sends a kickoff again, marks, stars, exports and ends.',
].join('\n')

const say = (e) => (e && typeof e === 'object' && 'message' in e ? e.message : String(e))
const ok = (text) => ({ stdout: `${text}\n`, code: 0 })

/**
 * Answers one call, `{ argv, stdin, from, signal }`, with `{ stdout, code }`. `host` is
 * `{ rooms(project), create(project, title), show(project) (the dashboard, the first time in a project), invite(room, name), hire(room, options) -> terminal, send(terminal, text),
 * newer (this agentloft can remove a member and knows `cwd` and `mode`), remove(room, name) -> whether its tab closed,
 * outcome(send, ms), tell(room, name, text) -> 'sent' | 'held' | 'full', end(room), drop(room), log(room, after),
 * docs(room), doc(room, path), kinds(), agents(project), folder(), exists(name), write(path, text) (makes the folders on the way),
 * teams: { all(), save(team), forget(room) }, kickoffs: { of(room), save(room, name, text) }, alone(run), now() }`.
 */
export async function run(host, call) {
  try {
    // One at a time: two commands never write one team's record over each other.
    return await host.alone(() => {
      // It waited behind another past its own time: nobody hears its answer, so it does nothing.
      if (call.signal?.aborted) throw new Refusal('stopped before it began')
      return work(host, call)
    })
  } catch (e) {
    return { stdout: `${say(e)}\n`, code: 1 }
  }
}

function work(host, { argv, stdin, from, signal }) {
  const [sub, ...rest] = argv
  if (sub === undefined || sub === 'help' || sub === '--help') return { stdout: `${USAGE}\n`, code: sub === undefined ? 1 : 0 }
  if (rest[0] === '--help') return ok(USAGE)
  const kind = from?.principal?.kind
  // The lead's tab may be gone: the person can still have the export.
  if (sub === 'export' && !from?.guest && from?.project && (kind === 'localShell' || kind === 'owner')) {
    return exported(host, { project: from.project }, parse(rest), signal)
  }
  if (from?.guest || kind !== 'agent' || !from.project) {
    throw new Refusal('aloft team is for an agent in one of your tabs: ask one to run it')
  }
  const me = { terminal: from.principal.terminal, project: from.project }
  switch (sub) {
    case 'start':
      return start(host, me, parse(rest, ['as']))
    case 'hire':
      return hire(host, me, parse(rest, ['agent', 'model', 'effort', 'cwd', 'mode'], ['coordinator']), stdin)
    case 'kickoff':
      return resend(host, me, parse(rest), stdin)
    case 'list':
      return list(host, me, parse(rest, [], ['json']))
    case 'session':
      return session(host, me, parse(rest))
    case 'mark':
      return mark(host, me, parse(rest))
    case 'star':
      return star(host, me, parse(rest))
    case 'export':
      return exported(host, me, parse(rest), signal)
    case 'end':
      return end(host, me, parse(rest, [], ['no-export']), signal)
    case 'fire':
      return fire(host, me, parse(rest))
    default:
      throw new Refusal(`no such subcommand: ${oneLine(sub)}\n\n${USAGE}`)
  }
}

const none = (words) => {
  if (words.length) throw new Refusal(`what is “${oneLine(words[0])}” for? (aloft team help)`)
}

/** The open team the caller is a member of: its room, its record, and the caller's name and place in it. */
async function mine(host, me) {
  const teams = await host.teams.all()
  for (const room of await host.rooms(me.project)) {
    const seat = !room.ended && room.members.find((m) => m.terminal === me.terminal)
    const team = seat && teams.find((t) => t.room === room.id)
    if (!team) continue
    if (seen(team, room, host.now())) await host.teams.save(team)
    return { room, team, name: seat.name, coordinator: seat.coordinator }
  }
  throw new Refusal('you are in no team: aloft team start "<title>" makes one')
}

async function leading(host, me) {
  const at = await mine(host, me)
  if (!at.coordinator) throw new Refusal('only a coordinator of the team may do that')
  return at
}

/** Brings the record up to who is in the room now; answers whether it changed. */
function seen(team, room, now) {
  let changed = false
  for (const m of room.members) {
    const known = Object.hasOwn(team.members, m.name) ? team.members[m.name] : undefined
    if (known?.terminal === m.terminal && known.gone === undefined) continue
    if (known) delete known.gone
    team.members[m.name] = { ...known, terminal: m.terminal, coordinator: m.coordinator, at: known?.at ?? now, sessions: known?.sessions ?? [] }
    // In the room and not in the record: its hire was cut off in between.
    if (!known) team.members[m.name].kickoff = 'not sent'
    changed = true
  }
  for (const [name, m] of Object.entries(team.members)) {
    if (m.gone === undefined && !room.members.some((r) => r.name === name)) {
      m.gone = now
      changed = true
    }
  }
  return changed
}

async function start(host, me, { words, opts }) {
  const title = line('a title', words.join(' '), 80)
  const self = (await host.agents(me.project)).find((a) => a.terminal === me.terminal)
  if (!self || self.isolated) throw new Refusal('an isolated agent cannot lead a team')
  const rooms = await host.rooms(me.project)
  if (rooms.some((r) => !r.ended && r.members.some((m) => m.terminal === me.terminal))) throw new Refusal('you are in a team already')
  await forgetDeleted(host, me.project, rooms)
  // Started already, and its join command not run: that team again, with a new command.
  const waiting = (await host.teams.all()).find((t) => t.lead === me.terminal && rooms.some((r) => r.id === t.room && !r.ended && !r.members.length))
  if (waiting) {
    const command = await host.invite(waiting.room, waiting.leadName)
    return ok(joining(`the team "${waiting.title}" is made already`, command, self))
  }
  const room = await host.create(me.project, title)
  const leadName = opts.as ?? 'lead'
  let command
  try {
    command = await host.invite(room, leadName)
    const lead = { terminal: me.terminal, coordinator: true, lead: true, agent: self.agent, model: self.model, effort: self.effort, at: host.now(), sessions: [] }
    await host.teams.save({ room, project: me.project, title, lead: me.terminal, leadName, started: host.now(), members: { [leadName]: lead }, marks: [], stars: [] })
  } catch (e) {
    // A name the room refuses, or a record not kept: no empty room is left behind.
    await host.drop(room)
    throw e
  }
  await host.show(me.project)
  return ok(joining(`made the team "${title}"`, command, self))
}

const joining = (what, command, self) =>
  [
    `${what}; join it now as its lead (the command works once, for ten minutes):`,
    command,
    ...(self.agent === 'claude' ? ['Then record your session: aloft team session "$CLAUDE_CODE_SESSION_ID"'] : []),
    'The person can watch the team in the Team dashboard: “Show Team dashboard” in the command palette. Tell them so.',
  ].join('\n')

/** Records of rooms the person has deleted go too. */
async function forgetDeleted(host, project, rooms) {
  for (const t of await host.teams.all()) {
    if (t.project === project && !rooms.some((r) => r.id === t.room)) await host.teams.forget(t.room)
  }
}

async function hire(host, me, { words, opts }, stdin) {
  const [name, ...extra] = words
  if (!name) throw new Refusal(`name the member\n\n${USAGE}`)
  none(extra)
  if (!opts.agent) throw new Refusal('say which agent: --agent claude, --agent codex')
  // An older agentloft would start it in another folder, or without the mode, and not say so.
  if ((opts.cwd !== undefined || opts.mode !== undefined) && !host.newer) throw new Refusal(`--cwd and --mode need ${NEWER}`)
  const { team, name: by } = await leading(host, me)
  if (Object.hasOwn(team.members, name)) throw new Refusal(`this team has had a member named ${oneLine(name)}: a name stays one member’s, so pick another`)
  const kickoff = kickoffText(stdin)
  const text = prompt({ title: team.title, name, lead: team.leadName, by, agent: opts.agent, coordinator: !!opts.coordinator }, kickoff)
  const kinds = await host.kinds()
  const kind = kinds.find((k) => k.id === opts.agent)
  if (!kind) throw new Refusal(`no agent named ${oneLine(opts.agent)} (there are: ${kinds.map((k) => k.id).join(', ')})`)
  if (kind.state !== 'ready') throw new Refusal(`${kind.label} cannot start now (${kind.state}${kind.note ? `: ${kind.note}` : ''})`)
  const how = { agent: opts.agent, name, coordinator: !!opts.coordinator, model: opts.model, effort: opts.effort, cwd: opts.cwd, mode: opts.mode }
  // Each step is kept before the next: whatever stops this halfway, `kickoff` can send what was not sent.
  await host.kickoffs.save(team.room, name, kickoff)
  const terminal = await host.hire(team.room, how)
  const { name: _, ...rest } = how
  team.members[name] = { terminal, ...rest, by, at: host.now(), sessions: [], kickoff: 'not sent' }
  await host.teams.save(team)
  return deliver(host, team, name, text, `hired ${name} (${kind.label}) in tab #${terminal}`)
}

/** Types a member's prompt into its tab, and keeps what became of it. */
async function deliver(host, team, name, text, done) {
  const member = team.members[name]
  const send = await host.send(member.terminal, text)
  Object.assign(member, { send, kickoff: 'waiting' })
  await host.teams.save(team)
  const outcome = await host.outcome(send, KICKOFF_CHECK_MS)
  if (outcome) {
    member.kickoff = said(outcome)
    await host.teams.save(team)
    if (outcome.outcome !== 'delivered') {
      return { stdout: `${name} is in tab #${member.terminal}, but its kickoff was ${member.kickoff}: it was told nothing (aloft team kickoff ${name} sends it again)\n`, code: 1 }
    }
  }
  return ok(`${done}${outcome ? '' : '; its kickoff is typed when it is ready'}`)
}

/** A kickoff that never arrived, again: a restart of agentloft forgets the texts that waited, and says nothing of them. */
async function resend(host, me, { words }, stdin) {
  const [name, ...extra] = words
  if (!name) throw new Refusal('name the member whose kickoff to send again')
  none(extra)
  const { room, team, name: by } = await leading(host, me)
  const member = team.members[name]
  if (!member || !room.members.some((m) => m.name === name)) throw new Refusal(`no member named ${oneLine(name)} is in the team now`)
  if (member.lead) throw new Refusal('the lead has no kickoff')
  if (member.kickoff === 'delivered') throw new Refusal(`${name} has its kickoff: tell it more with aloft room send`)
  const agent = (await host.agents(me.project)).find((a) => a.terminal === member.terminal)
  if (agent?.queued > 0) throw new Refusal(`a text still waits to be typed into ${name}’s tab: its kickoff may come yet`)
  const kickoff = stdin ? kickoffText(stdin) : (await host.kickoffs.of(team.room))[name]
  if (!kickoff) throw new Refusal(`no kickoff is kept for ${name}: aloft --stdin team kickoff ${name} < kickoff.md`)
  member.agent ??= agent?.agent
  const text = prompt({ title: team.title, name, lead: team.leadName, by: member.by ?? by, agent: member.agent, coordinator: member.coordinator }, kickoff)
  if (stdin) await host.kickoffs.save(team.room, name, kickoff)
  return deliver(host, team, name, text, `sent ${name} its kickoff again`)
}

const said = (o) => `${o.outcome}${o.reason ? ` (${o.reason})` : ''}`

/** A kickoff's outcome that came after `hire` had answered. One that never arrives is told to the lead. */
export function settled(host, outcome) {
  return host.alone(async () => {
    for (const team of await host.teams.all()) {
      const member = Object.values(team.members).find((m) => m.send === outcome.id)
      if (!member || member.kickoff !== 'waiting') continue
      member.kickoff = said(outcome)
      await host.teams.save(team)
      // A closed tab the room tells by itself.
      if (outcome.outcome === 'delivered' || outcome.reason === 'closed') return
      const name = Object.keys(team.members).find((n) => team.members[n] === member)
      await host.tell(team.room, team.leadName, `The kickoff of ${name} was ${member.kickoff}: it was told nothing. aloft team kickoff ${name} sends it again.`)
      return
    }
  })
}

/** Takes out a member this team hired; agentloft keeps the tab of one the person typed to. */
async function fire(host, me, { words }) {
  const [name, ...extra] = words
  if (!name) throw new Refusal('name the member to take out')
  none(extra)
  if (!host.newer) throw new Refusal(`taking a member out needs ${NEWER} (until then the person removes it in the room, by its row’s menu, and closes its tab)`)
  const { room, team, name: by } = await leading(host, me)
  if (name === by) throw new Refusal('you cannot take yourself out: aloft room leave')
  if (!room.members.some((m) => m.name === name)) throw new Refusal(`no member named ${oneLine(name)} is in the team now`)
  const closed = await host.remove(team.room, name)
  Object.assign(team.members[name], { gone: host.now(), firedBy: by })
  await host.teams.save(team)
  const tab = closed ? 'its tab is closed' : `its tab #${team.members[name].terminal} stays open: the person typed there or moved it, so it is theirs to close`
  return ok(`${name} is out of the team; ${tab}`)
}

async function list(host, me, { words, opts }) {
  none(words)
  const { room, team } = await mine(host, me)
  const agents = await host.agents(me.project)
  const members = record(team, host.now()).members.map((m) => {
    const seat = room.members.find((r) => r.name === m.name)
    const status = seat ? agents.find((a) => a.terminal === seat.terminal)?.status ?? 'unknown' : m.seenGone ? 'gone' : 'not joined yet'
    return { ...m, status, unread: seat?.unread ?? 0 }
  })
  if (opts.json) return ok(JSON.stringify({ title: team.title, paused: room.paused, members }))
  const rows = members.map((m) => {
    const what = [m.agent, m.model, m.effort].filter(Boolean).join(' ')
    const notes = [
      m.coordinator && 'coordinator',
      m.unread > 0 && `${m.unread} unread`,
      m.kickoff && m.kickoff !== 'delivered' && `kickoff ${m.kickoff}`,
      m.sessions.length === 0 && 'no session recorded',
    ].filter(Boolean)
    return `${m.name}  #${m.tab}  ${what}  ${m.status}${notes.length ? `  (${notes.join(', ')})` : ''}`
  })
  return ok([`${team.title}${room.paused ? ' (paused: the person resumes it in the room)' : ''}`, ...rows].join('\n'))
}

async function session(host, me, { words }) {
  const [id, ...extra] = words
  none(extra)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(id ?? '')) throw new Refusal('give your session’s id (Claude Code has it in $CLAUDE_CODE_SESSION_ID)')
  const { team, name } = await mine(host, me)
  const member = team.members[name]
  if (!member.sessions.includes(id)) {
    if (member.sessions.length >= MAX_SESSIONS) throw new Refusal(`at most ${MAX_SESSIONS} sessions are kept for one member`)
    member.sessions.push(id)
    await host.teams.save(team)
  }
  return ok(`recorded ${name}’s session`)
}

async function mark(host, me, { words }) {
  const label = line('a label', words.join(' '), 200)
  const { team, name } = await leading(host, me)
  if (team.marks.length >= MAX_MARKS) throw new Refusal(`a team has at most ${MAX_MARKS} marks`)
  team.marks.push({ label, by: name, at: host.now() })
  await host.teams.save(team)
  return ok(`marked “${label}”`)
}

async function star(host, me, { words }) {
  const [name, ...why] = words
  const reason = line('a reason', why.join(' '), 300)
  const { room, team, name: by } = await leading(host, me)
  if (!room.members.some((m) => m.name === name)) throw new Refusal(`no member named ${oneLine(name)} is in the team now`)
  if (team.stars.length >= MAX_STARS) throw new Refusal(`a team has at most ${MAX_STARS} stars`)
  const told = await host.tell(team.room, name, `The person gave you a star: ${reason} (recorded by ${by})`)
  if (told === 'full') throw new Refusal(`${name} has too many unread messages to be told: the star is not kept`)
  const { coordinator, agent, model, effort } = team.members[name]
  team.stars.push({ name, reason, by, at: host.now(), coordinator, agent, model, effort })
  await host.teams.save(team)
  return ok(`${name} has a star${told === 'held' ? ' (it is told when the room delivers again)' : ''}`)
}

const kept = ({ dir, lost }) =>
  `exported to ${dir}, in the export folder${lost ? ` (without the ${lost} oldest messages: a room keeps its newest 5,000)` : ''}`

async function exported(host, me, { words }, signal) {
  none(words)
  const { team, ended } = await toExport(host, me)
  if (ended && !team.ended && !team.seenEnded) {
    team.seenEnded = host.now()
    await host.teams.save(team)
  }
  return ok(kept(await writeExport(host, team, await host.kickoffs.of(team.room), signal)))
}

/** The team to export: the one the caller coordinates, or the last one it led, whose room has ended; for the person, the last. */
async function toExport(host, me) {
  const rooms = await host.rooms(me.project)
  if (rooms.some((r) => !r.ended && r.members.some((m) => m.terminal === me.terminal))) return { team: (await leading(host, me)).team }
  const person = me.terminal === undefined
  const past = (await host.teams.all()).filter((t) => rooms.some((r) => r.id === t.room && (person || (r.ended && t.lead === me.terminal))))
  const team = past.sort((a, b) => b.started - a.started)[0]
  if (!team) throw new Refusal(person ? 'no team in this project can be exported' : 'you lead no team that can be exported')
  return { team, ended: rooms.find((r) => r.id === team.room).ended }
}

async function end(host, me, { words, opts }, signal) {
  none(words)
  const { team } = await leading(host, me)
  const done = opts['no-export'] ? undefined : await writeExport(host, { ...team, ended: host.now() }, await host.kickoffs.of(team.room), signal)
  await host.end(team.room)
  team.ended = host.now()
  await host.teams.save(team)
  return ok(`${done ? `${kept(done)}; ` : ''}the team has ended. Its members’ tabs are still open: the person closes them`)
}
