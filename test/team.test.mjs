import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_MARKS, settled } from '../backend/team.js'
import { GATE_BYTES } from '../backend/text.js'
import { world } from './world.mjs'

const refused = (r, words) => {
  assert.equal(r.code, 1, r.stdout)
  assert.match(r.stdout, words)
}
const fine = (r) => (assert.equal(r.code, 0, r.stdout), r.stdout)

test('start makes a room, prints the join command, and gives a new one when it was not used', async () => {
  const w = world()
  const made = await w.lead('start', 'Webhook', 'retries', '--as', 'boss')
  fine(made)
  assert.match(made.stdout, /aloft room join boss-code/)
  assert.match(made.stdout, /aloft team session "\$CLAUDE_CODE_SESSION_ID"/)
  const again = await w.lead('start', 'Another')
  assert.match(again.stdout, /"Webhook retries" is made already[^]*boss-code/)
  assert.equal(w.rooms.length, 1)
})

test('start leaves no room behind when the lead’s name is refused', async () => {
  const w = world()
  refused(await w.lead('start', 'T', '--as', 'Not A Name'), /lowercase/)
  assert.deepEqual([w.rooms.length, w.teams.size], [0, 0])
})

test('only an agent of the person’s runs it: no guest’s, no shell, no isolated lead', async () => {
  const w = world()
  const from = { principal: { kind: 'agent', terminal: 1 }, project: 'p' }
  refused(await w.as(1, ['start', 'T'], { from: { ...from, guest: 'read' } }), /for an agent in one of your tabs/)
  refused(await w.as(1, ['start', 'T'], { from: { principal: { kind: 'localShell' }, project: 'p' } }), /for an agent/)
  w.agents[0].isolated = true
  refused(await w.lead('start', 'T'), /isolated/)
  assert.equal(w.rooms.length, 0)
})

test('hire types the kickoff under a header, keeps it, and puts it in no document', async () => {
  const w = world()
  await w.begin()
  fine(await w.hire('dev-bob', 'Fix it.\r\n\tThen stop.\n', '--model', 'opus', '--effort', 'high'))
  const { terminal, text } = w.typed[0]
  assert.equal(terminal, w.tab('dev-bob'))
  assert.match(text, /^You are "dev-bob", a member of the team "Webhook retries"/)
  assert.ok(text.endsWith('Your kickoff:\n\nFix it.\n\tThen stop.'))
  assert.deepEqual(w.kickoffs.get(w.team().room), { 'dev-bob': 'Fix it.\n\tThen stop.' })
  assert.deepEqual(w.told, [])
  const { agent, model, effort, kickoff } = w.team().members['dev-bob']
  assert.deepEqual({ agent, model, effort, kickoff }, { agent: 'claude', model: 'opus', effort: 'high', kickoff: 'delivered' })
})

test('a hire that cannot be opens no tab', async () => {
  const w = world()
  await w.begin()
  const cases = [
    [['hire', 'a', '--agent', 'claude'], undefined, /on stdin/],
    [['hire', 'a', '--agent', 'claude'], ' \n', /empty/],
    [['hire', 'a', '--agent', 'claude'], new Uint8Array([0xff, 0xfe]), /UTF-8/],
    [['hire', 'a', '--agent', 'claude'], 'x\u001b[2J', /control/],
    [['hire', 'a', '--agent', 'claude'], 'x\u202ey', /invisible/],
    [['hire', 'a', '--agent', 'claude'], 'x'.repeat(GATE_BYTES), /too long/],
    [['hire', 'a'], 'x', /which agent/],
    [['hire', 'a', '--agent', 'codex'], 'x', /cannot start now/],
    [['hire', 'a', '--agent', 'gpt'], 'x', /no agent named gpt/],
    [['hire', 'a', '--agent', 'claude', '--env', 'A=1'], 'x', /unknown option --env/],
    [['hire', 'lead', '--agent', 'claude'], 'x', /has had a member/],
  ]
  for (const [argv, stdin, words] of cases) refused(await w.as(1, argv, { stdin }), words)
  assert.equal(w.agents.length, 1)
})

test('a kickoff the gate refuses is said at once; one dropped later shows in the list', async () => {
  const w = world()
  await w.begin()
  w.outcome = { outcome: 'refused', reason: 'limited' }
  refused(await w.hire('one'), /refused \(limited\): it was told nothing/)
  w.outcome = null
  assert.match((await w.hire('two')).stdout, /typed when it is ready/)
  assert.match((await w.lead('list')).stdout, /two .*kickoff waiting/)
  await settled(w.host, { id: 'send-2', outcome: 'dropped', reason: 'closed' })
  assert.match((await w.lead('list')).stdout, /two .*kickoff dropped \(closed\)/)
})

