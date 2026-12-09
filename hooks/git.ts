// Where a session stands in git, and its pull request's status.
// PR lookups use the CLI the user is already signed in to: `az` for
// Azure DevOps, `gh` for GitHub. No tokens are stored.
import type { EngineInterface } from 'claude-code'

type $ = EngineInterface

async function run($: $, argv: string[], cwd: string, timeoutMs = 8000) {
  try {
    const r = await $.process.run(argv, { cwd, timeoutMs })
    return r.exitCode === 0 ? r.stdout.trim() : null
  } catch {
    return null
  }
}

export async function branchOf($: $, cwd: string) {
  return (await run($, ['git', 'branch', '--show-current'], cwd, 3000)) || null
}

export type Provider = 'azure' | 'github' | 'none'

export function providerOf(remote: string | null): Provider {
  if (!remote) return 'none'
  if (/dev\.azure\.com|visualstudio\.com/i.test(remote)) return 'azure'
  if (/github\.com/i.test(remote)) return 'github'
  return 'none'
}

export type Pr = { id: string; status: string; title?: string; url?: string }

export async function prFor($: $, cwd: string, branch: string, provider: Provider): Promise<Pr | null> {
  if (provider === 'github') {
    const out = await run($, ['gh', 'pr', 'view', branch, '--json', 'number,state,isDraft,reviewDecision,title,url'], cwd)
    if (!out) return null
    try {
      const p = JSON.parse(out) as { number: number; state: string; isDraft: boolean; reviewDecision?: string; title: string; url: string }
      const status =
        p.state === 'MERGED' ? 'merged'
        : p.state === 'CLOSED' ? 'closed'
        : p.isDraft ? 'draft'
        : p.reviewDecision === 'APPROVED' ? 'approved'
        : p.reviewDecision === 'CHANGES_REQUESTED' ? 'changes requested'
        : 'in review'
      return { id: `PR ${p.number}`, status, title: p.title, url: p.url }
    } catch {
      return null
    }
  }
  if (provider === 'azure') {
    const out = await run($, ['az', 'repos', 'pr', 'list', '--source-branch', branch, '--status', 'all', '--top', '1', '--output', 'json'], cwd, 15000)
    if (!out) return null
    try {
      const list = JSON.parse(out) as { pullRequestId: number; status: string; isDraft?: boolean; title: string; reviewers?: { vote: number }[] }[]
      const p = list[0]
      if (!p) return null
      const votes = (p.reviewers ?? []).map(r => r.vote)
      const status =
        p.status === 'completed' ? 'merged'
        : p.status === 'abandoned' ? 'closed'
        : p.isDraft ? 'draft'
        : votes.some(v => v < 0) ? 'changes requested'
        : votes.some(v => v >= 10) ? 'approved'
        : 'in review'
      return { id: `PR ${p.pullRequestId}`, status, title: p.title }
    } catch {
      return null
    }
  }
  return null
}
