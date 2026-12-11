import { apiUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { BUSINESS_TIMEZONE, formatDay, formatDayRange, formatInstant } from '@/lib/format'
import type { components } from '@/lib/generated/schema'
import { formatMonth } from '@/lib/policies'
import { businessDay, monthToDate, weekToDate, type DateRange } from '@/lib/reporting'

type Schemas = components['schemas']

export type Granularity = StatsMeta['granularity']

export type StatsMeta = Schemas['StatsMeta']
/** How complete one dialer's figures are for the dates asked for. */
export type DialerCoverage = Schemas['DialerCoverage']
/** Who a row belongs to. An empty `vicidial_user_id` is calls no agent handled. */
export type DialerAgent = Schemas['StatsAgent']
export type DispositionRow = DispositionsReport['items'][number]
export type DispositionsReport = Schemas['DispositionsResponse']
export type CloserRow = CloserReport['items'][number]
export type CloserReport = Schemas['ClosersResponse']
/** Calls by dialer users who are nobody here, so in nobody's row. */
export type UnlinkedCalls = Schemas['UnlinkedCalls']
export type SyncRun = Schemas['SyncRunItem']
export type SyncStatus = Schemas['SyncRunsResponse']
export type SyncQueued = Schemas['SyncRangeResponse']

type Bucket = Pick<DispositionRow, 'bucket_start' | 'bucket_end'>

/** On unless the build turns it off with "off" (see CLAUDE.md). */
export const VICIDIAL_STATS_ENABLED = process.env.NEXT_PUBLIC_VICIDIAL_STATS !== 'off'

export const PAGE_SIZE = 50
export const MAX_RANGE_DAYS = 366
/** The backend's own check on dialer IDs and status codes. */
export const DIALER_CODE = /^[A-Za-z0-9_-]{1,20}$/

export type View = 'agents' | 'closers'

export const VIEWS: readonly { value: View; label: string }[] = [
  { value: 'agents', label: 'Agents' },
  { value: 'closers', label: 'Closers' },
]

export const GRANULARITIES: readonly { value: Granularity; label: string }[] = [
  { value: 'range', label: 'Total' },
  { value: 'day', label: 'By day' },
  { value: 'week', label: 'By week' },
  { value: 'month', label: 'By month' },
]

export type Preset = 'today' | 'week' | 'month'

/** The dates a preset covers, through today on the dialer. */
export function presetRange(preset: Preset): DateRange {
  if (preset === 'week') return weekToDate(BUSINESS_TIMEZONE)
  if (preset === 'month') return monthToDate(BUSINESS_TIMEZONE)
  const today = dialerToday()
  return { start: today, end: today }
}

/** The preset these dates are, or null when they were picked by hand. */
export function presetOf(range: DateRange): Preset | null {
  const same = ({ start, end }: DateRange) => start === range.start && end === range.end
  return (['today', 'week', 'month'] as const).find((preset) => same(presetRange(preset))) ?? null
}

/** What the URL holds, each value checked, so a stray one falls back. */
export type StatsFilters = {
  view: View
  start: string
  end: string
  granularity: Granularity
  /** One dialer's figures; null is every dialer together. */
  dialerId: string | null
  teamId: string | null
  agentId: string | null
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
  const dialerId = params.get('dialer')
  const teamId = params.get('team_id')
  const agentId = params.get('agent_id')
  return {
    view: oneOf(params.get('view'), VIEWS, 'agents'),
    start: range.start,
    end: range.end,
    // One row per person first, then by day, week or month to look closer.
    granularity: oneOf(params.get('granularity'), GRANULARITIES, 'range'),
    dialerId: dialerId && SAFE_ID.test(dialerId) ? dialerId : null,
    teamId: teamId && SAFE_ID.test(teamId) ? teamId : null,
    agentId: agentId && SAFE_ID.test(agentId) ? agentId : null,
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

/** The query every stats read sends: its range, granularity, dialer, team and agent. */
export function statsQuery(filters: StatsFilters, extra: Record<string, string> = {}): URLSearchParams {
  const query = new URLSearchParams({
    start: filters.start,
    end: filters.end,
    granularity: filters.granularity,
    ...extra,
  })
  if (filters.dialerId) query.set('dialer_id', filters.dialerId)
  if (filters.teamId) query.set('team_id', filters.teamId)
  if (filters.agentId) query.set('user_id', filters.agentId)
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

/** Sync runs and each day's state for the range, on every dialer, newest runs first. */
export function fetchSyncRuns(range: DateRange, token: string, signal?: AbortSignal): Promise<SyncStatus> {
  // A year on one dialer is a dozen runs, beside every dialer's own scheduled ones.
  const query = new URLSearchParams({ start: range.start, end: range.end, limit: '200', offset: '0' })
  return read<SyncStatus>(`${BASE}/sync-runs?${query}`, token, { signal })
}

/** Queues a re-sync of the range, on one dialer or all. Never retried here: one click, one request. */
export function triggerSync(range: DateRange, dialerId: string | null, token: string): Promise<SyncQueued> {
  return read<SyncQueued>(`${BASE}/sync`, token, {
    method: 'POST',
    body: JSON.stringify({ ...range, ...(dialerId ? { dialer_id: dialerId } : {}) }),
  })
}

/**
 * What VICIdial's own default statuses mean. A dialer adds its own (RAXFER,
 * PSALE, ...), which the API doesn't name, so those show as the bare code.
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

/** Every way a row's calls ended, most first: the dialer's code, and what it means where that is known. */
export function callResults(
  row: Pick<DispositionRow, 'statuses'>,
  report: Pick<DispositionsReport, 'sale_statuses' | 'transfer_statuses'>
): { code: string; name: string | null; count: number }[] {
  return Object.entries(row.statuses)
    .map(([code, count]) => ({
      code: codeLabel(code),
      name: report.sale_statuses.includes(code)
        ? 'Sale'
        : report.transfer_statuses.includes(code)
          ? 'Transferred'
          : statusName(code),
      count,
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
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

/** The period on screen: "Nov 1 - Nov 30, 2026, US Eastern time", which the dialers keep. */
export function periodLabel(range: DateRange): string {
  return `${formatDayRange(range.start, range.end)}, US Eastern time`
}

/** Whether any dialer's newest finished sync failed: something to look into now, not a past one. */
export function lastSyncFailed(status: Pick<SyncStatus, 'runs'>): boolean {
  const newest = new Map<string | null, SyncRun['status']>()
  for (const run of status.runs) {
    if (run.status !== 'running' && !newest.has(run.dialer_id)) newest.set(run.dialer_id, run.status)
  }
  return [...newest.values()].includes('failed')
}

/** Which dialers' figures here are not the whole story, one line each. */
export function dialerGaps(dialers: readonly DialerCoverage[], range: DateRange): string[] {
  return dialers.flatMap(({ name, history_from, failed_days, last_synced_at, data_complete }) => {
    const lines: string[] = []
    if (!data_complete) {
      const missing =
        failed_days.length === 0
          ? 'some days are not in yet'
          : failed_days.length === 1
            ? `${formatDay(failed_days[0])} could not be read`
            : `${failed_days.length} days could not be read`
      const last = last_synced_at ? `Last synced ${formatInstant(last_synced_at)}.` : 'Never synced.'
      lines.push(`${name}: ${missing}. ${last}`)
    }
    if (history_from > range.start) lines.push(`${name}'s figures start ${formatDay(history_from)}.`)
    return lines
  })
}

// Following a sync. The server runs it in the background, each dialer by itself,
// and saves each day as it finishes. A long range is done 30 days at a time, so
// one request is several runs, all carrying the request they belong to. How far
// each dialer has got is read from those runs and the days they reach.

const MANUAL_SYNC = 'sync_vicidial_stats_range'
const MINUTE = 60 * 1000
/** A queued sync tries every minute, so one still not started this long after its turn came isn't coming. */
const NEVER_STARTED_AFTER = 7 * MINUTE
/** The server stops a run at two hours; one still "running" later was cut off. */
const CUT_OFF_AFTER = 135 * MINUTE

/** A sync to follow: its dates, when we began, and for each dialer the last request that was over by then. */
export type SyncWatch = { range: DateRange; since: number; dialers: Record<string, string | null> }

export type SyncProgress =
  | { state: 'starting' | 'waiting' | 'done' | 'partial' | 'failed' | 'lost' }
  | { state: 'running'; done: number; total: number; secondsLeft: number | null }

/** Each dialer's progress, by its id. */
export type DialersProgress = Record<string, SyncProgress>

type SyncRequest = NonNullable<SyncRun['request']>
/** A run Sync now asked for. */
type AskedRun = SyncRun & { dialer_id: string; request: SyncRequest }

const cutOff = (run: SyncRun, now: number) => now - Date.parse(run.started_at) > CUT_OFF_AFTER

const isAsked = (run: SyncRun): run is AskedRun =>
  run.function === MANUAL_SYNC && run.request !== null && run.dialer_id !== null

/** The newest request for exactly these dates on one dialer, as its runs. The API lists newest first. */
function newestRequest(status: SyncStatus, dialerId: string, range: DateRange): AskedRun[] {
  const asked = status.runs
    .filter(isAsked)
    .filter(
      (run) =>
        run.dialer_id === dialerId && run.request.start === range.start && run.request.end === range.end
    )
  return asked.filter((run) => run.request.id === asked[0].request.id)
}

/** When one dialer last had a sync going, which is `now` while it has. Others wait for it, however long. */
function lastBusy(status: SyncStatus, dialerId: string, now: number): number {
  const runs = status.runs.filter(
    (run) => run.dialer_id === dialerId && !(run.status === 'running' && cutOff(run, now))
  )
  return Math.max(
    0,
    ...runs.map((run) => (run.status === 'running' ? now : Date.parse(run.finished_at ?? run.started_at)))
  )
}

/** How a request's runs say it ended, or null while there is more to come. */
function ended(runs: AskedRun[], busyAt: number, now: number): 'done' | 'partial' | 'failed' | 'lost' | null {
  const [newest] = runs
  if (newest.status === 'running') return cutOff(newest, now) ? 'lost' : null
  // A failed piece ends the request: the server doesn't go on to the earlier days.
  if (newest.status === 'failed') return runs.length === 1 ? 'failed' : 'partial'
  // Newest days first, so the piece that begins on the first day is the last one.
  if (newest.window_start > newest.request.start) {
    return now - busyAt > NEVER_STARTED_AFTER ? 'lost' : null
  }
  return runs.every((run) => run.status === 'ok') ? 'done' : 'partial'
}

/**
 * Queues a sync and says how to follow it. The runs are read first, so the new
 * request is told from the last by its id and never by this browser's clock. One
 * already going (somebody else asked for the same dates) is simply followed.
 */
export async function startSync(range: DateRange, dialerId: string | null, token: string): Promise<SyncWatch> {
  const before = await fetchSyncRuns(range, token)
  const since = Date.now()
  const { jobs } = await triggerSync(range, dialerId, token)
  const dialers: SyncWatch['dialers'] = {}
  for (const job of jobs) {
    const runs = newestRequest(before, job.dialer_id, range)
    const over = runs.length > 0 && ended(runs, lastBusy(before, job.dialer_id, since), since)
    dialers[job.dialer_id] = over ? runs[0].request.id : null
  }
  return { range, since, dialers }
}

/** A Sync now already going that overlaps these dates, to pick up on opening the page. */
export function runningSync(status: SyncStatus, range: DateRange, now: number): SyncWatch | null {
  const going = status.runs
    .filter(isAsked)
    .filter((run) => run.status === 'running' && !cutOff(run, now))
    .find(({ request }) => request.start <= range.end && request.end >= range.start)
  if (!going) return null
  const { id, start, end } = going.request
  const dialers: SyncWatch['dialers'] = {}
  for (const run of status.runs.filter(isAsked)) if (run.request.id === id) dialers[run.dialer_id] = null
  return { range: { start, end }, since: now, dialers }
}

function dialerProgress(status: SyncStatus, watch: SyncWatch, dialerId: string, now: number): SyncProgress {
  const runs = newestRequest(status, dialerId, watch.range)
  const busyAt = lastBusy(status, dialerId, now)
  if (runs.length === 0 || runs[0].request.id === watch.dialers[dialerId]) {
    if (now - Math.max(watch.since, busyAt) > NEVER_STARTED_AFTER) return { state: 'lost' }
    return { state: busyAt === now ? 'waiting' : 'starting' }
  }
  const outcome = ended(runs, busyAt, now)
  if (outcome) return { state: outcome }

  const asked = Date.parse(runs[0].request.requested_at)
  const began = Math.min(...runs.map((run) => Date.parse(run.started_at)))
  const turns = status.days
    .filter(
      (day) =>
        day.dialer_id === dialerId &&
        day.stat_date >= watch.range.start &&
        day.stat_date <= watch.range.end
    )
    .map((day) => Date.parse(day.last_attempt_at))
    .filter((at) => at >= asked)
  const total = rangeDays(watch.range)
  // A day's time is when its turn came, so the latest of N days marks N - 1 finished ones.
  const perDay = turns.length > 1 ? (Math.max(...turns) - began) / (turns.length - 1) : null
  return {
    state: 'running',
    done: turns.length,
    total,
    secondsLeft:
      perDay === null || perDay <= 0 ? null : Math.round((perDay * (total - turns.length)) / 1000),
  }
}

/** How far a followed sync has got on each dialer. `status` must cover the sync's own dates. */
export function syncProgress(status: SyncStatus, watch: SyncWatch, now: number): DialersProgress {
  return Object.fromEntries(
    Object.keys(watch.dialers).map((id) => [id, dialerProgress(status, watch, id, now)])
  )
}

export function stillSyncing(progress: DialersProgress): boolean {
  return Object.values(progress).some(({ state }) => ['starting', 'waiting', 'running'].includes(state))
}

/** Days finished across every dialer, to know when there is something new to show. */
export function daysDone(progress: DialersProgress): number {
  return Object.values(progress).reduce(
    (sum, each) => sum + (each.state === 'running' ? each.done : each.state === 'done' ? MAX_RANGE_DAYS : 0),
    0
  )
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
  if (err.status === 404 && err.code === 'dialer.not_found') {
    return { kind: 'invalid', message: 'That dialer is not here any more. Choose another one.' }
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