test('a member gone from the room stays in the record, and its name is not given again', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  w.rooms[0].members = w.rooms[0].members.filter((m) => m.name !== 'dev-bob')
  assert.match((await w.lead('list')).stdout, /dev-bob .* gone/)
  assert.ok(w.team().members['dev-bob'].gone)
  refused(await w.hire('dev-bob'), /has had a member/)
})

test('a member records its session and does nothing a coordinator does', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  const bob = w.tab('dev-bob')
  fine(await w.as(bob, ['session', 'abc-1']))
  fine(await w.as(bob, ['session', 'abc-1']))
  fine(await w.as(bob, ['session', 'abc-2']))
  assert.deepEqual(w.team().members['dev-bob'].sessions, ['abc-1', 'abc-2'])
  refused(await w.as(bob, ['session', '$(x)']), /session’s id/)
  for (const argv of [['mark', 'x'], ['star', 'lead', 'x'], ['end'], ['export']]) refused(await w.as(bob, argv), /only a coordinator/)
  refused(await w.as(bob, ['hire', 'x', '--agent', 'claude'], { stdin: 'x' }), /only a coordinator/)
  refused(await w.as(99, ['list']), /in no team/)
})

test('marks and stars are kept, with their limits; a star nobody can be told of is not', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  fine(await w.lead('mark', 'plan', 'done'))
  refused(await w.lead('mark', 'a\nb'), /plain text/)
  fine(await w.lead('star', 'dev-bob', 'found', 'the race'))
  assert.deepEqual(w.told, [['dev-bob', 'The person gave you a star: found the race (recorded by lead)']])
  w.deliver = 'full'
  refused(await w.lead('star', 'dev-bob', 'again'), /not kept/)
  refused(await w.lead('star', 'nobody', 'x'), /no member named nobody/)
  assert.deepEqual([w.team().marks.map((m) => m.label), w.team().stars.map((s) => s.reason)], [['plan done'], ['found the race']])
  const full = w.team()
  full.marks = Array.from({ length: MAX_MARKS }, () => ({ label: 'x', by: 'lead', at: 0 }))
  await w.host.teams.save(full)
  refused(await w.lead('mark', 'one more'), /at most 200/)
})

test('the export has every message, document and kickoff, and team.json last', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob', 'Go.')
  await w.hire('ann', 'Go too.')
  w.docs = { 'shared/a/b.md': 'plan', 'members/dev-bob/report.md': 'done' }
  w.log = Array.from({ length: 250 }, (_, i) => ({ seq: i + 1, from: { kind: 'plugin' }, to: { kind: 'all' }, text: `m${i + 1}`, at: w.at }))
  fine(await w.lead('export'))
  const paths = [...w.files.keys()]
  const dir = paths[0].split('/')[0]
  assert.match(dir, /^webhook-retries-\d{8}-\d{4}$/)
  assert.deepEqual(paths.map((p) => p.slice(dir.length + 1)), ['docs/shared/a/b.md', 'docs/members/dev-bob/report.md', 'kickoffs/dev-bob.md', 'kickoffs/ann.md', 'log.jsonl', 'team.json'])
  assert.deepEqual(JSON.parse(w.files.get(`${dir}/team.json`)).members.map((m) => m.name), ['lead', 'dev-bob', 'ann'])
  const seqs = w.files.get(`${dir}/log.jsonl`).trim().split('\n').map((l) => JSON.parse(l).seq)
  assert.deepEqual(seqs, Array.from({ length: 250 }, (_, i) => i + 1))
  assert.equal(w.rooms[0].ended, false)
})

test('end exports first, and ends nothing when that fails', async () => {
  const w = world()
  await w.begin()
  w.folder = undefined
  refused(await w.lead('end'), /no export folder is set/)
  w.folder = '/exports'
  w.failWrite = (p) => p.endsWith('team.json')
  refused(await w.lead('end'), /no space left/)
  const stopped = AbortSignal.abort()
  refused(await w.as(1, ['end'], { signal: stopped }), /stopped/)
  assert.equal(w.rooms[0].ended, false)
  w.failWrite = null
  fine(await w.lead('end'))
  assert.equal(w.rooms[0].ended, true)
  const file = [...w.files.keys()].findLast((p) => p.endsWith('team.json'))
  assert.ok(JSON.parse(w.files.get(file)).ended)
})

