# Switchboard store format (schema 1)

Switchboard keeps everything in its plugin store: one JSON file under the Claude Code configuration folder, shared by every session on the machine and written under a lock. Each key holds one record. Other tools (a terminal viewer, a desktop app) can read the file directly. Treat it as read-only from outside, since Switchboard rewrites it.

| Key | Record |
|---|---|
| `schema` | `1` |
| `cfg` | `{ staleHours: number, wiki: { [repoRoot]: wikiFolder } }` |
| `s:<sessionId>` | Session |
| `p:<projectId>` | Project |
| `d:<epochMs>:<id>` | Decision |
| `f:<epochMs>:<id>` | Deferred item |

Each session writes only its own `s:` key. Decisions and deferred items are append-only, apart from `resolved` on a deferred item.

## Session

```ts
{
  id: string            // Claude Code session id
  cwd: string
  repo: string | null   // main repository root, shared by all its worktrees
  branch: string | null
  project?: string      // project id
  state: 'working' | 'need' | 'stuck' | 'idle'
  reason?: string       // why it needs you
  since: number         // when the state began (epoch ms)
  lastActive: number
  started: number
  brief?: {
    headline: string; stage?: string; waiting?: string | null; options?: string[]
    stageDone?: number; stageTotal?: number; note?: string
  }
  pr?: { id: string; status: string; title?: string; url?: string; checked: number }
  ended?: boolean
  archived?: boolean    // past the stale limit; removed by /prune-sessions
}
```

## Project

```ts
{ id: string; name: string; repo: string | null; branches: string[]; note?: string; done?: number; total?: number; updated: number }
```

## Decision

```ts
{ id: string; at: number; project?: string; repo: string | null; branch: string | null; session: string; chosen: string; rejected?: string; why: string }
```

## Deferred item

```ts
{ id: string; at: number; project?: string; repo: string | null; branch: string | null; session: string; what: string; to?: string; resolved?: number }
```
