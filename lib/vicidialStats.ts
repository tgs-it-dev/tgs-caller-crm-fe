import { apiUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { BUSINESS_TIMEZONE, formatDayRange } from '@/lib/format'
import { formatMonth } from '@/lib/policies'
import { businessDay, type DateRange } from '@/lib/reporting'

// The shapes of `/admin/vicidial/stats/*`, as agreed with the backend.
// Written out here only until its schemas land in lib/generated/schema.d.ts:
// then each one becomes `components['schemas'][...]` and these go.

export type Granularity = 'day' | 'week' | 'month'
export type Scope = 'fronter' | 'closer'

export type StatsMeta = {
  start: string
  end: string
  granularity: Granularity
  stat_date_basis: 'dialer_server_tz'
  source: 'vicidial_api'
  /** False when any day in the range is partial, failed or not synced yet. */
  data_complete: boolean
  last_synced_at: string | null
}

/** Who a row belongs to. An empty `vicidial_user_id` is calls no agent handled. */
export type DialerAgent = {
  vicidial_user_id: string
  user_id: string | null
  name: string | null
  team_id: string | null
  team_name: string | null
  active: boolean | null
}

type Bucket = { bucket_start: string; bucket_end: string }

export type DispositionRow = Bucket & {
  agent: DialerAgent
  calls: number
  statuses: Record<string, number>
  sales: number
  conversion_rate: number | null
  data_complete: boolean
}

export type StatusCount = { status: string; call_count: number }

type Paged<T> = { items: T[]; total: number; limit: number; offset: number }

export type DispositionsReport = Paged<DispositionRow> & {
  meta: StatsMeta
  sale_statuses: string[]
  /** Every status in the whole result, most calls first: the order columns keep. */
  statuses: StatusCount[]
}

export type CloserRow = Bucket & {
  agent: DialerAgent
  ingroup_id: string
  calls_offered: number | null
  calls_handled: number
  transfers_in: number
  transfers_in_estimated: boolean
  sales: number
  success_rate: number | null
  data_complete: boolean
}

export type CloserReport = Paged<CloserRow> & { meta: StatsMeta; denominator: 'handled' }

export type ConversionFigure = { numerator: number; denominator: number; rate: number | null }

export type ConversionReport = {
  meta: StatsMeta
  scope: Scope
  statuses_counted: string[]
  overall: ConversionFigure & { transfers_in: number | null }
  by_bucket: (ConversionFigure & Bucket)[]
  by_team: (ConversionFigure & { team_id: string; team_name: string })[]
}

export type SyncDay = {
  stat_date: string
  status: 'ok' | 'partial' | 'failed'
  attempts: number
  error_code: string | null
  last_attempt_at: string | null
  last_success_at: string | null
}

export type SyncRun = {
  id: string
  function: string
  window_start: string
  window_end: string
  status: 'running' | 'ok' | 'partial' | 'failed'
  rows_written: number
  error_code: string | null
  dialer_version: string | null
  started_at: string
  finished_at: string | null
}

export type SyncStatus = Omit<Paged<SyncRun>, 'items'> & {
  sync_enabled: boolean
  last_synced_at: string | null
  failed_runs_24h: number
  days: SyncDay[]
  runs: SyncRun[]
}

export type SyncQueued = { job_id: string; start: string; end: string }

/** On unless the build turns it off with "off" (see CLAUDE.md). */
export const VICIDIAL_STATS_ENABLED = process.env.NEXT_PUBLIC_VICIDIAL_STATS !== 'off'

export const PAGE_SIZE = 50
export const MAX_RANGE_DAYS = 366
/** The backend's own check on dialer IDs and status codes. */
export const DIALER_CODE = /^[A-Za-z0-9_-]{1,20}$/
/** Top statuses shown as columns; the rest fold into Other. */
export const STATUS_COLUMNS = 8

export type View = 'dispositions' | 'closers' | 'conversion'

export const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'dispositions', label: 'Agent dispositions' },
  { value: 'closers', label: 'Closer performance' },
  { value: 'conversion', label: 'Conversion' },
]

export const GRANULARITIES: readonly { value: Granularity; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
]

export const STAGES: readonly { value: Scope; label: string }[] = [
  { value: 'fronter', label: 'Fronters' },
  { value: 'closer', label: 'Closers' },
]