test('a room the person ended is exported by its lead, and by nobody else', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  const bob = w.tab('dev-bob')
  await w.host.end(w.rooms[0].id)
  fine(await w.lead('export'))
  refused(await w.as(bob, ['export']), /no team that can be exported/)
  fine(await w.lead('start', 'Next'))
})

test('commands at once lose nothing of each other', async () => {
  const w = world()
  await w.begin()
  await Promise.all([w.hire('a'), w.hire('b'), w.lead('mark', 'x'), w.lead('mark', 'y')])
  assert.deepEqual(Object.keys(w.team().members), ['a', 'b', 'lead'])
  assert.equal(w.team().marks.length, 2)
})

test('the record of a deleted room goes at the next start', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  w.rooms = []
  fine(await w.lead('start', 'Next'))
  assert.deepEqual([[...w.teams.values()].map((t) => t.title), w.kickoffs.size], [['Next'], 0])
})

test('a hire cut off before its kickoff was sent is mended, and a name is not lost to it', async () => {
  const w = world()
  await w.begin()
  w.failSend = true
  refused(await w.hire('dev-bob', 'Go.'), /stopped/)
  assert.match((await w.lead('list')).stdout, /dev-bob .*kickoff not sent/)
  w.failSend = false
  fine(await w.lead('kickoff', 'dev-bob'))
  assert.match(w.typed[0].text, /You are "dev-bob"[^]*Go\.$/)
  assert.equal(w.team().members['dev-bob'].kickoff, 'delivered')
  refused(await w.lead('kickoff', 'dev-bob'), /has its kickoff/)
  refused(await w.lead('kickoff', 'lead'), /no kickoff/)
  refused(await w.lead('kickoff', 'nobody'), /no member/)
  refused(await w.as(w.tab('dev-bob'), ['kickoff', 'dev-bob']), /only a coordinator/)
})

test('a hire cut off before its record was kept shows as not sent, and nothing is typed twice', async () => {
  const w = world()
  await w.begin()
  await w.host.kickoffs.save(w.team().room, 'dev-bob', 'Go.')
  await w.host.hire(w.team().room, { name: 'dev-bob', coordinator: false, agent: 'claude' })
  assert.match((await w.lead('list')).stdout, /dev-bob .*kickoff not sent/)
  w.agents.at(-1).queued = 1
  refused(await w.lead('kickoff', 'dev-bob'), /may come yet/)
  w.agents.at(-1).queued = 0
  fine(await w.lead('kickoff', 'dev-bob'))
  assert.match(w.typed[0].text, /CLAUDE_CODE_SESSION_ID[^]*Go\.$/)
})

test('a kickoff a restart forgot is sent again, but not while it may still come', async () => {
  const w = world()
  await w.begin()
  w.outcome = null
  await w.hire('dev-bob', 'Go.')
  w.agents.at(-1).queued = 1
  refused(await w.lead('kickoff', 'dev-bob'), /may come yet/)
  w.agents.at(-1).queued = 0
  w.outcome = { outcome: 'delivered' }
  fine(await w.as(1, ['kickoff', 'dev-bob'], { stdin: 'Go now.' }))
  assert.match(w.typed.at(-1).text, /Go now\.$/)
  assert.deepEqual(w.kickoffs.get(w.team().room), { 'dev-bob': 'Go now.' })
})

test('the lead is told of a kickoff dropped later, once, and not of a closed tab', async () => {
  const w = world()
  await w.begin()
  w.outcome = null
  await w.hire('one')
  await w.hire('two')
  for (const _ of [1, 2]) await settled(w.host, { id: 'send-1', outcome: 'dropped', reason: 'cleared' })
  await settled(w.host, { id: 'send-2', outcome: 'dropped', reason: 'closed' })
  assert.equal(w.told.length, 1)
  assert.match(w.told[0].join(' '), /^lead The kickoff of one was dropped \(cleared\)/)
})

test('a member hired by another coordinator knows who leads and who to report to', async () => {
  const w = world()
  await w.begin()
  await w.hire('second', 'Go.', '--coordinator')
  fine(await w.as(w.tab('second'), ['hire', 'dev-bob', '--agent', 'claude'], { stdin: 'Go.' }))
  assert.match(w.typed[1].text, /"lead" leads it; "second" hired you\.[^]*aloft room send second/)
})

