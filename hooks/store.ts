// The shared record: one JSON store that every session on this machine
// reads and writes ($.store). Each session writes only its own key, so
// sessions never fight over a record. Format documented in docs/schema.md.
import type { EngineInterface } from 'claude-code'

type $ = EngineInterface

export type SessionState = 'working' | 'need' | 'stuck' | 'idle'

export type Brief = {
  headline: string // project-free: what this session is doing now
  stage?: string // "review comments 3/5"
  waiting?: string | null // what the user must do, null when nothing
  options?: string[] // choices, when waiting is a decision
  stageDone?: number
  stageTotal?: number
  note?: string // one line of extra context
  quiet?: boolean // Claude says the turn needs nothing from the user
}

export type Session = {
  id: string
  cwd: string
  repo: string | null // main repo root, shared by all its worktrees
  branch: string | null
  project?: string // project id
  state: SessionState
  reason?: string // why it needs you, a few words
  since: number // when the state began (ms)
  lastActive: number
  started: number
  brief?: Brief
  pr?: { id: string; status: string; title?: string; url?: string; checked: number }
  ended?: boolean
  archived?: boolean
  dismissed?: boolean // set idle by the user
  title?: string // the session's name in the app's sidebar
  link?: string // a claude:// link that opens the session in the app
  appId?: string // the app's id for the session (local_…)
}

export type Project = {
  id: string
  name: string
  repo: string | null
  branches: string[]
  note?: string // progress, in words
  done?: number
  total?: number
  updated: number
}

export type Decision = {
  id: string
  at: number
  project?: string
  repo: string | null
  branch: string | null
  session: string
  chosen: string
  rejected?: string
  why: string
}

export type Deferred = {
  id: string
  at: number
  project?: string
  repo: string | null
  branch: string | null
  session: string
  what: string
  to?: string
  resolved?: number
}

export type Config = { staleHours: number; idleHours: number; wiki: Record<string, string> }

const SCHEMA = 1
export const DEFAULT_CONFIG: Config = { staleHours: 72, idleHours: 2, wiki: {} }

// keys: s:<session>  p:<project>  d:<time>:<id>  f:<time>:<id>  cfg  schema
const sKey = (id: string) => `s:${id}`
const pKey = (id: string) => `p:${id}`

export const uid = () => crypto.randomUUID().slice(0, 8)

export async function ensureSchema($: $) {
  if ((await $.store.get('schema')) === undefined) await $.store.set('schema', SCHEMA)
}

export async function config($: $): Promise<Config> {
  const c = (await $.store.get('cfg')) as Partial<Config> | undefined
  return { ...DEFAULT_CONFIG, ...(c ?? {}), wiki: { ...(c?.wiki ?? {}) } }
}

export function setConfig($: $, c: Config) {
  return $.store.set('cfg', c)
}

export async function getSession($: $, id: string) {
  return (await $.store.get(sKey(id))) as Session | undefined
}

export async function putSession($: $, s: Session) {
  await $.store.set(sKey(s.id), s)
}

export async function patchSession($: $, id: string, fn: (s: Session) => Session) {
  const s = await getSession($, id)
  if (s) await putSession($, fn(s))
}

async function all<T>($: $, prefix: string): Promise<T[]> {
  const keys = (await $.store.keys()).filter(k => k.startsWith(prefix))
  const vals = await Promise.all(keys.map(k => $.store.get(k)))
  return vals.filter(v => v !== undefined) as T[]
}

export function sessions($: $) {
  return all<Session>($, 's:')
}
export function projects($: $) {
  return all<Project>($, 'p:')
}
export function decisions($: $) {
  return all<Decision>($, 'd:')
}
export function deferreds($: $) {
  return all<Deferred>($, 'f:')
}

export async function getProject($: $, id: string) {
  return (await $.store.get(pKey(id))) as Project | undefined
}
export function putProject($: $, p: Project) {
  return $.store.set(pKey(p.id), p)
}

export async function findProject($: $, name: string, repo: string | null) {
  const n = name.trim().toLowerCase()
  return (await projects($)).find(p => p.name.toLowerCase() === n && (p.repo === repo || !repo || !p.repo))
}

export async function addDecision($: $, d: Omit<Decision, 'id' | 'at'>) {
  const at = Date.now()
  const rec: Decision = { ...d, id: uid(), at }
  await $.store.set(`d:${at}:${rec.id}`, rec)
  return rec
}

export async function addDeferred($: $, f: Omit<Deferred, 'id' | 'at'>) {
  const at = Date.now()
  const rec: Deferred = { ...f, id: uid(), at }
  await $.store.set(`f:${at}:${rec.id}`, rec)
  return rec
}

export async function resolveDeferred($: $, id: string) {
  const key = (await $.store.keys()).find(k => k.startsWith('f:') && k.endsWith(`:${id}`))
  if (!key) return false
  const f = (await $.store.get(key)) as Deferred
  await $.store.set(key, { ...f, resolved: Date.now() })
  return true
}

// decisions logged today, counted from the keys alone (they carry the time)
export async function decisionsToday($: $) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  return (await $.store.keys()).filter(k => k.startsWith('d:') && Number(k.split(':')[1]) >= start.getTime()).length
}

// Sessions untouched for longer than the stale limit leave the board.
// Records are kept (archived) until /prune-sessions removes them.
export async function archiveStale($: $, staleHours: number) {
  const cutoff = Date.now() - staleHours * 3600_000
  for (const s of await sessions($)) {
    if (!s.archived && s.lastActive < cutoff) await putSession($, { ...s, archived: true })
  }
}

export async function pruneArchived($: $) {
  let n = 0
  for (const s of await sessions($)) {
    if (s.archived) {
      await $.store.delete(sKey(s.id))
      n++
    }
  }
  return n
}

// what a session or the user means by "this work": same repo, and the same
// project, or the same branch when no project is set
export function sameWork(a: { repo: string | null; branch: string | null; project?: string }, b: { repo: string | null; branch: string | null; project?: string }) {
  if (a.repo !== b.repo) return false
  if (a.project && b.project) return a.project === b.project
  return !!a.branch && a.branch === b.branch
}