/** What the URL holds, each value checked, so a stray one falls back. */
export type StatsFilters = {
  view: View
  start: string
  end: string
  granularity: Granularity
  stage: Scope
  teamId: string | null
  agentId: string | null
  /** Dialer users with no CRM account, and calls no agent took. The API honours it for a Super Admin only. */
  includeUnmapped: boolean
  /** From 0. */
  page: number
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
// CRM ids: UUIDs from the API, short ones in the mocks. Nothing else passes.
const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/

function realDay(value: string | null): value is string {
  if (!value || !DAY.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function oneOf<T extends string>(value: string | null, options: readonly { value: T }[], fallback: T): T {
  return options.some((option) => option.value === value) ? (value as T) : fallback
}

/**
 * Today on the dialer. Its dates are its own server's (the API names the basis
 * as `dialer_server_tz`), and that server keeps the business zone, so a viewer
 * in Karachi never asks for a day the dialer hasn't reached.
 */
export function dialerToday(now: Date = new Date()): string {
  return businessDay(now, BUSINESS_TIMEZONE)
}

/** This month so far, on the dialer's calendar. */
export function defaultRange(now: Date = new Date()): DateRange {
  const today = dialerToday(now)
  return { start: `${today.slice(0, 8)}01`, end: today }
}

export function readFilters(params: URLSearchParams, now: Date = new Date()): StatsFilters {
  const start = params.get('start')
  const end = params.get('end')
  const range = realDay(start) && realDay(end) ? { start, end } : defaultRange(now)
  const page = Number(params.get('page'))
  const teamId = params.get('team_id')
  const agentId = params.get('agent_id')
  return {
    view: oneOf(params.get('view'), VIEWS, 'dispositions'),
    start: range.start,
    end: range.end,
    // Month first: one row per agent for the range, then Week or Day to look closer.
    granularity: oneOf(params.get('granularity'), GRANULARITIES, 'month'),
    stage: oneOf(params.get('stage'), STAGES, 'fronter'),
    teamId: teamId && SAFE_ID.test(teamId) ? teamId : null,
    agentId: agentId && SAFE_ID.test(agentId) ? agentId : null,
    includeUnmapped: params.get('unmapped') === '1',
    page: Number.isInteger(page) && page > 0 ? page : 0,
  }
}

/** Days in the range, both ends counted, as the API counts them. */
export function rangeDays({ start, end }: DateRange): number {
  const from = Date.parse(`${start}T00:00:00Z`)
  const to = Date.parse(`${end}T00:00:00Z`)
  return Math.round((to - from) / 86_400_000) + 1
}

/** Why the API would refuse this range, said before asking it, or null. */
export function rangeProblem(range: DateRange, today: string = dialerToday()): string | null {
  if (!realDay(range.start) || !realDay(range.end)) return 'Choose both dates.'
  if (range.start > range.end) return 'The start date is after the end date.'
  if (range.end > today) return 'The end date is after today on the dialer.'
  if (rangeDays(range) > MAX_RANGE_DAYS) return `Choose at most ${MAX_RANGE_DAYS} days.`
  return null
}

/** The query every stats read sends: its range, granularity, team and agent. */
export function statsQuery(filters: StatsFilters, extra: Record<string, string> = {}): URLSearchParams {
  const query = new URLSearchParams({
    start: filters.start,
    end: filters.end,
    granularity: filters.granularity,
    ...extra,
  })
  if (filters.teamId) query.set('team_id', filters.teamId)
  if (filters.agentId) query.set('user_id', filters.agentId)
  if (filters.includeUnmapped) query.set('include_unmapped', 'true')
  return query
}

function pageQuery(page: number): Record<string, string> {
  return { limit: String(PAGE_SIZE), offset: String(Math.max(0, page) * PAGE_SIZE) }
}

async function read<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<T>
}

const BASE = '/admin/vicidial/stats'

export function fetchAgentDispositions(
  filters: StatsFilters,
  page: number,
  token: string,
  signal?: AbortSignal
): Promise<DispositionsReport> {
  const query = statsQuery(filters, pageQuery(page))
  return read<DispositionsReport>(`${BASE}/dispositions?${query}`, token, { signal })
}

export function fetchCloserPerformance(
  filters: StatsFilters,
  page: number,
  token: string,
  signal?: AbortSignal
): Promise<CloserReport> {
  const query = statsQuery(filters, pageQuery(page))
  return read<CloserReport>(`${BASE}/closers?${query}`, token, { signal })
}

export function fetchConversion(
  filters: StatsFilters,
  token: string,
  signal?: AbortSignal
): Promise<ConversionReport> {
  const query = statsQuery(filters, { scope: filters.stage })
  return read<ConversionReport>(`${BASE}/conversion?${query}`, token, { signal })
}

/** Sync runs and each day's state for the range, newest runs first. */
export function fetchSyncRuns(range: DateRange, token: string, signal?: AbortSignal): Promise<SyncStatus> {
  const query = new URLSearchParams({ start: range.start, end: range.end, limit: '20', offset: '0' })
  return read<SyncStatus>(`${BASE}/sync-runs?${query}`, token, { signal })
}

/** Queues a re-sync of the range. Never retried here: one click, one request. */
export function triggerSync(range: DateRange, token: string): Promise<SyncQueued> {
  return read<SyncQueued>(`${BASE}/sync`, token, {
    method: 'POST',
    body: JSON.stringify({ start: range.start, end: range.end }),
  })
}

/**
 * Which statuses get a column, and which fold into Other.
 *
 * Taken in the API's order, which counts the whole result rather than this
 * page, so paging never moves a column.
 */
export function statusColumns(
  statuses: readonly StatusCount[],
  limit: number = STATUS_COLUMNS
): { shown: string[]; folded: string[] } {
  const codes = statuses.map((entry) => entry.status)
  return { shown: codes.slice(0, limit), folded: codes.slice(limit) }
}

/**
 * VICIdial's own default statuses, for a hover description on their codes.
 * A dialer adds its own (RAXFER, PSALE, ...), which the API doesn't name, so
 * those show as the bare code.
 */
const STANDARD_STATUSES: Record<string, string> = {
  A: 'Answering machine',
  AA: 'Answering machine, detected by the dialer',
  AB: 'Busy, detected by the dialer',
  ADC: 'Disconnected number, detected by the dialer',
  AFAX: 'Fax machine, detected by the dialer',
  AL: 'Answering machine, message played',
  AM: 'Answering machine, sent to message',
  AFTHRS: 'Inbound call after hours',
  B: 'Busy',
  CALLBK: 'Callback',
  DC: 'Disconnected number',
  DEC: 'Declined sale',
  DNC: 'Do not call',
  DROP: 'Dropped: no agent free',
  INCALL: 'Lead being called',
  N: 'No answer',
  NA: 'No answer, detected by the dialer',
  NEW: 'New lead',
  NI: 'Not interested',
  NP: 'No pitch, no price',
  PM: 'Played message',
  PU: 'Call picked up',
  QUEUE: 'Lead to be called',
  SALE: 'Sale made',
  TIMEOT: 'Inbound call timed out in the queue',
  XDROP: 'Dropped: no agent free in the in-group',
  XFER: 'Call transferred',
}

/** What a standard status code means, or null for one the dialer defined itself. */
export function statusName(code: string): string | null {
  return STANDARD_STATUSES[code] ?? null
}

/** A row's calls across the folded statuses. */
export function otherCount(row: Pick<DispositionRow, 'statuses'>, folded: readonly string[]): number {
  return folded.reduce((sum, status) => sum + (row.statuses[status] ?? 0), 0)
}

/** A dialer code (a status or an in-group) as text, or a plain stand-in when it isn't one the dialer could send. */
export function codeLabel(code: string): string {
  return DIALER_CODE.test(code) ? code : 'Unknown'
}

/** The agent's CRM name, or what the dialer calls them when nobody is linked. */
export function agentLabel(agent: DialerAgent): string {
  if (agent.name) return agent.name
  if (!agent.vicidial_user_id) return 'No agent'
  return DIALER_CODE.test(agent.vicidial_user_id)
    ? `Dialer user ${agent.vicidial_user_id}`
    : 'Unknown dialer user'
}

/** A bucket's dates: "Nov 17, 2026", "Nov 16 - Nov 22, 2026" or "November 2026". */
export function bucketLabel(bucket: Bucket, granularity: Granularity): string {
  const wholeMonth =
    granularity === 'month' &&
    bucket.bucket_start.endsWith('-01') &&
    rangeDays({ start: bucket.bucket_start, end: bucket.bucket_end }) >= 28
  if (wholeMonth) return formatMonth(bucket.bucket_start)
  return formatDayRange(bucket.bucket_start, bucket.bucket_end)
}

/** The period on screen, for the header: "Nov 1 - Nov 30, 2026, dialer time". */
export function periodLabel(range: DateRange): string {
  return `${formatDayRange(range.start, range.end)}, dialer time`
}

// Following a sync. The server runs it in the background and saves each day as
// it finishes, so how far it has got is read from the runs and days it reports.

const MANUAL_SYNC = 'sync_vicidial_stats_range'
const MINUTE = 60 * 1000
/** A queued sync tries for about five minutes to get its turn, then gives up. */
const NEVER_STARTED_AFTER = 7 * MINUTE
/** The server stops a sync at two hours; one still "running" later was cut off. */
const CUT_OFF_AFTER = 135 * MINUTE

/** A sync to follow: its dates, the run that was newest before it, and when we began. */
export type SyncWatch = { range: DateRange; after: string | null; since: number }

export type SyncProgress =
  | { state: 'starting' | 'waiting' | 'done' | 'partial' | 'failed' | 'lost' }
  | { state: 'running'; done: number; total: number; secondsLeft: number | null }

const cutOff = (run: SyncRun, now: number) => now - Date.parse(run.started_at) > CUT_OFF_AFTER

/** The newest Sync now run for exactly these dates. The API lists newest first. */
function newestManual(status: SyncStatus, range: DateRange): SyncRun | undefined {
  return status.runs.find(
    (run) =>
      run.function === MANUAL_SYNC && run.window_start === range.start && run.window_end === range.end
  )
}

/**
 * Queues a sync and says how to follow it. The runs are read first, so the new
 * one is told from the last by its id and never by this browser's clock. One
 * already running (somebody else asked for the same dates) is simply followed.
 */
export async function startSync(range: DateRange, token: string): Promise<SyncWatch> {
  const newest = newestManual(await fetchSyncRuns(range, token), range)
  await triggerSync(range, token)
  return { range, after: newest && newest.status !== 'running' ? newest.id : null, since: Date.now() }
}

/** A Sync now already going that overlaps these dates, to pick up on opening the page. */
export function runningSync(status: SyncStatus, range: DateRange, now: number): SyncWatch | null {
  const run = status.runs.find(
    (each) =>
      each.function === MANUAL_SYNC &&
      each.status === 'running' &&
      !cutOff(each, now) &&
      each.window_start <= range.end &&
      each.window_end >= range.start
  )
  return run ? { range: { start: run.window_start, end: run.window_end }, after: null, since: now } : null
}

/** How far a followed sync has got. `status` must cover the sync's own dates. */
export function syncProgress(status: SyncStatus, watch: SyncWatch, now: number): SyncProgress {
  const newest = newestManual(status, watch.range)
  const run = newest && newest.id !== watch.after ? newest : null
  if (!run) {
    if (now - watch.since > NEVER_STARTED_AFTER) return { state: 'lost' }
    const busy = status.runs.some((each) => each.status === 'running' && !cutOff(each, now))
    return { state: busy ? 'waiting' : 'starting' }
  }
  if (run.status === 'ok') return { state: 'done' }
  if (run.status !== 'running') return { state: run.status }
  if (cutOff(run, now)) return { state: 'lost' }

  const began = Date.parse(run.started_at)
  const attempts = status.days
    .filter((day) => day.stat_date >= watch.range.start && day.stat_date <= watch.range.end)
    .map((day) => (day.last_attempt_at ? Date.parse(day.last_attempt_at) : 0))
    .filter((at) => at >= began)
  const total = rangeDays(watch.range)
  // A day's time is when its turn came, so the latest of N days marks N - 1 finished ones.
  const perDay = attempts.length > 1 ? (Math.max(...attempts) - began) / (attempts.length - 1) : null
  return {
    state: 'running',
    done: attempts.length,
    total,
    secondsLeft: perDay === null ? null : Math.round((perDay * (total - attempts.length)) / 1000),
  }
}

/** "about 2 minutes left", only ever an estimate. */
export function timeLeft(seconds: number): string {
  if (seconds < 60) return 'less than a minute left'
  const minutes = Math.round(seconds / 60)
  return `about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} left`
}

/**
 * What a failed read means for the page. Each is drawn
 * differently, so "not set up" never looks like "nothing happened".
 */
export type StatsProblem =
  | { kind: 'forbidden' }
  | { kind: 'unconfigured' }
  | { kind: 'sync_failed'; message: string }
  | { kind: 'invalid'; message: string }
  | { kind: 'session' }
  | { kind: 'other' }

export function problemOf(err: unknown): StatsProblem {
  if (!(err instanceof AuthError)) return { kind: 'other' }
  if (err.status === 401) return { kind: 'session' }
  if (err.status === 403) return { kind: 'forbidden' }
  if (err.status === 503 && err.code === 'stats.vicidial.unconfigured') return { kind: 'unconfigured' }
  if (err.status === 502 && err.code === 'stats.vicidial.sync_failed') {
    return { kind: 'sync_failed', message: err.message }
  }
  if (err.status === 422) return { kind: 'invalid', message: err.message }
  // A link naming an agent off the viewer's teams: said on the filters, like a bad range.
  if (err.status === 404 && err.code === 'user.not_found') {
    return { kind: 'invalid', message: "That agent isn't on a team you can see." }
  }
  return { kind: 'other' }
}

/** Why Sync now didn't queue, for the dialog. */
export function syncRefusal(err: unknown): string {
  if (err instanceof AuthError) {
    if (err.code === 'stats.vicidial.sync_disabled') {
      return 'Syncing is switched off on the server, so nothing was queued.'
    }
    if (err.status === 503) return 'VICIdial statistics are not configured yet. Ask a Super Admin.'
    if (err.status === 403) return 'You no longer have access to start a sync.'
    if (err.status === 401) return 'Your session has ended. Please sign in again.'
    if (err.status === 422) return err.message
  }
  return 'The sync could not be queued. Try again in a moment.'
}
