# Team for agentloft: design

Status: approved by Oleg on 2026-12-29. Built.

Team (`bronos.team`) runs a team of agents in one agentloft room. It is a tool and not a flow: the flow stays in the
skills `team-lead` and `team-member`. It is a plugin of its own, not shipped with the app, and has `aloft team`, the Team
dashboard to watch a team with, and one setting, the export folder.

## What core already does

Messages, documents and who may read them, pause, removing a member, ending a room, and showing all of it are the room's
(agentloft ADR 0044, `docs/design/016-rooms/design.md`). Where a new member's tab opens is Settings › Rooms.

Dropped from the cc-cockpit plugin (agreed by Oleg, 2026-12-29):
- the panel with the members, messages and documents: the room's pane has them (the dashboard, its second panel, came back:
  below);
- `ask` and its answers: none was asked in the eight real runs, and the flow forbids it;
- live cost, context and working time: cost is worked out after the run from the members' sessions, with `plan-cost`.

Also gone: the layout setting, and guests (a guest sees no room).

## Commands

| Command | Who | What it does |
|---|---|---|
| `aloft team start "<title>" [--as <name>]` | an agent in no room | makes the room, prints the `aloft room join …` that makes the caller its coordinator (`lead` by default) |
| `aloft --stdin team hire <name> --agent <id> [--model m] [--effort e] [--coordinator] [--cwd dir] [--mode code] < kickoff.md` | coordinator | opens the agent as a member and gives it the kickoff as its prompt |
| `aloft team kickoff <name>` | coordinator | sends a kickoff again that never arrived, after a restart for example |
| `aloft team list [--json]` | member | the members, past ones too: agent, model, effort, status, unread, session |
| `aloft team session <id>` | member | records the caller's own session id |
| `aloft team mark "<label>"` | coordinator | a point on the timeline |
| `aloft team star <name> "<reason>"` | coordinator | records the person's star and tells the member |
| `aloft team export` | a coordinator; the lead after the end; the person in their own shell | writes the export |
| `aloft team end [--no-export]` | coordinator | exports, then ends the room; a failed export ends nothing |
| `aloft team fire <name>` | coordinator | takes the member out and closes its tab, unless the person typed there |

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
and the lead exports afterwards. `fire` closes one at a time.

## The Team dashboard

A panel to look at, ported from the cc-cockpit plugin with its five views (Air traffic, Metro map, Starship, Aquarium, Greenhouse) and
their look. It shows the team and changes nothing in it: no record is written, but for the choice of view (`dashboard/view`).

- **Opening it:** the command “Show Team dashboard” in the palette. agentloft puts a panel up by itself only for the plugins that are on
  from the start, so the person opens this one once; then it stays where it is.
- **Which teams:** those of the panel's own project, since a view belongs to one. The one picked in the panel, else the newest
  open one. The team on show stays while it is open, and also after its end while no other is open.
- **A state** is agentloft's own, with its own word, and always a shape and a word as well as a colour:

  | agentloft | on the page | shape |
  |---|---|---|
  | `busy` | working | filled ▶ |
  | `waiting` | waiting | ring, outlined plate |
  | `needsYou` | needs you | square !, filled plate |
  | `starting` | starting | dashed ring with … |
  | `exited` | exited | ✕ |
  | gone from the room | left, for 1.7 s | ✕, name struck out |
  | anything else | unknown | ? |

  An ended team's crew is drawn idle.
- **What goes to the page** (`backend/dashboard.js`; the messages are in the head of `views/dashboard/shell.js`): the members by hire,
  their state, model, effort and count of stars, who sent whom a message, and the backend's time, for the page's clock may be another
  computer's. Never what a message or a star's reason says.
- **When it works:** while a page is seen. Then the project's agents are watched and, since agentloft tells a plugin nothing of its rooms by
  itself, the rooms are asked once a second while a team is open. A page is told at most once a second, and only what changed. With no
  page seen there is no watch and no timer. An open page holds the plugin's backend also while it is hidden (agentloft counts pages, not
  what is seen), so the plugin stops only once every dashboard is closed.
- **The snapshot is the truth:** all that lasts is drawn from the newest push, and an event (an envelope, a pop) only decorates it. So a page
  seen again starts from what is, and replays nothing. Nothing moves with less motion asked for, nor in a page that is hidden.
- **A click on a member** shows its tab, in the window of the click.

Not as in cc-cockpit: no cost, no questions (there is no `ask`), no guests, no line to a member that holds messages back, no mark on the member
whose tab is on show (a plugin is not told which tab that is). A plant in the Greenhouse grows with the time in the team, for a plugin does
not know how long an agent worked. An ended team shows its time only when its end was noted: agentloft does not say when a room ended.

`docs/mockups/dashboard/index.html` is the page and the backend's part with a made-up team, in one file; `node
docs/mockups/dashboard/build.mjs` writes it again after a change.

## Rights

`rooms`, `agents.read`, `agents.open`, `agents.send`, and writing to the export folder. `terminals.read` is for the dashboard alone: a click on
a member shows its tab, and the member whose tab the window shows is marked. No narrower right does either.

## What it needed from core

Built in agentloft on 2026-12-29 for 0.5 (its ADR 0069): `rooms.remove` with `close`, and `cwd` and `mode` for a new member. Core
decides both rules: only a member this plugin opened, and never a tab the person typed in. On an older agentloft `fire`,
`--cwd` and `--mode` are refused and the rest works.

`--mode code` took the place of a free `--env`: Claude Code's adapter knows the variable behind it, this plugin does not.

## How the dashboard is found

agentloft places it where the plugin comes on (from 0.6, its ADR 0072): a button on the bottom strip, marked as new, which covers
nothing until it is clicked. One the person closed stays closed; “Show Team dashboard” in the command palette and Show on the
plugin's page in Settings bring it back. The plugin never opens it by itself. On 0.5 only the palette has it. (Oleg, 2026-12-29:
somebody who installs the plugin does not know that there is a panel.)

The member whose tab the window shows has the accent colour around its name and a line under it, in every view; in the roster a
bar at its row's start.
The window tells the page which tab that is (`view.onShownTab`, from 0.6, its ADR 0073); the backend only says which terminal is
whose. Without it there is no mark.

## Order of work

1. This design, approved.
2. The plugin without `fire`, its tests with a stand-in for `ctx`, then against a test daemon with the stand-in agent.
3. Done: core's three changes; then `fire`, `--cwd` and `--mode`.
4. Done: `team-lead` and `team-member` each have an `agentloft.md` with what differs there; they stay one skill for both
   apps, so that a change of the flow is made once.
5. Done on 2026-12-29: a try-out with two Claude members on agentloft 0.4.0. Not tried with real agents: Codex members,
   a kickoff sent again, stars, a big team, developers in worktrees.

## Found out, and still to check

- The lead hears of messages at its turn's end, so it needs no waiting script.
- A room the person ended, its members' tabs closed with it, is exported by the lead afterwards.
- To check: what a Codex member can give as its session id, and what works out its cost (`plan-cost` reads Claude's only).
- To check: whether an update of the plugin ends its open rooms, as turning it off does.
- A room keeps its newest 5,000 messages; an export says how many older ones it lacks (`lostMessages`).
- To check: that a big team's export fits in the 30 s a command has: a log of 5,000 messages is 50 calls.
