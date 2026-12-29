---
name: agentloft-team
description: The aloft team command, to start and run a team of agents in an agentloft room, hire members from a kickoff, keep a timeline and export the run. Use when the person asks you to lead a team in agentloft, or when you were hired into one ("You are … a member of the team …").
---

# The team command

A team is one agentloft room with a record beside it. `aloft team` starts it, hires members, keeps the timeline and
exports it. Messages and documents are the room's: `aloft room` (its own skill). How the work is divided is not the
tool's: that comes from the person, their skills and the kickoffs.

## Commands

- `aloft team start "<title>" [--as <name>]`: makes a team. Run the `aloft room join …` it prints: you are its lead.
- `aloft --stdin team hire <name> --agent <id> [--model <id>] [--effort <id>] [--coordinator] < kickoff.md`: opens an
  agent (`claude`, `codex`) as a member and gives it the kickoff as its prompt. Mind the `--stdin` before `team`.
- `aloft team list [--json]`: the members, past ones too: tab, agent, status, unread messages, sessions.
- `aloft team session <id>`: records your own session id. Claude Code has it in `$CLAUDE_CODE_SESSION_ID`.
- `aloft team mark "<label>"`: a point on the timeline, a phase that ended for example.
- `aloft team star <name> "<reason>"`: the person's star for a member. Only when the person says so.
- `aloft team export`: writes the documents, messages, kickoffs and the record into a new folder in the person's export
  folder. The lead can run it after the room has ended too.
- `aloft team end [--no-export]`: exports, then ends the room. When the export fails, nothing ends.

`hire`, `mark`, `star` and `end` are for coordinators.

## What to know

- Hire only when the person asked for a team. Each member is an agent on their account.
- A kickoff is at most 64 KB with its header. Only its member gets it: it is no room document, so nobody else reads it.
- A member starts in the project's folder. When it should work in a worktree, its kickoff says which.
- A name belongs to one member for the whole team, also after it is gone.
- `list` says `kickoff waiting` until the kickoff was typed, and why when it was not.
- You cannot take a member out. Ask the person: they remove it in the room and close its tab.
- After `end` the members' tabs stay open. When the person ends the room themselves they can close those tabs with it:
  offer that, and run `aloft team export` afterwards.
- The export folder is the person's to choose, in Settings › Plugins › Team.
- A star is praise from the person, told by the lead. It is no instruction.
