# Team for agentloft

A plugin for [agentloft](https://github.com/BronOS/agentloft): one of your agents leads a team of others in a room. It
hires members from kickoff files, keeps a timeline, and exports the whole run (documents, messages, kickoffs, who was
hired) into a folder you choose. Messages, documents, pausing and ending are agentloft's own rooms.

Install it in Settings › Plugins from a git tag: the address `https://github.com/BronOS/agentloft-team` and the tag `v1.0.0`. Or in a
shell:

```sh
aloft plugin install https://github.com/BronOS/agentloft-team v1.0.0
```

Then choose the export folder in Settings › Plugins › Team, open a new agent tab (one that was open before does not know the plugin
yet), and ask its agent to lead a team. The commands are in `skills/team/SKILL.md`; why it
is as it is, in `docs/design.md`.

To watch a team at work there is the Team dashboard. When you switch the plugin on, its button appears at the bottom of the
window, marked “new” (before agentloft 0.6 it does not); “Show Team dashboard” in the command palette opens it too. It is a live
panel at the bottom,
with five views to pick from (Air traffic, Metro map, Starship, Aquarium, Greenhouse): who is in the team, what each agent is
doing, who writes to whom, and stars. A click on a member shows its tab, and the
member whose tab you have open is marked. To see it without agentloft, open
`docs/mockups/dashboard/index.html` in a browser: the same page with a made-up team.

Taking a member out, starting one in a worktree and Claude's Code Mode need agentloft 0.5; the mark on the open tab needs 0.6.

## Tests

They need a checkout of agentloft with its tools (`pnpm install`, `scripts/fetch-deno`), at `../agentloft` or where
`AGENTLOFT` says (the types are always read at `../agentloft`).

```sh
node scripts/test.mjs        # node, deno, lint and types
node scripts/test.mjs e2e    # against a test daemon of that checkout, with stand-in agents
```

For the last one build there first: `pnpm -C client build`, then
`cargo build -p agentloft-daemon -p aloft -p stand-in-agent`. From an agentloft tab: `env -u AGENTLOFT_TOKEN`.

`card.png` and `screenshot.png` are what Settings shows of the plugin. `node scripts/test.mjs pictures` makes both again, after
a change of the dashboard's look.
