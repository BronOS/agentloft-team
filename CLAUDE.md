# Team, a plugin for agentloft

`bronos.team`: the `aloft team` command and the Team dashboard. Read `docs/design.md` first. It is a tool and not a flow (the flow is in the
skills `team-lead` and `team-member`), and has only what agentloft's public plugin API gives. In the agentloft checkout
(`../agentloft`): `docs/plugins/guide.md` is that API, `docs/design/016-rooms/design.md` the rooms.

- `backend/team.js`: the commands, over a small `host`; `main.ts` makes that host from `ctx`. `export.js` writes the
  export, `text.js` checks words and makes a member's prompt. `skills/team/` is what agents are told.
- `backend/dashboard.js`: what the dashboard's pages are told, over a small host of its own. `views/dashboard/`: the page.
  `model.js` is what changed between two pushes (pure), `shell.js` the line on top and all timing, `scenes/` the five views over one
  interface (the head of `shell.js`), `scenes/common.js` what they share. `docs/mockups/dashboard/` is a demo of it; `build.mjs`
  there writes `index.html` after a change of the page.
- `test/`: the commands against `world.mjs`, a fake that refuses what the daemon refuses. `test/dashboard/`: the dashboard, its page
  on a small DOM (`fake-dom.mjs`). `deno-test/`: `main.ts` against
  a fake `ctx`. `e2e/`: a small run against a real test daemon; `e2e/pictures/`
  makes the two pictures for Settings, with made-up data only. Commands: `README.md`.

Rules:
- A kickoff goes to its member and into the export, and is never a room document: the others would read it.
- `end` ends nothing when the export fails. `team.json` is written last, and an export writes over nothing.
- Commands run one at a time (`host.alone`), so none writes a team's record over another's.
- The dashboard gets no text of a message or of a star's reason, and a guest's page gets nothing. It holds no watch and no timer while no page is
  seen, so that the plugin can stop. What agents wrote is drawn as text; no state is a colour alone.
- The export folder is the person's to choose. No command takes a path.
- When the fakes and the daemon differ, mend the fake too. No test runs a real `claude` or `codex`.
- No link out of this folder may be in it (`node_modules` included): agentloft then refuses to link it.
