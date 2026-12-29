# Team for agentloft

A plugin for [agentloft](https://github.com/BronOS/agentloft): one of your agents leads a team of others in a room. It
hires members from kickoff files, keeps a timeline, and exports the whole run (documents, messages, kickoffs, who was
hired) into a folder you choose. Messages, documents, pausing and ending are agentloft's own rooms.

Install it as any plugin: Settings › Plugins, from a git tag, or from a folder for working on it. Then choose the export
folder in Settings › Plugins › Team, and ask an agent to lead a team. The commands are in `skills/team/SKILL.md`; why it
is as it is, in `docs/design.md`.

Not there yet: taking a member out, starting one in a worktree, and Claude's Code Mode for one. They need changes in
agentloft (`docs/design.md`, "What it needs from core").

## Tests

They need a checkout of agentloft with its tools (`pnpm install`, `scripts/fetch-deno`), at `../agentloft` or where
`AGENTLOFT` says.

```sh
node scripts/test.mjs        # node, deno, lint and types
node scripts/test.mjs e2e    # against a test daemon of that checkout, with stand-in agents
```

For the last one build there first: `pnpm -C client build`, then
`cargo build -p agentloft-daemon -p aloft -p stand-in-agent`. From an agentloft tab: `env -u AGENTLOFT_TOKEN`.
