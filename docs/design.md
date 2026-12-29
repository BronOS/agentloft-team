# Team for agentloft: design

Status: approved by Oleg on 2026-12-29. Built: everything but what waits for core (below).

Team (`bronos.team`) runs a team of agents in one agentloft room. It is a tool and not a flow: the flow stays in the
skills `team-lead` and `team-member`. It is a plugin of its own, not shipped with the app, and has only `aloft team`:
no panel, page or settings but the export folder.

## What core already does

Messages, documents and who may read them, pause, removing a member, ending a room, and showing all of it are the room's
(agentloft ADR 0044, `docs/design/016-rooms/design.md`). Where a new member's tab opens is Settings › Rooms.

Dropped from the cc-cockpit plugin (agreed by Oleg, 2026-12-29):
- the panel: the room's pane has the members, messages and documents;
- `ask` and its answers: none was asked in the eight real runs, and the flow forbids it;
- live cost, context and working time: cost is worked out after the run from the members' sessions, with `plan-cost`.

Also gone: the layout setting, and guests (a guest sees no room).

## Commands

| Command | Who | What it does |
|---|---|---|
| `aloft team start "<title>" [--as <name>]` | an agent in no room | makes the room, prints the `aloft room join …` that makes the caller its coordinator (`lead` by default) |
| `aloft --stdin team hire <name> --agent <id> [--model m] [--effort e] [--coordinator] < kickoff.md` | coordinator | opens the agent as a member and gives it the kickoff as its prompt |
| `aloft team kickoff <name>` | coordinator | sends a kickoff again that never arrived, after a restart for example |
| `aloft team list [--json]` | member | the members, past ones too: agent, model, effort, status, unread, session |
| `aloft team session <id>` | member | records the caller's own session id |
| `aloft team mark "<label>"` | coordinator | a point on the timeline |
| `aloft team star <name> "<reason>"` | coordinator | records the person's star and tells the member |
| `aloft team export` | a coordinator; the lead after the end; the person in their own shell | writes the export |
| `aloft team end [--no-export]` | coordinator | exports, then ends the room; a failed export ends nothing |
| `aloft team fire <name>` | coordinator | takes the member out and closes its tab. **Waits for core** |

- **The caller is known from its tab**, never from an argument.
- **The kickoff comes on stdin**, so the plugin needs no right to read files. It is typed as the prompt through the send
  gate, after a header with the team's title, the member's name and the lead's. The gate takes 64 KiB; the largest
  kickoff so far is 7 KB. A longer one is refused before a tab opens.
- **The kickoff is not a room document.** A plugin writes only under `shared/`, which every member reads, and that would
  break blind work. The plugin keeps it and puts it in the export.
- **Sessions:** plugins never see a session id, on purpose. The header asks the member to run `aloft team session`; a
  Claude member has the id in `$CLAUDE_CODE_SESSION_ID`.

## The export

`<folder>/<team>-<yyyymmdd-hhmm>/`: `docs/`, `kickoffs/`, `log.jsonl`, and `team.json` (members, sessions, marks, stars). A document
whose name the disk cannot hold goes into `docs-renamed/`, and `team.json` says which it was.
The folder is a setting; saving it is the person's grant (ADR 0027), so an agent cannot choose where files go.
A room can be read after it ends, so the person can end it from its pane, with "close the tabs opened for it" ticked,
and the lead exports afterwards. That is how a team's tabs get closed until core has `fire`.

## Rights

`rooms`, `agents.read`, `agents.open`, `agents.send`, and writing to the export folder.

## What it needs from core

After the `inbox` branch is merged: it changes the same plugin API files.

1. **Remove a member, and close its tab if it was opened for the room.** Today a plugin has no call to remove one, and
   `terminals.close` refuses every agent's tab: "an agent's terminal is the person's to close". That is a rule, so
   changing it needs an ADR. Oleg approved this on 2026-12-29: only for a member this plugin opened, and never a tab
   the person typed in. Until then the person removes the member in the room's pane and closes its tab.
2. **A folder for a new member** (`rooms.open`, `cwd`), inside the project. Until then members start in the project's
   folder and the kickoff names their worktree, as `team-lead` allows today.
3. **Environment for a new member**, a closed list with Claude's Code Mode in it. Until then devs run without it.

## Order of work

1. This design, approved.
2. The plugin without `fire`, its tests with a stand-in for `ctx`, then against a test daemon with the stand-in agent.
3. Core's three changes, after `inbox` is merged; then `fire`, `--cwd` and `--env`.
4. Done: `team-lead` and `team-member` each have an `agentloft.md` with what differs there; they stay one skill for both
   apps, so that a change of the flow is made once.
5. Done on 2026-12-29: a try-out with two Claude members on agentloft 0.4.0. Not tried with real agents: Codex members,
   a kickoff sent again, stars, a big team, developers in worktrees.

## Found out, and still to check

- The lead hears of messages at its turn's end, so it needs no waiting script.
- A room the person ended, its members' tabs closed with it, is exported by the lead afterwards.
- To check: what a Codex member can give as its session id, and what works out its cost (`plan-cost` reads Claude's only).
- To check: whether an update of the plugin ends its open rooms, as turning it off does.
- To check: that a big team's export fits in the 30 s a command has: a log of 5,000 messages is 50 calls.
