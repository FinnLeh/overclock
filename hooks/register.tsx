// Overclock: keeps track of parallel Claude Code sessions.
//   - every session registers itself and keeps its state current (hooks)
//   - Claude writes a short brief at the end of each turn, and records
//     decisions and deferred work (tools)
//   - a triage pane shows every session; a band shows this session's brief
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { C, IND, arrival, bolt, byteRain, colorOf, decay, eye, header, heat, meter, projectBar, ticker } from './art'
import type { Look } from './art'
import { branchOf, prFor, providerOf } from './git'
import {
  addDecision, addDeferred, archiveStale, config, decisions, decisionsToday, deferreds, ensureSchema,
  findProject, getProject, getSession, patchSession, projects, pruneArchived, putProject, putSession,
  resolveDeferred, sameWork, sessions, setConfig, uid,
} from './store'
import type { Brief, Decision, Deferred, Project, Session } from './store'

type $ = EngineInterface

const PLUGIN = 'overclock'
const PANE = 'overclock'
const DETAIL = 'overclock-detail'
// Cards and the band expand and collapse by their own ▸/▾ buttons. (A
// whole-card click layer swallowed the buttons' clicks; hooks/hit.tsx is
// kept for when that can be done safely.)
const NEW_MS = 3 * 60_000 // "just arrived" for this long

const openRow = atom({ plugin: 'overclock', key: 'openRow' } as const, null as string | null)
const bandHidden = atom({ plugin: 'overclock', key: 'bandHidden' } as const, false)
const tickerHidden = atom({ plugin: 'overclock', key: 'tickerHidden' } as const, false)
const tick = atom({ plugin: 'overclock', key: 'tick' } as const, 0)
const detail = atom({ plugin: 'overclock', key: 'detail' } as const, 'catchup' as string)

// ── small helpers ─────────────────────────────────────────────────────────
const ageText = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}
const leftText = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
}
// On the board a session is idle when you set it idle, when it ended or went
// quiet for longer than idleHours, or when Claude said the turn needs nothing.
let idleMs = 2 * 3600_000
const isIdle = (s: Session, now = Date.now()) =>
  s.state === 'idle' || !!s.dismissed || (s.state !== 'working' && now - s.lastActive > idleMs) || (!!s.ended && now - s.lastActive > idleMs)
const lookOf = (s: Session): Look => (isIdle(s) ? 'idle' : s.state === 'stuck' ? 'stuck' : s.state === 'need' ? 'need' : 'run')
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const day = (t: number) => new Date(t).toISOString().slice(0, 10)

// ── what Claude is told ───────────────────────────────────────────────────
const GUIDE = `# Overclock (session tracker)
The user runs several Claude Code sessions in parallel and keeps track of them with the Overclock tools. Keep its record accurate; it is how the user finds their way back into this session.

- At the end of EVERY turn, as your last tool call before your final reply, call \`brief\`: a short headline of what this session is doing now (no project name in it), the stage, and in \`waiting\` what the user should do next: answer a question, make a choice, review a result, test something. A finished turn almost always leaves the user something to do. When you ask them to choose, put each option in \`options\` with its trade-off. Set \`stuck\` when you cannot go on without them. Set \`quiet\` only in the rare case that the result needs nothing at all from the user. Keep it short and plain; it is read at a glance.
- When a choice between real alternatives is settled (by the user or by you), call \`decision\`: what was chosen, what was rejected, and why, in a line or two each. Not for trivial steps.
- When work is postponed, call \`defer\`: what, and where it goes (a later ticket, PR or "later"). Call \`resolve_deferred\` when one is done.
- When the user asks why something was done, or what was postponed, call \`recall\` before answering.
- When this session's work clearly belongs to a larger story the user has named, call \`project\` to join it (or create it when they ask). Update the project's progress with \`brief\`'s project fields when it moves.`

let memory = '' // the project's record, given to Claude at the start

async function projectMemory($: $, s: Session) {
  const [ps, ds, fs] = await Promise.all([s.project ? getProject($, s.project) : undefined, decisions($), deferreds($)])
  const mine = (x: { repo: string | null; branch: string | null; project?: string }) => sameWork(x, s)
  const dec = ds.filter(mine).sort((a, b) => b.at - a.at).slice(0, 12)
  const def = fs.filter(f => mine(f) && !f.resolved).sort((a, b) => b.at - a.at).slice(0, 12)
  if (!ps && !dec.length && !def.length) return ''
  const lines = ['## What Overclock remembers about this work']
  if (ps) lines.push(`Project: ${ps.name}${ps.total ? ` (${ps.done ?? 0}/${ps.total})` : ''}${ps.note ? `. Progress: ${ps.note}` : ''}`)
  if (def.length) lines.push('Deferred, still open:', ...def.map(f => `- [${f.id}] ${f.what}${f.to ? ` → ${f.to}` : ''}`))
  if (dec.length) lines.push('Recent decisions:', ...dec.map(d => `- ${d.chosen}${d.rejected ? ` (over ${d.rejected})` : ''}: ${d.why} (${day(d.at)})`))
  return lines.join('\n')
}

