// A team's export: its documents, every message, the kickoffs and `team.json`, in a new folder under the person's
// export folder. `team.json` is written last, so a folder without it is an export that did not finish.

import { Refusal, slug } from './text.js'

const two = (n) => String(n).padStart(2, '0')
const stamp = (ms) => {
  const d = new Date(ms)
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`
}

/** Every message of the room, oldest first. */
async function everything(host, room, stop) {
  const all = []
  for (let after = 0;;) {
    stop()
    const { messages, more } = await host.log(room, after)
    all.push(...messages)
    if (!more || messages.length === 0) return all
    after = messages.at(-1).seq
  }
}

/**
 * Writes the export and answers `{ dir, lost }`: its folder's name, and how many of the oldest messages the room had dropped
 * already. Throws, having said so, when it could not be finished.
 */
export async function writeExport(host, team, kickoffs, signal) {
  const stop = () => {
    if (signal?.aborted) throw new Refusal('the export was stopped before it was finished (a command has 30 seconds)')
  }
  const root = await host.folder()
  if (!root) throw new Refusal('no export folder is set. Ask the person to choose one in Settings › Plugins › Team › Export folder')
  const base = `${slug(team.title)}-${stamp(host.now())}`
  let dir = base
  for (let n = 2; await host.exists(dir); n++) dir = `${base}-${n}`
  let begun = false
  const put = async (path, text) => {
    stop()
    await host.write(path, text)
    begun = true
  }
  try {
    return { dir, lost: await fill(host, team, kickoffs, { dir, put, stop }) }
  } catch (e) {
    if (!begun) throw e
    throw new Refusal(`${e?.message ?? e}. The folder ${dir} in the export folder is unfinished (it has no team.json)`)
  }
}

async function fill(host, team, kickoffs, { dir, put, stop }) {
  // A room holds names a disk may not: `Plan.md` beside `plan.md`, `a` beside `a/b`, `.git/x`. Such a document goes under
  // a plain name, and `team.json` says which it was. Any other trouble meets the second write too, and stops the export.
  const renamed = {}
  for (const { path } of await host.docs(team.room)) {
    stop()
    const text = await host.doc(team.room, path)
    try {
      await put(`${dir}/docs/${path}`, text)
    } catch {
      const other = `docs-renamed/${Object.keys(renamed).length + 1}.txt`
      await put(`${dir}/${other}`, text)
      renamed[other] = path
    }
  }
  for (const [name, text] of Object.entries(kickoffs)) if (team.members[name]) await put(`${dir}/kickoffs/${name}.md`, text)
  const log = await everything(host, team.room, stop)
  // Messages are numbered from 1, and a room keeps its newest 5,000.
  const lost = Math.max(0, (log[0]?.seq ?? 1) - 1)
  await put(`${dir}/log.jsonl`, log.map((m) => `${JSON.stringify({ ...m, at: new Date(m.at).toISOString() })}\n`).join(''))
  await put(`${dir}/team.json`, `${JSON.stringify({ ...record(team, host.now()), renamedDocs: renamed, lostMessages: lost }, null, 2)}\n`)
  return lost
}

const iso = (ms) => (ms === undefined ? undefined : new Date(ms).toISOString())

/** What the plugin knows of a team, as `team.json` and `list --json` have it. */
export function record(team, now) {
  return {
    title: team.title,
    started: iso(team.started),
    ended: iso(team.ended),
    // Ended by the person: when the plugin first saw it, at an export.
    seenEnded: iso(team.seenEnded),
    exported: iso(now),
    // In the order they came: the store sorts an object's keys.
    members: Object.entries(team.members).sort(([, a], [, b]) => a.at - b.at).map(([name, m]) => ({
      name,
      coordinator: m.coordinator,
      lead: m.lead || undefined,
      agent: m.agent,
      model: m.model,
      effort: m.effort,
      cwd: m.cwd,
      mode: m.mode,
      tab: m.terminal,
      joined: iso(m.at),
      // When the plugin first saw it gone, at the next command: not the moment it left.
      seenGone: iso(m.gone),
      firedBy: m.firedBy,
      kickoff: m.kickoff,
      sessions: m.sessions,
    })),
    marks: team.marks.map((m) => ({ ...m, at: iso(m.at) })),
    stars: team.stars.map((s) => ({ ...s, at: iso(s.at) })),
  }
}
