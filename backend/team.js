// `aloft team`, over a small host: what `main.ts` gives it from `ctx` (tests give a fake). Plain JavaScript so node runs
// its tests. A team is one room this plugin made and a record beside it: members with their sessions, marks and stars.

import { record, writeExport } from './export.js'
import { kickoffText, line, oneLine, parse, prompt, Refusal } from './text.js'

export const MAX_MARKS = 200
export const MAX_STARS = 200
const MAX_SESSIONS = 20
/** How long `hire` looks for its kickoff's outcome: a refusal comes at once. */
const KICKOFF_CHECK_MS = 2000

export const USAGE = [
  'aloft team start "<title>" [--as <name>]          make a team; then run the join command it prints',
  'aloft --stdin team hire <name> --agent <id> [--model <id>] [--effort <id>] [--coordinator] < kickoff.md',
  'aloft team list [--json]                          the members, past ones too',
  'aloft team session <id>                           record your own session id',
  'aloft team mark "<label>"                         a point on the timeline',
  'aloft team star <name> "<reason>"                 the person’s star for a member',
  'aloft team export                                 write the export, also after the room has ended',
  'aloft team end [--no-export]                      export, then end the room',
].join('\n')

const say = (e) => (e && typeof e === 'object' && 'message' in e ? e.message : String(e))
const ok = (text) => ({ stdout: `${text}\n`, code: 0 })

/**
 * Answers one call, `{ argv, stdin, from, signal }`, with `{ stdout, code }`. `host` is
 * `{ rooms(project), create(project, title), invite(room, name), hire(room, options) -> terminal, send(terminal, text),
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
  if (from?.guest || from?.principal?.kind !== 'agent' || !from.project) {
    throw new Refusal('aloft team is for an agent in one of your tabs: ask one to run it')
  }
  const me = { terminal: from.principal.terminal, project: from.project }
  switch (sub) {
    case 'start':
      return start(host, me, parse(rest, ['as']))
    case 'hire':
      return hire(host, me, parse(rest, ['agent', 'model', 'effort'], ['coordinator']), stdin)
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
      throw new Refusal('agentloft has no way yet for a plugin to take a member out: the person removes it in the room (its row’s menu) and closes its tab')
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
    const known = team.members[m.name]
    if (known?.terminal === m.terminal && known.gone === undefined) continue
    if (known) delete known.gone
    team.members[m.name] = { ...known, terminal: m.terminal, coordinator: m.coordinator, at: known?.at ?? now, sessions: known?.sessions ?? [] }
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
  return ok(joining(`made the team "${title}"`, command, self))
}

const joining = (what, command, self) =>
  [
    `${what}; join it now as its lead (the command works once, for ten minutes):`,
    command,
    ...(self.agent === 'claude' ? ['Then record your session: aloft team session "$CLAUDE_CODE_SESSION_ID"'] : []),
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
  const { team, name: by } = await leading(host, me)
  if (team.members[name]) throw new Refusal(`this team has had a member named ${oneLine(name)}: a name stays one member’s, so pick another`)
  const kickoff = kickoffText(stdin)
  const text = prompt({ title: team.title, name, lead: by, agent: opts.agent, coordinator: !!opts.coordinator }, kickoff)
  const kinds = await host.kinds()
  const kind = kinds.find((k) => k.id === opts.agent)
  if (!kind) throw new Refusal(`no agent named ${oneLine(opts.agent)} (there are: ${kinds.map((k) => k.id).join(', ')})`)
  if (kind.state !== 'ready') throw new Refusal(`${kind.label} cannot start now (${kind.state}${kind.note ? `: ${kind.note}` : ''})`)
  const how = { agent: opts.agent, name, coordinator: !!opts.coordinator, model: opts.model, effort: opts.effort }
  const terminal = await host.hire(team.room, how)
  const send = await host.send(terminal, text)
  const { name: _, ...rest } = how
  const member = { terminal, ...rest, at: host.now(), sessions: [], send, kickoff: 'waiting' }
  team.members[name] = member
  await host.kickoffs.save(team.room, name, kickoff)
  await host.teams.save(team)
  const outcome = await host.outcome(send, KICKOFF_CHECK_MS)
  if (outcome) {
    member.kickoff = said(outcome)
    await host.teams.save(team)
    if (outcome.outcome !== 'delivered') {
      return { stdout: `${name} is in tab #${terminal}, but its kickoff was ${member.kickoff}: it was told nothing\n`, code: 1 }
    }
  }
  return ok(`hired ${name} (${kind.label}) in tab #${terminal}${outcome ? '' : '; its kickoff is typed when it is ready'}`)
}

const said = (o) => `${o.outcome}${o.reason ? ` (${o.reason})` : ''}`

/** A kickoff's outcome that came after `hire` had answered. */
export function settled(host, outcome) {
  return host.alone(async () => {
    for (const team of await host.teams.all()) {
      const member = Object.values(team.members).find((m) => m.send === outcome.id)
      if (!member || member.kickoff !== 'waiting') continue
      member.kickoff = said(outcome)
      return host.teams.save(team)
    }
  })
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

const kept = (dir) => `exported to ${dir}, in the export folder`

async function exported(host, me, { words }, signal) {
  none(words)
  const team = await ofLead(host, me)
  return ok(kept(await writeExport(host, team, await host.kickoffs.of(team.room), signal)))
}

/** The team to export: the one the caller coordinates, or the last one it led, whose room has ended. */
async function ofLead(host, me) {
  const rooms = await host.rooms(me.project)
  if (rooms.some((r) => !r.ended && r.members.some((m) => m.terminal === me.terminal))) return (await leading(host, me)).team
  const past = (await host.teams.all()).filter((t) => t.lead === me.terminal && rooms.some((r) => r.id === t.room && r.ended))
  const team = past.sort((a, b) => b.started - a.started)[0]
  if (!team) throw new Refusal('you lead no team that can be exported')
  return team
}

async function end(host, me, { words, opts }, signal) {
  none(words)
  const { team } = await leading(host, me)
  const dir = opts['no-export'] ? undefined : await writeExport(host, { ...team, ended: host.now() }, await host.kickoffs.of(team.room), signal)
  await host.end(team.room)
  team.ended = host.now()
  await host.teams.save(team)
  return ok(`${dir ? `${kept(dir)}; ` : ''}the team has ended. Its members’ tabs are still open: the person closes them`)
}