// ── the tools Claude calls ────────────────────────────────────────────────
const TOOLS = [
  {
    name: 'brief',
    description: 'Overclock: record where this session stands, at the end of every turn. Shown to the user in the session band and the all-sessions pane.',
    isDeferred: false,
    inputSchema: {
      type: 'object',
      properties: {
        headline: { type: 'string', description: 'What this session is doing now, a few words, no project name. "API snapshot tests".' },
        stage: { type: 'string', description: 'Where the work stands. "review comments 3/5", "tests passing, PR next".' },
        waiting: { type: ['string', 'null'], description: 'What the user should do next, as a short plain question or task: answer, choose, review, test.' },
        quiet: { type: 'boolean', description: 'True only when the result needs nothing at all from the user. Rare.' },
        options: { type: 'array', items: { type: 'string' }, description: 'When waiting is a choice: each option with its trade-off, one line each.' },
        stuck: { type: 'boolean', description: 'True when you cannot continue without the user.' },
        stage_done: { type: 'number', description: 'Steps of this stage done, for the progress meter.' },
        stage_total: { type: 'number', description: 'Steps of this stage in all.' },
        note: { type: 'string', description: 'One line of extra context the user would want on returning.' },
        project_progress: { type: 'string', description: 'When the project moved: its progress in words.' },
        project_done: { type: 'number' },
        project_total: { type: 'number' },
      },
      required: ['headline', 'waiting'],
    },
  },
  {
    name: 'decision',
    description: 'Overclock: record a settled choice between alternatives, so any session can answer "why did we do X?" later.',
    inputSchema: {
      type: 'object',
      properties: { chosen: { type: 'string' }, rejected: { type: 'string' }, why: { type: 'string' } },
      required: ['chosen', 'why'],
    },
  },
  {
    name: 'defer',
    description: 'Overclock: record work that was postponed, and where it goes.',
    inputSchema: { type: 'object', properties: { what: { type: 'string' }, to: { type: 'string' } }, required: ['what'] },
  },
  {
    name: 'resolve_deferred',
    description: 'Overclock: mark a deferred item done, by its id.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'recall',
    description: 'Overclock: search decisions and deferred work for this project (or the whole repo) to answer "why did we…?" or "what did we postpone?".',
    isReadOnly: true as const,
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Words to look for; empty lists the latest.' }, scope: { type: 'string', enum: ['project', 'repo'] } } },
  },
  {
    name: 'project',
    description: 'Overclock: join this session to a named project (a larger story spanning several PRs), creating it if asked.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, create: { type: 'boolean' } }, required: ['name'] },
  },
]

// ── the catch-up, decisions and deferred texts ────────────────────────────
async function catchupText($: $, s: Session) {
  const p = s.project ? await getProject($, s.project) : undefined
  const mine = (x: { repo: string | null; branch: string | null; project?: string }) => sameWork(x, s)
  const ds = (await decisions($)).filter(mine).sort((a, b) => b.at - a.at)
  const fs = (await deferreds($)).filter(f => mine(f) && !f.resolved).sort((a, b) => b.at - a.at)
  const b = s.brief
  const out: string[] = []
  out.push(`## ${b?.headline ?? 'This session'}`)
  out.push(`${p ? `**${p.name}** › ` : ''}${s.pr ? `${s.pr.id} (${s.pr.status})` : s.branch ?? 'no branch'}${b?.stage ? ` › ${b.stage}` : ''}`)
  if (b?.waiting) out.push('', `**Waiting on you:** ${b.waiting}`, ...(b.options ?? []).map((o, i) => `- **${String.fromCharCode(65 + i)}** ${o}`))
  if (b?.note) out.push('', b.note)
  if (p?.note) out.push('', `**Project progress:** ${p.note}${p.total ? ` (${p.done ?? 0}/${p.total})` : ''}`)
  if (fs.length) out.push('', '**Deferred, still open**', ...fs.slice(0, 8).map(f => `- ${f.what}${f.to ? ` → ${f.to}` : ''}`))
  if (ds.length) out.push('', '**Decisions**', ...ds.slice(0, 8).map(d => `- ${d.chosen}${d.rejected ? ` over ${d.rejected}` : ''}: ${d.why}`))
  return out.join('\n')
}

const decisionsText = (ds: Decision[]) =>
  ds.length ? ds.map(d => `- **${d.chosen}**${d.rejected ? ` over ${d.rejected}` : ''}: ${d.why}  \n  _${day(d.at)}${d.branch ? ` · ${d.branch}` : ''}_`).join('\n') : '_No decisions recorded yet._'

const deferredText = (fs: Deferred[]) =>
  fs.length ? fs.map(f => `- ${f.resolved ? '~~' : ''}${f.what}${f.to ? ` → ${f.to}` : ''}${f.resolved ? '~~' : ''}  \n  _${day(f.at)} · id ${f.id}_`).join('\n') : '_Nothing deferred._'

// ── the wiki mirror: one Markdown page per project, written, never committed
async function writeWiki($: $, repo: string | null) {
  if (!repo) return
  const wiki = (await config($)).wiki[repo]
  if (!wiki) return
  const [ps, ss, ds, fs] = await Promise.all([projects($), sessions($), decisions($), deferreds($)])
  for (const p of ps.filter(x => x.repo === repo)) {
    const inP = <T extends { project?: string }>(x: T) => x.project === p.id
    const lines = [
      `# ${p.name}`,
      '',
      `_Written by Overclock. Edits here are not read back._`,
      '',
      `**Progress:** ${p.note ?? '—'}${p.total ? ` (${p.done ?? 0}/${p.total})` : ''}`,
      '',
      '## Sessions and PRs',
      ...ss.filter(inP).map(s => `- ${s.brief?.headline ?? s.branch ?? s.id}${s.pr ? ` · ${s.pr.id} (${s.pr.status})` : ''}${s.brief?.stage ? ` · ${s.brief.stage}` : ''}`),
      '',
      '## Deferred',
      deferredText(fs.filter(inP)),
      '',
      '## Decisions',
      decisionsText(ds.filter(inP)),
      '',
    ]
    const file = `${wiki.replace(/\/$/, '')}/overclock/${p.name.replace(/[^\w.-]+/g, '-').toLowerCase()}.md`
    try {
      await $.fs.write(file, lines.join('\n'))
    } catch {
      // a wiki that isn't there just doesn't get a page
    }
  }
}

