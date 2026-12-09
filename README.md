# Overclock

Keeps track of the Claude Code sessions you run in parallel. Built for the Claude Code desktop app.

- **A triage pane of every session.** Sessions are grouped into *needs you*, *running* and *idle*, each with a live headline of what it's doing. The ones that need you come first, with the reason. Click a session's name to open it beside the current one; ▸ shows its brief.
- **A brief in every session.** The Synapse band above the prompt shows where this session stands and what it's waiting on you for, with the options when there's a choice to make. ▾ folds it to one line.
- **A memory that outlives sessions.** Claude records decisions ("why did we pick A over B?") and deferred work ("what did we postpone, and where to?") per project. Any session can recall them, and new sessions start with them.
- **Projects** group the PRs of a larger story, even one that only exists in your head.
- **Cleanup:** sessions untouched for 3 days flatline and leave the board. Decisions are kept.
- **Optional wiki mirror:** one Markdown page per project, written into a folder you choose and never committed.
- **Neon Grid skin.** Cyberpunk, but readable.

## Install

```
/plugin marketplace add FinnLeh/overclock
/plugin install overclock
```

Pull request status uses the CLI you're already signed in to: `az` (with the `azure-devops` extension) for Azure DevOps, or `gh` for GitHub. Without either, sessions show their branch instead.

## Commands

| Command | What it does |
|---|---|
| `/sessions` | Open the pane of all sessions |
| `/catchup` | Where this session stands, what waits on you, decisions and deferred work |
| `/project new <name>` · `join <name>` · `leave` · `list` | Group sessions into a project |
| `/decide <text>` | Record a decision by hand |
| `/defer <what> [-> where]` | Record deferred work by hand |
| `/wiki <folder>` · `/wiki off` | Mirror projects into your wiki |
| `/prune-sessions` | Remove archived sessions for good |

## Where the data lives

One JSON store under your Claude Code configuration folder, shared by every session on the machine. Nothing goes into your repositories. The format is in [docs/schema.md](docs/schema.md), so other tools can read it.

## License

MIT