test('documents a disk cannot hold under their names are exported all the same', async () => {
  const w = world()
  await w.begin()
  w.docs = { 'shared/Plan.md': '1', 'shared/a': '2', 'shared/a/b': '3', 'shared/plan.md': '4', 'shared/.git/x': '5' }
  fine(await w.lead('export'))
  const team = [...w.files.keys()].find((p) => p.endsWith('team.json'))
  const dir = team.slice(0, team.lastIndexOf('/'))
  const { renamedDocs } = JSON.parse(w.files.get(team))
  assert.deepEqual(renamedDocs, { 'docs-renamed/1.txt': 'shared/a/b', 'docs-renamed/2.txt': 'shared/plan.md', 'docs-renamed/3.txt': 'shared/.git/x' })
  assert.deepEqual(Object.keys(renamedDocs).map((p) => w.files.get(`${dir}/${p}`)), ['3', '4', '5'])
})

test('the person exports from their own shell, also when the lead’s tab is gone', async () => {
  const w = world()
  const shell = { from: { principal: { kind: 'localShell' }, project: 'p' } }
  refused(await w.as(0, ['export'], shell), /no team in this project/)
  await w.begin()
  await w.host.end(w.rooms[0].id)
  fine(await w.as(0, ['export'], shell))
  const file = [...w.files.keys()].find((p) => p.endsWith('team.json'))
  assert.ok(JSON.parse(w.files.get(file)).seenEnded)
  refused(await w.as(0, ['export'], { from: { ...shell.from, guest: 'read' } }), /for an agent/)
  refused(await w.as(0, ['end'], shell), /for an agent/)
})

test('a joined emoji is no hidden character', async () => {
  const w = world()
  await w.begin()
  fine(await w.hire('a', 'Hi \u{1f469}\u200d\u{1f4bb}.'))
})

test('a coordinator takes a member out; a tab the person typed in stays; its name stays taken', async () => {
  const w = world()
  await w.begin()
  await w.hire('dev-bob')
  await w.hire('dev-eve')
  await w.hire('second', 'Go.', '--coordinator')
  refused(await w.as(w.tab('dev-bob'), ['fire', 'dev-eve']), /only a coordinator/)
  refused(await w.lead('fire'), /name the member/)
  refused(await w.lead('fire', 'nobody'), /no member/)
  refused(await w.lead('fire', 'lead'), /yourself/)
  refused(await w.as(w.tab('second'), ['fire', 'lead']), /joined by itself/)
  assert.match(fine(await w.lead('fire', 'dev-bob')), /its tab is closed/)
  const eve = w.tab('dev-eve')
  w.typedIn.push(eve)
  assert.match(fine(await w.as(w.tab('second'), ['fire', 'dev-eve'])), new RegExp(`tab #${eve} stays open`))
  assert.equal(w.team().members['dev-eve'].firedBy, 'second')
  assert.match((await w.lead('list')).stdout, /dev-bob .*gone/)
  refused(await w.hire('dev-bob'), /pick another/)
})

test('a member starts in its folder and mode, and an older agentloft is not asked for either', async () => {
  const w = world()
  await w.begin()
  fine(await w.hire('dev-bob', 'Go.', '--cwd', 'wt/bob', '--mode', 'code'))
  assert.deepEqual(w.opened[0], { name: 'dev-bob', cwd: 'wt/bob', mode: 'code' })
  fine(await w.lead('export'))
  const bob = JSON.parse(w.files.get([...w.files.keys()].find((p) => p.endsWith('team.json')))).members[1]
  assert.deepEqual([bob.cwd, bob.mode], ['wt/bob', 'code'])
  w.host.newer = false
  refused(await w.hire('dev-eve', 'Go.', '--cwd', 'wt/eve'), /0\.5 or later/)
  refused(await w.hire('dev-eve', 'Go.', '--mode', 'code'), /0\.5 or later/)
  refused(await w.lead('fire', 'dev-bob'), /0\.5 or later/)
  fine(await w.hire('dev-eve'))
  assert.equal(w.opened.length, 2)
})

test('an export says which messages the room had dropped, and names a folder it could not finish', async () => {
  const w = world()
  await w.begin()
  w.log = [{ seq: 41, from: { kind: 'plugin' }, to: { kind: 'all' }, text: 'x', at: 1 }]
  assert.match(fine(await w.lead('export')), /without the 40 oldest messages/)
  const [file] = [...w.files.keys()].filter((f) => f.endsWith('team.json'))
  assert.equal(JSON.parse(w.files.get(file)).lostMessages, 40)
  w.failWrite = (p) => p.endsWith('log.jsonl')
  w.docs = { 'shared/a.md': 'a' }
  refused(await w.lead('export'), /The folder \S+ in the export folder is unfinished/)
})

test('a word of the language is a name like any other, and a command says how it is used', async () => {
  const w = world()
  await w.begin()
  fine(await w.hire('constructor'))
  assert.match(fine(await w.lead('hire', '--help')), /aloft --stdin team hire/)
})