// The desktop app knows this session's sidebar title and a link that opens
// it; ask through its own session tool. Absent outside the app: no harm.
async function appInfo($: $): Promise<{ title?: string; link?: string; appId?: string }> {
  try {
    const r = (await $.tool.call({ tool: 'mcp__ccd_session_mgmt__get_session', session_id: 'self' } as never)) as { text?: string; result?: unknown }
    const raw = typeof r.text === 'string' ? r.text : typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? {})
    const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as { title?: string; link?: string; sessionId?: string }
    return { title: str(j.title), link: str(j.link), appId: str(j.sessionId) }
  } catch {
    return {}
  }
}

// The app's own list of sessions carries each one's sidebar title, folder and
// a link that opens it. Match them to Overclock's records by folder (the
// most recently active one when several share a folder) and fill in what's
// missing. Runs from whichever session has the pane open.
async function fillFromApp($: $) {
  let rows: { sessionId?: string; title?: string; cwd?: string; link?: string }[] = []
  try {
    const r = (await $.tool.call({ tool: 'mcp__ccd_session_mgmt__list_sessions', limit: 50 } as never)) as { text?: string; result?: unknown }
    const raw = typeof r.text === 'string' ? r.text : typeof r.result === 'string' ? r.result : JSON.stringify(r.result ?? [])
    rows = JSON.parse(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1))
  } catch {
    return
  }
  const ss = await sessions($)
  for (const row of rows) {
    if (!row.cwd || !row.sessionId) continue
    const mine = ss.filter(x => x.cwd === row.cwd && !x.archived).sort((a, b) => b.lastActive - a.lastActive)[0]
    if (mine && (mine.appId !== row.sessionId || mine.title !== row.title)) {
      await patchSession($, mine.id, x => ({ ...x, appId: row.sessionId, link: row.link ?? x.link, title: str(row.title) ?? x.title }))
    }
  }
}

async function markRunning($: $, id: string) {
  await patchSession($, id, s => (s.state === 'working' ? s : { ...s, state: 'working', reason: undefined, since: Date.now(), lastActive: Date.now() }))
  await touch($)
}

function touch($: $) {
  return update($, tick, n => n + 1)
}

async function openDetail($: $, kind: string, title: string) {
  await update($, detail, () => kind)
  await $.ui.open({ id: DETAIL, title })
}

async function setIdle($: $, id: string, on: boolean) {
  await patchSession($, id, s => ({ ...s, dismissed: on }))
  await touch($)
}

// Opening another session: the app lets a session show any other session
// in split view beside it (it may ask you first). Switching outright is
// only allowed for sessions this one started, so split view it is.
async function goTo($: $, s: Session, me: string) {
  if (s.id === me) return $.ui.toast('That\'s this session.')
  if (!s.appId) return $.ui.toast(`Can't find "${s.title ?? s.brief?.headline ?? 'that session'}" in the app yet; open it from the sidebar.`)
  try {
    const r = (await $.tool.call({ tool: 'mcp__ccd_window__open_session_in', session_id: s.appId, target: 'split' } as never)) as { text?: string; deny?: string }
    if (r.deny) $.ui.toast(`The app refused: ${r.deny}`)
    else if (r.text && /refus|can.t|cannot|not /i.test(r.text)) $.ui.toast(r.text.slice(0, 200))
  } catch (err) {
    $.ui.toast(`Couldn't open it: ${String(err).slice(0, 160)}`)
  }
}

export const register: Register = on => {
  let me = '' // this session's id
  let briefed = false // did Claude call `brief` this turn?
  let lastPress = 0
  let signature = ''
  const toolNames = new Map<string, string>() // registered full name -> short name

  // ── lifecycle ──────────────────────────────────────────────────────────
  on('session.start', async ($, e, next) => {
    me = await $.session.id()
    await ensureSchema($)
    const cfg = await config($)
    await archiveStale($, cfg.staleHours)

    const cwd = await $.session.cwd()
    const repo = await $.session.repo()
    const branch = await branchOf($, cwd)
    const now = Date.now()
    const old = await getSession($, me)
    let project = old?.project
    if (!project && repo && branch) {
      project = (await projects($)).find(p => p.repo === repo.root && p.branches.includes(branch))?.id
    }
    await putSession($, {
      ...(old ?? { started: now, state: 'idle', since: now }),
      id: me, cwd, repo: repo?.root ?? null, branch, project, lastActive: now, ended: false, archived: false,
    } as Session)
    memory = await projectMemory($, (await getSession($, me))!)
    void appInfo($).then(info => (info.title || info.link ? patchSession($, me, x => ({ ...x, ...info })) : undefined))

    for (const t of TOOLS) toolNames.set((await $.tool.register(t)).tool, t.name)
    const cmds = [
      ['sessions', 'Open the Overclock pane of all sessions'],
      ['catchup', 'Catch up on this session: where it stands, what waits on you, decisions and deferred work'],
      ['project', 'Overclock projects: /project new <name> · join <name> · leave · list'],
      ['decide', 'Record a decision: /decide <what was chosen, and why>'],
      ['defer', 'Record deferred work: /defer <what> [-> where]'],
      ['wiki', 'Mirror projects into your wiki: /wiki <path to wiki folder> (or "off")'],
      ['prune-sessions', 'Remove archived sessions from Overclock for good (decisions are kept)'],
    ] as const
    for (const [name, description] of cmds) await $.command.register({ name, description })

    void $.ui.open({ id: PANE, title: 'Sessions' })

    // redraw when any session's record changes (and once a minute, for ages)
    let polls = 0
    void fillFromApp($)
    $.clock.every(2500, async () => {
      if (++polls % 8 === 0) await fillFromApp($) // every 20 s
      const ss = await sessions($)
      const sig = JSON.stringify(ss.map(s => [s.id, s.state, s.reason, s.since, s.brief, s.pr?.status, s.project, s.archived, s.dismissed, s.title, s.appId])) + Math.floor(Date.now() / 60_000)
      if (sig !== signature) {
        signature = sig
        await touch($)
      }
    })

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    if (me) await patchSession($, me, s => ({ ...s, ended: true, state: 'idle', reason: undefined, since: Date.now() }))
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    briefed = false
    if (me) await patchSession($, me, s => ({ ...s, state: 'working', reason: undefined, dismissed: false, since: s.state === 'working' ? s.since : Date.now(), lastActive: Date.now() }))
    await touch($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (me) {
      await patchSession($, me, s => {
        const b = s.brief
        // A finished turn waits on the user, unless Claude says it's quiet.
        const state = briefed && b?.quiet ? 'idle' : s.state === 'stuck' && briefed ? 'stuck' : 'need'
        const reason = state === 'idle' ? undefined : (briefed && (b?.waiting ?? (b?.stage ? `Review: ${b.stage}` : undefined))) || 'Replied, your turn'
        return { ...s, state, reason, dismissed: false, since: Date.now(), lastActive: Date.now() }
      })
      const s = await getSession($, me)
      if (s) {
        const b = s.brief
        $.ui.status(`${s.state === 'need' || s.state === 'stuck' ? '◆ INPUT · ' : ''}${s.project ? ((await getProject($, s.project))?.name ?? '') + ' › ' : ''}${s.pr?.id ?? s.branch ?? ''}${b?.stage ? ' › ' + b.stage : ''}`)
        // the sidebar title, PR status and the wiki, in the background
        void (async () => {
          const info = await appInfo($)
          if (info.title || info.link) await patchSession($, me, x => ({ ...x, ...info }))
          if (s.branch && s.repo) {
            const remote = (await $.session.repo())?.remote ?? null
            const pr = await prFor($, s.cwd, s.branch, providerOf(remote))
            if (pr) await patchSession($, me, x => ({ ...x, pr: { ...pr, checked: Date.now() }, ...(pr.status === 'merged' || pr.status === 'closed' ? { state: 'idle' as const } : {}) }))
          }
          await writeWiki($, s.repo)
        })()
      }
    }
    await touch($)
    return next(e)
  })

  // a permission prompt waiting is "needs you" too
  on('classic.Notification', async ($, e, next) => {
    if (me && /permission/i.test(`${e.notification_type} ${e.message}`)) {
      waitingNow = true
      await patchSession($, me, s => ({ ...s, state: 'need', reason: 'Permission needed', since: Date.now() }))
      await touch($)
    }
    return next(e)
  })

  // Any turn that starts (a typed prompt, a clicked answer button, a resumed
  // turn) means the session is running.
  on('turn.start', async ($, e, next) => {
    if (me) await markRunning($, me)
    return next(e)
  })

  // Answering mid-turn (approving a permission, picking an option Claude
  // offered) sends no new prompt; the turn just carries on. A question tool
  // puts the session on "needs you"; any tool call while it waits means
  // the user answered, so it is running again.
  let waitingNow = false
  on('tool.call', async ($, e, next) => {
    if (!me) return next(e)
    const asks = /^(AskUserQuestion|ExitPlanMode)$/.test(e.tool)
    if (asks) {
      waitingNow = true
      await patchSession($, me, s => ({ ...s, state: 'need', reason: 'Question for you', since: Date.now() }))
      await touch($)
    } else if (waitingNow) {
      waitingNow = false
      await markRunning($, me)
    }
    const r = await next(e)
    if (asks) {
      waitingNow = false
      await markRunning($, me)
    }
    return r
  })

  // ── what Claude reads ──────────────────────────────────────────────────
  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    const text = memory ? `${GUIDE}\n\n${memory}` : GUIDE
    return { ...r, sections: [...r.sections, { id: 'overclock:guide', text, scope: 'session' as const }] }
  })

  // ── the tools ──────────────────────────────────────────────────────────
  on('tool.run', async ($, e, next) => {
    const short = toolNames.get(e.tool) ?? e.tool.replace(/^mcp__overclock__/, '')
    const name = TOOLS.some(t => t.name === short) && (toolNames.has(e.tool) || e.tool.startsWith('mcp__overclock__')) ? short : undefined
    if (!name) return next(e)
    const a = e as unknown as Record<string, unknown>
    const s = me ? await getSession($, me) : undefined
    if (!s) return { result: 'Overclock has no record of this session yet.' }
    const where = { project: s.project, repo: s.repo, branch: s.branch, session: s.id }

    if (name === 'brief') {
      const brief: Brief = {
        headline: str(a.headline) ?? s.brief?.headline ?? 'Working',
        stage: str(a.stage),
        waiting: str(a.waiting) ?? null,
        options: Array.isArray(a.options) ? a.options.filter((o): o is string => typeof o === 'string').slice(0, 6) : undefined,
        stageDone: num(a.stage_done),
        stageTotal: num(a.stage_total),
        note: str(a.note),
        quiet: a.quiet === true,
      }
      briefed = true
      await putSession($, { ...s, brief, state: a.stuck === true ? 'stuck' : s.state })
      if (s.project && (str(a.project_progress) || num(a.project_total) !== undefined)) {
        const p = await getProject($, s.project)
        if (p) await putProject($, { ...p, note: str(a.project_progress) ?? p.note, done: num(a.project_done) ?? p.done, total: num(a.project_total) ?? p.total, updated: Date.now() })
      }
      await update($, bandHidden, () => false)
      await touch($)
      return { result: 'Brief recorded.' }
    }
    if (name === 'decision') {
      const chosen = str(a.chosen), why = str(a.why)
      if (!chosen || !why) return { result: 'A decision needs `chosen` and `why`.' }
      await addDecision($, { ...where, chosen, why, rejected: str(a.rejected) })
      return { result: 'Decision recorded.' }
    }
    if (name === 'defer') {
      const what = str(a.what)
      if (!what) return { result: 'Deferred work needs `what`.' }
      const f = await addDeferred($, { ...where, what, to: str(a.to) })
      return { result: `Deferred item recorded (id ${f.id}).` }
    }
    if (name === 'resolve_deferred') {
      return { result: (await resolveDeferred($, str(a.id) ?? '')) ? 'Marked done.' : 'No deferred item with that id.' }
    }
    if (name === 'recall') {
      const q = (str(a.query) ?? '').toLowerCase()
      const inScope = (x: { repo: string | null; branch: string | null; project?: string }) => (a.scope === 'repo' ? x.repo === s.repo : sameWork(x, s))
      const hit = (t: string) => !q || q.split(/\s+/).some(w => t.toLowerCase().includes(w))
      const ds = (await decisions($)).filter(d => inScope(d) && hit(`${d.chosen} ${d.rejected ?? ''} ${d.why}`)).sort((x, y) => y.at - x.at).slice(0, 20)
      const fs = (await deferreds($)).filter(f => inScope(f) && hit(`${f.what} ${f.to ?? ''}`)).sort((x, y) => y.at - x.at).slice(0, 20)
      return { result: `Decisions:\n${decisionsText(ds)}\n\nDeferred:\n${deferredText(fs)}` }
    }
    if (name === 'project') {
      const pname = str(a.name)
      if (!pname) return { result: 'A project needs a name.' }
      let p = await findProject($, pname, s.repo)
      if (!p && a.create !== true) return { result: `No project called "${pname}". Ask the user whether to create it, then call again with create: true.` }
      if (!p) p = { id: uid(), name: pname, repo: s.repo, branches: [], updated: Date.now() }
      if (s.branch && !p.branches.includes(s.branch)) p = { ...p, branches: [...p.branches, s.branch] }
      await putProject($, p)
      await putSession($, { ...s, project: p.id })
      memory = await projectMemory($, { ...s, project: p.id })
      await touch($)
      return { result: `This session is now part of "${p.name}".` }
    }
    return next(e)
  })

  // ── the commands ───────────────────────────────────────────────────────
  on('command.run', async ($, e, next) => {
    const cmd = e.command.replace(/^\//, '').replace(/^overclock:/, '')
    const args = e.args.trim()
    const s = me ? await getSession($, me) : undefined
    if (cmd === 'sessions') {
      await $.ui.open({ id: PANE, title: 'Sessions' })
      return { text: 'Sessions pane opened.' }
    }
    if (cmd === 'catchup') return { text: s ? await catchupText($, s) : 'No record of this session yet.' }
    if (cmd === 'decide' || cmd === 'defer') {
      if (!s || !args) return { text: `Usage: /${cmd} <text>` }
      const where = { project: s.project, repo: s.repo, branch: s.branch, session: s.id }
      if (cmd === 'decide') {
        await addDecision($, { ...where, chosen: args, why: '(recorded by hand)' })
        return { text: 'Decision recorded.' }
      }
      const [what, to] = args.split(/\s*->\s*/)
      await addDeferred($, { ...where, what: what ?? args, to })
      return { text: 'Deferred item recorded.' }
    }
    if (cmd === 'project') {
      const [sub, ...rest] = args.split(/\s+/)
      const pname = rest.join(' ')
      if (!s) return { text: 'No record of this session yet.' }
      if (sub === 'list' || !sub) {
        const ps = (await projects($)).filter(p => p.repo === s.repo)
        return { text: ps.length ? ps.map(p => `- ${p.name}${p.id === s.project ? ' (this session)' : ''}${p.note ? `: ${p.note}` : ''}`).join('\n') : 'No projects yet. /project new <name>' }
      }
      if (sub === 'leave') {
        await putSession($, { ...s, project: undefined })
        await touch($)
        return { text: 'Left the project.' }
      }
      if ((sub === 'new' || sub === 'join') && pname) {
        let p: Project | undefined = await findProject($, pname, s.repo)
        if (!p && sub === 'join') return { text: `No project called "${pname}". /project new ${pname}` }
        if (!p) p = { id: uid(), name: pname, repo: s.repo, branches: [], updated: Date.now() }
        if (s.branch && !p.branches.includes(s.branch)) p = { ...p, branches: [...p.branches, s.branch] }
        await putProject($, p)
        await putSession($, { ...s, project: p.id })
        memory = await projectMemory($, { ...s, project: p.id })
        await touch($)
        return { text: `This session is now part of "${p.name}".` }
      }
      return { text: 'Usage: /project new <name> · join <name> · leave · list' }
    }
    if (cmd === 'wiki') {
      if (!s?.repo) return { text: 'This session is not in a git repository.' }
      const cfg = await config($)
      if (args === 'off') delete cfg.wiki[s.repo]
      else if (args) cfg.wiki[s.repo] = args
      else return { text: cfg.wiki[s.repo] ? `Mirroring into ${cfg.wiki[s.repo]}/overclock/` : 'Usage: /wiki <path to your wiki folder>' }
      await setConfig($, cfg)
      if (args !== 'off') await writeWiki($, s.repo)
      return { text: args === 'off' ? 'Wiki mirror off.' : `Mirroring projects into ${args}/overclock/ (pages are written, never committed).` }
    }
    if (cmd === 'prune-sessions') return { text: `Removed ${await pruneArchived($)} archived sessions.` }
    return next(e)
  })

  // ── clicks ─────────────────────────────────────────────────────────────
  // A click on a button also lands on the click layer beneath it: remember
  // button presses, and let the layer ignore clicks that came with one.
  on('ui.press', async ($, e, next) => {
    if (e.plugin === PLUGIN) lastPress = await $.clock.now()
    return next(e)
  })

  on('ui.message', async ($, e, next) => {
    const d = e.data as { kind?: string; id?: string } | null
    const clickedAt = await $.clock.now()
    await $.clock.sleep(220)
    if (Math.abs(lastPress - clickedAt) < 700) return {}
    if (d?.kind === 'card' && typeof d.id === 'string') {
      const id = d.id
      await update($, openRow, cur => (cur === id ? null : id))
      return {}
    }
    if (d?.kind === 'band') {
      await update($, bandHidden, h => !h)
      return {}
    }
    return next(e)
  })

  // ── the pane: every session, triaged ───────────────────────────────────
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    await read($, tick) // redraw when the record changes
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    const open = await read($, openRow)
    const isTickerHidden = await read($, tickerHidden)
    const fullRows = Math.max(10, e.props.scroll?.bodyRows ?? e.viewport?.rows ?? 40)
    const now = Date.now()
    const cfg = await config($)
    const staleMs = cfg.staleHours * 3600_000
    idleMs = cfg.idleHours * 3600_000

    const all = (await sessions($)).filter(s => !s.archived && now - s.lastActive < staleMs)
    const ps = new Map((await projects($)).map(p => [p.id, p]))
    const waiting = all.filter(s => lookOf(s) === 'need' || lookOf(s) === 'stuck').sort((a, b) => a.since - b.since)
    const running = all.filter(s => lookOf(s) === 'run').sort((a, b) => a.since - b.since)
    const idle = all.filter(s => lookOf(s) === 'idle').sort((a, b) => b.lastActive - a.lastActive)
    const today = await decisionsToday($)
    const nextOut = [...idle].sort((a, b) => a.lastActive - b.lastActive)[0]

    const oldest = waiting[0]
    const tickerText =
      `◆ ${running.length} running   ◆ ${waiting.length} waiting on you   ` +
      (oldest ? `◆ oldest wait ${ageText(now - oldest.since)} (${oldest.brief?.headline ?? oldest.branch ?? 'session'})   ` : '') +
      [...ps.values()].filter(p => p.total).map(p => `◆ ${p.name} ${p.done ?? 0}/${p.total}   `).join('') +
      `◆ ${today} decision${today === 1 ? '' : 's'} logged today   ` +
      (nextOut ? `◆ next flatline in ${leftText(staleMs - (now - nextOut.lastActive))}   ` : '')

    const card = (s: Session) => {
      const isOpen = open === s.id
      const look = lookOf(s)
      const col = colorOf(look)
      const p = s.project ? ps.get(s.project) : undefined
      const headline = s.brief?.headline ?? s.title ?? (s.branch ? `Branch ${s.branch}` : `Session in ${s.cwd.split('/').filter(Boolean).pop() ?? s.cwd}`)
      const toggle = () => update($, openRow, cur => (cur === s.id ? null : s.id))
      const stateMs = now - s.since
      const sub =
        look === 'idle'
          ? `${s.dismissed ? 'Set idle' : s.ended ? 'Ended' : s.state === 'idle' ? s.brief?.stage ?? 'Nothing pending' : 'Gone quiet'} · flatlines in ${leftText(staleMs - (now - s.lastActive))}`
          : look === 'run'
            ? s.brief?.stage ?? 'Working'
            : s.reason ?? s.brief?.waiting ?? 'Waiting on you'
      const isNew = (look === 'need' || look === 'stuck') && stateMs < NEW_MS
      const brief: [string, string][] = [
        ['WHERE', `${p ? p.name + ' › ' : ''}${s.pr ? `${s.pr.id} (${s.pr.status})` : s.branch ?? '—'}${s.brief?.stage ? ` › ${s.brief.stage}` : ''}`],
        ...(s.brief?.waiting ? [['ASKING', s.brief.waiting] as [string, string]] : []),
        ...(s.brief?.options ?? []).map((o, i) => [`  ${String.fromCharCode(65 + i)}`, o] as [string, string]),
        ...(s.brief?.note ? [['NOTE', s.brief.note] as [string, string]] : []),
        ...(p?.note ? [['PROJECT', p.note] as [string, string]] : []),
      ]


      return (
        <Box
          key={`card-${s.id}`}
          flexDirection="column"
          borderStyle="round"
          borderColor={isOpen ? col : C.line}
          backgroundColor={isOpen ? C.cardOpen : C.card}
          paddingX={1}
          hover={{ borderColor: col, backgroundColor: C.cardOpen }}
          overflow="hidden"
        >
          <Box flexDirection="row" gap={1} alignItems="flex-start">
            <Box width={2}>{Svg ? <Svg source={IND[look]} alt={look} width={16} height={16} /> : <Text color={col}>■</Text>}</Box>
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Box alignSelf="flex-start">
                <Button key={`go-name-${s.id}`} plain label={`${p ? p.name + ' / ' : ''}${headline}`} onPress={() => goTo($, s, me)}>
                  {p ? <Text color={C.muted}>{p.name} / </Text> : ''}
                  <Text color={C.text} weight="semibold" hover={{ underline: true, color: col }}>{headline}{s.id === me ? ' · this one' : ' ↗'}</Text>
                </Button>
              </Box>
              {s.title && s.title !== headline ? <Text size="caption" color={C.muted}>{s.title}</Text> : null}
              <Button key={`exp-${s.id}`} plain label={sub} onPress={toggle}>
                <Text size="footnote" color={look === 'stuck' ? C.red : look === 'need' ? C.pink : C.muted}>{sub}</Text>
              </Button>
            </Box>
            <Box flexDirection="column" alignItems="flex-end">
              <Button key={`chev-${s.id}`} plain label={isOpen ? '▾ collapse' : '▸ expand'} onPress={toggle}>
                <Text mono color={isOpen ? col : C.muted} hover={{ color: col }}>{isOpen ? '▾' : '▸'}</Text>
              </Button>
              {isNew && Svg ? <Svg source={arrival()} alt="new" width={40} height={16} /> : null}
              <Button key={`exp-meta-${s.id}`} plain label={`${s.pr?.id ?? ''} ${ageText(stateMs)}`} onPress={toggle}>
                <Text mono size="caption" color={C.muted}>{s.pr?.id ?? (s.branch ?? '').slice(0, 14)}</Text>
                <Text>{'\n'}</Text>
                <Text mono size="caption" color={col}>{ageText(stateMs)}</Text>
              </Button>
            </Box>
          </Box>
          {!isOpen && p?.total && Svg ? (
            <Box marginLeft={3}><Svg source={projectBar(p.name, p.done ?? 0, p.total)} alt={`${p.name} ${p.done ?? 0} of ${p.total}`} height={14} /></Box>
          ) : null}
          {Svg && (look === 'need' || look === 'stuck') ? <Svg source={heat(stateMs / 60_000, col)} alt={`waiting ${ageText(stateMs)}`} height={8} /> : null}
          {Svg && look === 'run' ? <Svg source={bolt(C.cyan, s.id.charCodeAt(0) + s.id.charCodeAt(1))} alt="running" height={12} /> : null}
          {Svg && look === 'idle' ? <Svg source={decay(1 - (now - s.lastActive) / staleMs)} alt="time left on the board" height={6} /> : null}
          {isOpen ? (
            <Box flexDirection="column" marginTop={1} marginBottom={1} paddingX={1} borderStyle="single" borderColor={col} backgroundColor={C.bg}>
              {brief.map(([k, v]) => (
                <Box flexDirection="row" gap={1}>
                  <Box width={8}><Text mono size="caption" color={C.yellow}>{k}</Text></Box>
                  <Box flexGrow={1}><Text size="footnote" color={C.text}>{v}</Text></Box>
                </Box>
              ))}
              <Box flexDirection="row" gap={1} marginTop={1}>
                {s.id !== me ? <Button key={`go-${s.id}`} variant="primary" label="↗ Open beside this" onPress={() => goTo($, s, me)} /> : null}
                {look !== 'idle' ? (
                  <Button key={`idle-${s.id}`} label="◌ Set idle" onPress={() => setIdle($, s.id, true)} />
                ) : s.dismissed ? (
                  <Button key={`wake-${s.id}`} label="◉ Wake" onPress={() => setIdle($, s.id, false)} />
                ) : null}
              </Box>
            </Box>
          ) : null}
        </Box>
      )
    }

    const sections = [
      { n: '01', label: 'NEEDS YOU', list: waiting, color: C.pink, flashes: waiting.some(s => now - s.since < NEW_MS) ? 4 : 0 },
      { n: '02', label: 'RUNNING', list: running, color: C.cyan, flashes: 0 },
      { n: '03', label: 'IDLE', list: idle, color: C.muted, flashes: 0 },
    ]

    return (
      <Box flexDirection="row" backgroundColor={C.bg} minHeight={fullRows} overflow="hidden">
        {Svg ? (
          <Box width={12} flexShrink={0} overflow="hidden">
            <Svg source={byteRain(110, 1300, 3, 0.22, C.bg, true, 12)} alt="" width={110} height={1300} />
          </Box>
        ) : null}
        <Box flexDirection="column" paddingX={1} paddingY={1} gap={1} flexGrow={1} flexShrink={1}>
          <Box flexDirection="row" gap={1} alignItems="center">
            {Svg ? <Svg source={eye(waiting.length, waiting.some(s => s.state === 'stuck'))} alt={`${waiting.length} sessions need you`} width={52} height={52} /> : null}
            <Box flexDirection="column" flexGrow={1}>
              <Text mono weight="bold" color={C.yellow}>SESSIONS</Text>
              <Text mono size="caption" color={C.muted}>{all.length} live · {waiting.length} waiting · {running.length} running</Text>
            </Box>
            <Button key="ticker-toggle" plain label={isTickerHidden ? '▸ ticker' : '▾'} onPress={() => update($, tickerHidden, h => !h)} />
          </Box>
          {!isTickerHidden && Svg ? <Svg source={ticker(tickerText)} alt={tickerText} height={20} /> : null}
          {sections.map(sec => (
            <Box flexDirection="column" borderStyle="round" borderColor={sec.color} backgroundColor={C.section} paddingX={1} paddingBottom={1} gap={1}>
              <Box flexDirection="row" justifyContent="space-between" alignItems="center">
                {Svg ? <Svg source={header(sec.n, sec.label, sec.color, sec.flashes)} alt={sec.label} width={260} height={22} /> : <Text mono color={sec.color}>{sec.n} // {sec.label}</Text>}
                <Text mono size="caption" color={sec.color}>{String(sec.list.length).padStart(2, '0')}</Text>
              </Box>
              {sec.list.length ? sec.list.map(card) : <Text size="footnote" color={C.muted}>{sec.n === '01' ? 'Nobody needs you. Enjoy it.' : 'None.'}</Text>}
            </Box>
          ))}
        </Box>
        {Svg ? (
          <Box width={12} flexShrink={0} overflow="hidden">
            <Svg source={byteRain(110, 1300, 3, 0.3, C.bg, true, 12)} alt="" width={110} height={1300} />
          </Box>
        ) : null}
      </Box>
    )
  })

  // ── the detail pane: catch-up, decisions, deferred ─────────────────────
  on('ui.render', { component: 'Pane', requestId: DETAIL }, async ($, e) => {
    await read($, tick)
    const { Box, Markdown } = $.ui.resolve(e)
    const kind = await read($, detail)
    const s = me ? await getSession($, me) : undefined
    let text = 'No record of this session yet.'
    if (s) {
      const mine = (x: { repo: string | null; branch: string | null; project?: string }) => sameWork(x, s)
      if (kind === 'decisions') text = `## Decisions\n\n${decisionsText((await decisions($)).filter(mine).sort((a, b) => b.at - a.at))}`
      else if (kind === 'deferred') text = `## Deferred\n\n${deferredText((await deferreds($)).filter(mine).sort((a, b) => b.at - a.at))}`
      else text = await catchupText($, s)
    }
    return (
      <Box flexDirection="column" padding={1} backgroundColor={C.bg}>
        <Markdown text={text} />
      </Box>
    )
  })

  // ── the band above the prompt: this session's brief ────────────────────
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    await read($, tick)
    if (e.props.hasSurvey || !me) return next(e)
    const s = await getSession($, me)
    const b = s?.brief
    if (!s || !b) return next(e)
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Svg = 'Svg' in els ? els.Svg : undefined
    const hidden = await read($, bandHidden)
    const look = lookOf(s)
    const col = colorOf(look)
    const p = s.project ? await getProject($, s.project) : undefined
    const [ds, fs] = await Promise.all([decisions($), deferreds($)])
    const nDec = ds.filter(d => sameWork(d, s)).length
    const nDef = fs.filter(f => sameWork(f, s) && !f.resolved).length
    const where = `${p ? p.name.toUpperCase() + ' / ' : ''}${s.pr?.id ?? s.branch ?? ''}`


    if (hidden) {
      return (
        <Box flexDirection="row" gap={1} alignItems="center" borderStyle="round" borderColor={C.line} backgroundColor={C.card} paddingX={1} overflow="hidden">
          {Svg ? <Svg source={IND[look]} alt={look} width={16} height={16} /> : <Text color={col}>◆</Text>}
          <Box flexGrow={1}>
            <Text>
              <Text mono size="caption" color={C.cyan}>SYNAPSE </Text>
              <Text mono size="caption" color={C.muted}>{where ? `${where} · ` : '· '}</Text>
              <Text color={C.text}>{b.headline}</Text>
              {b.waiting ? <Text size="footnote" color={col}>  · input needed</Text> : null}
            </Text>
          </Box>
          <Button key="expand" plain label="▴" onPress={() => update($, bandHidden, () => false)} />
        </Box>
      )
    }

    return (
      <Box flexDirection="row" borderStyle="round" borderColor={b.waiting ? col : C.line} backgroundColor={C.card} paddingX={1} gap={1} overflow="hidden">
        <Box flexDirection="column" flexGrow={1} flexShrink={1}>
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text mono size="caption" color={C.muted}><Text mono size="caption" color={C.cyan}>SYNAPSE</Text>{where ? ` · ${where}` : ''}{s.pr ? ` · ${s.pr.status.toUpperCase()}` : ''}</Text>
            <Button key="collapse" plain label="▾" onPress={() => update($, bandHidden, () => true)} />
          </Box>
          <Text color={C.text} weight="semibold" size="heading">{b.headline}</Text>
          {b.stage || b.stageTotal ? (
            <Box flexDirection="row" gap={1} alignItems="center" justifyContent="flex-start">
              {Svg && b.stageTotal ? (
                <Box flexShrink={0}><Svg source={meter(Math.min(b.stageDone ?? 0, b.stageTotal), b.stageTotal, !!b.waiting)} alt={`${b.stageDone ?? 0} of ${b.stageTotal}`} height={20} /></Box>
              ) : null}
              {b.stage ? (
                <Box flexShrink={1} flexGrow={1} minWidth={0}>
                  <Text mono size="caption" color={C.yellow} wrap="truncate-end">{b.stage.toUpperCase()}</Text>
                </Box>
              ) : null}
            </Box>
          ) : null}
          {b.waiting ? (
            <Text>
              <Text mono size="caption" color={col}>INPUT ▸ </Text>
              <Text color={C.text}>{b.waiting}</Text>
            </Text>
          ) : null}
          {b.options?.length ? (
            <Box flexDirection="column" marginLeft={2}>
              {b.options.map((o, i) => <Text size="footnote" color={C.muted}><Text mono color={C.yellow}>{String.fromCharCode(65 + i)} </Text>{o}</Text>)}
            </Box>
          ) : null}
          <Box flexDirection="row" gap={1} marginTop={1}>
            <Button key="catchup" variant="primary" label="⟳ Catch up" onPress={() => openDetail($, 'catchup', 'Catch up')} />
            <Button key="decisions" label={`◇ Decisions ${nDec}`} onPress={() => openDetail($, 'decisions', 'Decisions')} />
            <Button key="deferred" label={`⧗ Deferred ${nDef}`} onPress={() => openDetail($, 'deferred', 'Deferred')} />
          </Box>
        </Box>
        {Svg ? <Box width={10} flexShrink={0} overflow="hidden"><Svg source={byteRain(84, 170, 3, 0.3, C.card, true, 10)} alt="" width={84} height={170} /></Box> : null}
      </Box>
    )
  })
}
