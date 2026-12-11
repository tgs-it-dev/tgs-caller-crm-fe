import { rest } from 'msw'
import type { Role } from '../lib/auth'
import { EAST, MOCK_DIALERS, SOUTH, mockLink, type MockDialerPerson } from './dialers'
import {
  MAX_RANGE_DAYS,
  dialerToday,
  rangeDays,
  type CloserRow,
  type ConversionReport,
  type DialerAgent,
  type DispositionRow,
  type Granularity,
  type StatsMeta,
  type SyncStatus,
} from '../lib/vicidialStats'

// Mock of `/admin/vicidial/stats/*`, over the same mock users and teams, with
// the awkward cases the real data will have: zero-call rows (null rates),
// partial days, a failed day (502), an unmapped dialer user, calls no agent
// took, more than eight statuses and a closer on another team's in-group.
// Status codes are the test dialer's own. No customer data.
//
// The dialers are mocks/dialers.ts's: East and West bring calls in, and South has
// been out of reach for hours, so it is always the one that is behind.
//
// Two states need a switch, kept in this browser's localStorage under
// `mock_vicidial`: "unconfigured" (every route 503) and "sync_off" (sync
// disabled, so Sync now answers 409). Sync now runs for real time here: a day
// every second or so, at most 20 seconds in all, and a little longer on West.

type Actor = { id: string; roles: Role[]; team_id: string | null }
type Team = { id: string; name: string }

export type VicidialMockContext = {
  actor: (authorization: string | null) => Actor | undefined
  people: () => MockDialerPerson[]
  teams: () => Team[]
}

const SALE = ['SALE', 'PSALE']
const FRONTER = ['XFER', 'RAXFER']
// More than eight, so the table folds some into Other.
const CAMPAIGN_STATUSES = ['XFER', 'NA', 'N', 'NI', 'DROP', 'CALLBK', 'RAXFER', 'B', 'AA', 'AB', 'DNC', 'SALE']
const CLOSER_INGROUP = 'sales'
const UNMAPPED_ID = '1009'
const BACKFILL_DAYS = 90

function mode(): string {
  try {
    return window.localStorage.getItem('mock_vicidial') ?? ''
  } catch {
    return ''
  }
}

function body(detail: string, code: string) {
  return { detail, code }
}

function shift(day: string, by: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + by)
  return date.toISOString().slice(0, 10)
}

function days(start: string, end: string): string[] {
  const out: string[] = []
  for (let day = start; day <= end; day = shift(day, 1)) out.push(day)
  return out
}

/** The same small number for the same inputs, so figures don't change on reload. */
function seed(...parts: string[]): number {
  let hash = 2166136261
  for (const char of parts.join('|')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return Math.abs(hash)
}

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()

// Day states. Sundays have no calls; the 4th, 13th, 22nd and 31st are partial;
// the 3rd of last month failed and never synced; past the backfill nothing is.
function dayState(day: string, today: string): 'ok' | 'partial' | 'failed' | 'none' {
  if (day < shift(today, -BACKFILL_DAYS)) return 'none'
  const lastMonthThird = `${shift(`${today.slice(0, 8)}01`, -1).slice(0, 8)}03`
  if (day === lastMonthThird) return 'failed'
  if (Number(day.slice(8)) % 9 === 4) return 'partial'
  return 'ok'
}

type DayRow = { day: string; agent: string; group: string; kind: 'campaign' | 'ingroup'; statuses: Record<string, number> }

/** What the sync would have stored for one day: per agent, per group, per status. */
function storedDay(day: string, dialerUsers: { id: string; fronter: boolean; closer: boolean }[]): DayRow[] {
  if (weekday(day) === 0) return []
  const rows: DayRow[] = []
  for (const user of dialerUsers) {
    if (user.fronter) {
      const calls = 18 + (seed(day, user.id) % 24)
      const statuses: Record<string, number> = {}
      CAMPAIGN_STATUSES.forEach((status, index) => {
        const share = (seed(day, user.id, status) % 7) + (index < 3 ? 6 : 0)
        statuses[status] = Math.floor((calls * share) / 40)
      })
      rows.push({ day, agent: user.id, group: user.id === '1002' ? '1002' : '1001', kind: 'campaign', statuses })
    }
    if (user.closer) {
      const handled = 3 + (seed(day, user.id, 'in') % 6)
      const sales = Math.min(handled, seed(day, user.id, 'sale') % 4)
      rows.push({
        day,
        agent: user.id,
        group: CLOSER_INGROUP,
        kind: 'ingroup',
        statuses: { SALE: sales, CALLBK: Math.max(0, handled - sales - 1), NI: handled - sales - Math.max(0, handled - sales - 1) },
      })
    }
  }
  // Calls no agent took, on the outbound campaign.
  rows.push({ day, agent: '', group: '1001', kind: 'campaign', statuses: { NA: 9 + (seed(day) % 6), DROP: seed(day, 'd') % 5, AA: 1 } })
  return rows
}

function bucketOf(day: string, granularity: Granularity, start: string, end: string): [string, string] {
  if (granularity === 'day') return [day, day]
  if (granularity === 'week') {
    const monday = shift(day, -((weekday(day) + 6) % 7))
    const sunday = shift(monday, 6)
    return [monday < start ? start : monday, sunday > end ? end : sunday]
  }
  const first = `${day.slice(0, 8)}01`
  const last = shift(`${shift(first, 32).slice(0, 8)}01`, -1)
  return [first < start ? start : first, last > end ? end : last]
}

const total = (statuses: Record<string, number>) => Object.values(statuses).reduce((a, b) => a + b, 0)
const pick = (statuses: Record<string, number>, codes: string[]) =>
  codes.reduce((sum, code) => sum + (statuses[code] ?? 0), 0)
const rate = (numerator: number, denominator: number) => (denominator === 0 ? null : numerator / denominator)

type Refused = { ok: false; status: number; body: { detail: string; code: string } }
type Scope = { ok: true; superAdmin: boolean; teamId: string | null }
type Ready = Scope & { start: string; end: string; granularity: Granularity; today: string }

const refuse = (status: number, detail: string, code: string): Refused => ({ ok: false, status, body: body(detail, code) })

export function vicidialStatsHandlers(ctx: VicidialMockContext) {
  // The last Sync now asked for, which the sync-runs answer plays out.
  let job: { id: string; start: string; end: string; began: number; takes: number; dialers: string[] } | null = null

  /** The caller, refused as the API refuses, or the scope they may read. */
  function gate(authorization: string | null, url: URL, needSync = false): Refused | Scope {
    const actor = ctx.actor(authorization)
    if (!actor) return refuse(401, 'Could not validate credentials', 'auth.not_authenticated')
    const superAdmin = actor.roles.includes('super_admin')
    const viewer = superAdmin || actor.roles.includes('administrator')
    if (!viewer || (needSync && !superAdmin)) return refuse(403, 'Insufficient permission', 'auth.forbidden')
    if (mode() === 'unconfigured') {
      return refuse(503, 'VICIdial statistics are not configured', 'stats.vicidial.unconfigured')
    }
    const asked = url.searchParams.get('team_id')
    if (!superAdmin && asked && asked !== actor.team_id) {
      return refuse(403, 'you can only see your own team', 'team.forbidden')
    }
    return { ok: true, superAdmin, teamId: superAdmin ? asked : (actor.team_id ?? 'no-team') }
  }

  function readRange(url: URL): Refused | { ok: true; start: string; end: string; granularity: Granularity; today: string } {
    const start = url.searchParams.get('start') ?? ''
    const end = url.searchParams.get('end') ?? ''
    const today = dialerToday()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
      return refuse(422, 'start and end are required dates', 'validation_error')
    }
    if (start > end || end > today) {
      return refuse(422, 'start must not be after end, and end not after today', 'stats.vicidial.invalid_range')
    }
    if (rangeDays({ start, end }) > MAX_RANGE_DAYS) {
      return refuse(422, `at most ${MAX_RANGE_DAYS} days`, 'stats.vicidial.range_too_large')
    }
    const asked = url.searchParams.get('granularity')
    const granularity: Granularity = asked === 'week' || asked === 'month' ? asked : 'day'
    const failed = days(start, end).filter((day) => dayState(day, today) === 'failed')
    if (failed.length > 0) {
      return refuse(502, `The sync for ${failed.join(', ')} failed and has not succeeded since.`, 'stats.vicidial.sync_failed')
    }
    return { ok: true, start, end, granularity, today }
  }

  /** The day rows a request may see, each with the agent it belongs to. */
  function visible(url: URL, scope: { superAdmin: boolean; teamId: string | null }, start: string, end: string) {
    const people = ctx.people()
    const linked = new Map(
      people.filter((p) => p.vicidial_user_id).map((p) => [p.vicidial_user_id as string, p])
    )
    const teamName = new Map(ctx.teams().map((team) => [team.id, team.name]))
    const dialerUsers = [
      ...[...linked.entries()].map(([id, person]) => ({
        id,
        fronter: !['1003', '1004', '1005'].includes(id),
        closer: ['1003', '1004', '1006'].includes(id),
        person,
      })),
      { id: UNMAPPED_ID, fronter: true, closer: false, person: undefined },
    ]
    const includeUnmapped = scope.superAdmin && url.searchParams.get('include_unmapped') === 'true'
    const userId = url.searchParams.get('user_id')
    const dialerId = url.searchParams.get('dialer_id')
    const dialerOf = (id: string): string => {
      const person = linked.get(id)
      return (person && mockLink(person)?.dialer_id) ?? EAST
    }
    const agentOf = (id: string): DialerAgent => {
      const person = linked.get(id)
      return {
        dialer_id: dialerOf(id),
        dialer_name: MOCK_DIALERS.find((dialer) => dialer.id === dialerOf(id))?.name ?? null,
        vicidial_user_id: id,
        user_id: person?.id ?? null,
        name: person?.name ?? null,
        team_id: person?.team_id ?? null,
        team_name: person?.team_id ? (teamName.get(person.team_id) ?? null) : null,
        active: person ? person.active : null,
      }
    }
    const allowed = (id: string) => {
      const person = linked.get(id)
      if (dialerId && dialerOf(id) !== dialerId) return false
      if (!person) return includeUnmapped && !userId
      if (userId && person.id !== userId) return false
      if (scope.teamId && person.team_id !== scope.teamId) return false
      return true
    }
    const rows = days(start, end)
      .flatMap((day) => storedDay(day, dialerUsers))
      .filter((row) => allowed(row.agent))
    // The inactive closer took no calls in the range: a row of zeros, so its rate is null.
    const idle = [...linked.entries()].find(([, person]) => !person.active)
    return { rows, agentOf, idle: idle && allowed(idle[0]) ? idle[0] : null }
  }

  function meta(url: URL, start: string, end: string, granularity: Granularity, today: string): StatsMeta {
    const asked = url.searchParams.get('dialer_id')
    const complete = days(start, end).every((day) => dayState(day, today) === 'ok')
    const dialers = MOCK_DIALERS.filter(({ id, active }) => (asked ? id === asked : active)).map((dialer) => ({
      id: dialer.id,
      name: dialer.name,
      data_complete: complete && dialer.id !== SOUTH,
      last_synced_at:
        dialer.id === SOUTH ? new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString() : new Date().toISOString(),
      failed_days: [],
      history_from: dialer.history_from,
    }))
    return {
      start,
      end,
      granularity,
      stat_date_basis: 'dialer_server_tz',
      source: 'vicidial_api',
      data_complete: dialers.every((dialer) => dialer.data_complete),
      dialers,
      last_synced_at: new Date(Math.floor(Date.now() / 900_000) * 900_000).toISOString(),
    }
  }

  function page<T>(items: T[], url: URL) {
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 50) || 50, 1), 200)
    const offset = Math.max(Number(url.searchParams.get('offset') ?? 0) || 0, 0)
    return { items: items.slice(offset, offset + limit), total: items.length, limit, offset }
  }

  function userOutOfScope(url: URL, teamId: string | null) {
    const userId = url.searchParams.get('user_id')
    if (!userId) return false
    const person = ctx.people().find((p) => p.id === userId)
    return !person || (teamId !== null && person.team_id !== teamId)
  }

  function prep(req: { headers: Headers; url: URL }): Refused | Ready {
    const scope = gate(req.headers.get('authorization'), req.url)
    if (!scope.ok) return scope
    if (userOutOfScope(req.url, scope.teamId)) return refuse(404, 'user not found', 'user.not_found')
    const range = readRange(req.url)
    if (!range.ok) return range
    return { ...scope, start: range.start, end: range.end, granularity: range.granularity, today: range.today }
  }

  return [
    rest.get('/admin/vicidial/stats/dispositions', (req, res, ctx2) => {
      const ready = prep(req)
      if (!ready.ok) return res(ctx2.status(ready.status), ctx2.json(ready.body))
      const { superAdmin, teamId, start, end, granularity, today } = ready
      const { rows, agentOf, idle } = visible(req.url, { superAdmin, teamId }, start, end)
      const buckets = new Map<string, DispositionRow>()
      const add = (agent: string, day: string, statuses: Record<string, number>) => {
        const [bucketStart, bucketEnd] = bucketOf(day, granularity, start, end)
        const key = `${bucketStart}:${agent}`
        const row =
          buckets.get(key) ??
          ({
            bucket_start: bucketStart,
            bucket_end: bucketEnd,
            agent: agentOf(agent),
            calls: 0,
            statuses: {},
            sales: 0,
            conversion_rate: null,
            data_complete: true,
          } as DispositionRow)
        for (const [status, n] of Object.entries(statuses)) row.statuses[status] = (row.statuses[status] ?? 0) + n
        if (dayState(day, today) !== 'ok') row.data_complete = false
        buckets.set(key, row)
      }
      rows.forEach((row) => add(row.agent, row.day, row.statuses))
      if (idle) days(start, end).forEach((day) => add(idle, day, {}))
      const items = [...buckets.values()]
        .map((row) => {
          const calls = total(row.statuses)
          const sales = pick(row.statuses, SALE)
          return { ...row, calls, sales, conversion_rate: rate(sales, calls) }
        })
        .sort(
          (a, b) =>
            a.bucket_start.localeCompare(b.bucket_start) ||
            (a.agent.name === null ? 1 : 0) - (b.agent.name === null ? 1 : 0) ||
            (a.agent.name ?? '').localeCompare(b.agent.name ?? '') ||
            a.agent.vicidial_user_id.localeCompare(b.agent.vicidial_user_id)
        )
      const counts = new Map<string, number>()
      items.forEach((row) => Object.entries(row.statuses).forEach(([s, n]) => counts.set(s, (counts.get(s) ?? 0) + n)))
      const statuses = [...counts.entries()]
        .map(([status, call_count]) => ({ status, call_count }))
        .sort((a, b) => b.call_count - a.call_count || a.status.localeCompare(b.status))
      return res(
        ctx2.status(200),
        ctx2.json({ meta: meta(req.url, start, end, granularity, today), sale_statuses: SALE, statuses, ...page(items, req.url) })
      )
    }),

    rest.get('/admin/vicidial/stats/closers', (req, res, ctx2) => {
      if (req.url.searchParams.get('denominator') === 'all') {
        return res(ctx2.status(422), ctx2.json(body('calls offered need the dialer database', 'stats.vicidial.denominator_unavailable')))
      }
      const ready = prep(req)
      if (!ready.ok) return res(ctx2.status(ready.status), ctx2.json(ready.body))
      const { superAdmin, teamId, start, end, granularity, today } = ready
      const { rows, agentOf } = visible(req.url, { superAdmin, teamId }, start, end)
      const buckets = new Map<string, CloserRow>()
      rows
        .filter((row) => row.kind === 'ingroup')
        .forEach((row) => {
          const [bucketStart, bucketEnd] = bucketOf(row.day, granularity, start, end)
          const key = `${bucketStart}:${row.agent}:${row.group}`
          const current =
            buckets.get(key) ??
            ({
              bucket_start: bucketStart,
              bucket_end: bucketEnd,
              agent: agentOf(row.agent),
              dialer_id: agentOf(row.agent).dialer_id,
              dialer_name: agentOf(row.agent).dialer_name,
              ingroup_id: row.group,
              calls_offered: null,
              calls_handled: 0,
              transfers_in: 0,
              transfers_in_estimated: true,
              sales: 0,
              success_rate: null,
              data_complete: true,
            } as CloserRow)
          const handled = total(row.statuses)
          current.calls_handled += handled
          // Direct inbound: one call on most days, came in on a phone number.
          current.transfers_in += Math.max(0, handled - (seed(row.day, row.agent, 'did') % 2))
          current.sales += pick(row.statuses, SALE)
          if (dayState(row.day, today) !== 'ok') current.data_complete = false
          buckets.set(key, current)
        })
      const items = [...buckets.values()]
        .map((row) => ({ ...row, success_rate: rate(row.sales, row.calls_handled) }))
        .sort(
          (a, b) =>
            a.bucket_start.localeCompare(b.bucket_start) ||
            b.sales - a.sales ||
            (a.agent.name ?? '').localeCompare(b.agent.name ?? '')
        )
      return res(
        ctx2.status(200),
        ctx2.json({ meta: meta(req.url, start, end, granularity, today), denominator: 'handled', ...page(items, req.url) })
      )
    }),

    rest.get('/admin/vicidial/stats/conversion', (req, res, ctx2) => {
      const scope = req.url.searchParams.get('scope')
      if (scope !== 'fronter' && scope !== 'closer') {
        return res(ctx2.status(422), ctx2.json(body('scope must be fronter or closer', 'validation_error')))
      }
      const ready = prep(req)
      if (!ready.ok) return res(ctx2.status(ready.status), ctx2.json(ready.body))
      const { superAdmin, teamId, start, end, granularity, today } = ready
      const { rows, agentOf } = visible(req.url, { superAdmin, teamId }, start, end)
      const closer = scope === 'closer'
      const counted = closer ? SALE : FRONTER
      const relevant = rows.filter((row) => row.kind === (closer ? 'ingroup' : 'campaign') && row.agent !== '')
      const figure = (list: typeof relevant) => {
        const numerator = list.reduce((sum, row) => sum + pick(row.statuses, counted), 0)
        const denominator = list.reduce((sum, row) => sum + total(row.statuses), 0)
        return { numerator, denominator, rate: rate(numerator, denominator) }
      }
      const byBucket = new Map<string, typeof relevant>()
      relevant.forEach((row) => {
        const key = bucketOf(row.day, granularity, start, end).join(':')
        byBucket.set(key, [...(byBucket.get(key) ?? []), row])
      })
      const byTeam = new Map<string, typeof relevant>()
      relevant.forEach((row) => {
        const team = agentOf(row.agent).team_id
        if (team) byTeam.set(team, [...(byTeam.get(team) ?? []), row])
      })
      const teamName = new Map(ctx.teams().map((team) => [team.id, team.name]))
      const report: ConversionReport = {
        meta: meta(req.url, start, end, granularity, today),
        scope,
        statuses_counted: counted,
        overall: {
          ...figure(relevant),
          transfers_in: closer
            ? relevant.reduce((sum, row) => sum + Math.max(0, total(row.statuses) - (seed(row.day, row.agent, 'did') % 2)), 0)
            : null,
        },
        by_bucket: [...byBucket.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, list]) => {
            const [bucket_start, bucket_end] = key.split(':')
            return { bucket_start, bucket_end, ...figure(list) }
          }),
        by_team: [...byTeam.entries()]
          .map(([team_id, list]) => ({ team_id, team_name: teamName.get(team_id) ?? 'Team', ...figure(list) }))
          .sort((a, b) => a.team_name.localeCompare(b.team_name)),
      }
      return res(ctx2.status(200), ctx2.json(report))
    }),

    rest.get('/admin/vicidial/stats/agents', (req, res, ctx2) => {
      const ready = prep(req)
      if (!ready.ok) return res(ctx2.status(ready.status), ctx2.json(ready.body))
      const { start, end, granularity, today } = ready
      return res(ctx2.status(200), ctx2.json({ meta: meta(req.url, start, end, granularity, today), ...page([], req.url) }))
    }),

    rest.get('/admin/vicidial/stats/sync-runs', (req, res, ctx2) => {
      const gated = gate(req.headers.get('authorization'), req.url)
      if (!gated.ok) return res(ctx2.status(gated.status), ctx2.json(gated.body))
      const today = dialerToday()
      const end = req.url.searchParams.get('end') ?? today
      const start = req.url.searchParams.get('start') ?? shift(end, -13)
      // On the quarter hour, as the real one is, so it only changes when a sync happens.
      const quarter = 15 * 60 * 1000
      const scheduled = Math.floor(Date.now() / quarter) * quarter
      const asked = job ? days(job.start, job.end) : []
      // West is the slower of the two.
      const takesOn = (dialer: string) => (job ? job.takes * (dialer === EAST ? 1 : 1.4) : 0)
      const overOn = (dialer: string) => job !== null && Date.now() >= job.began + takesOn(dialer)
      const allOver = job !== null && job.dialers.every(overOn)
      const finished = new Date(
        job && allOver ? Math.max(scheduled, job.began + Math.max(...job.dialers.map(takesOn))) : scheduled
      ).toISOString()
      const turnOf = (dialer: string, day: string): string => {
        const at = asked.indexOf(day)
        const mine = job?.dialers.includes(dialer) ? takesOn(dialer) : 0
        const reached = job && mine ? Math.ceil(((Date.now() - job.began) / mine) * asked.length) : 0
        return job && mine && at >= 0 && at < reached
          ? new Date(job.began + (mine / asked.length) * at).toISOString()
          : new Date(scheduled).toISOString()
      }
      const status: SyncStatus = {
        sync_enabled: mode() !== 'sync_off',
        last_synced_at: finished,
        failed_runs_24h: 1,
        days: MOCK_DIALERS.flatMap((dialer) =>
          days(start, end)
            .map((day) => ({ day, state: dayState(day, today) }))
            .filter(({ state }) => state !== 'none')
            .map(({ day, state }) => ({
              dialer_id: dialer.id,
              stat_date: day,
              status: state as 'ok' | 'partial' | 'failed',
              attempts: state === 'ok' ? 1 : 3,
              error_code: state === 'failed' ? 'stats.vicidial.sync_failed' : null,
              last_attempt_at: turnOf(dialer.id, day),
              last_success_at: state === 'failed' ? null : turnOf(dialer.id, day),
            }))
        ),
        runs: [
          // It takes a moment to start, as a queued job does.
          ...(job && Date.now() >= job.began
            ? job.dialers.map((dialer) => {
                const { id, start: from, end: to, began } = job!
                const over = overOn(dialer)
                return {
                  id: `${id}:${dialer}`,
                  dialer_id: dialer,
                  request: { id, start: from, end: to, requested_at: new Date(began - 1500).toISOString() },
                  function: 'sync_vicidial_stats_range',
                  window_start: from,
                  window_end: to,
                  status:
                    dialer === SOUTH
                      ? ('failed' as const)
                      : !over
                        ? ('running' as const)
                        : asked.every((day) => dayState(day, today) === 'ok')
                          ? ('ok' as const)
                          : ('partial' as const),
                  rows_written: over ? 42 : 0,
                  error_code: dialer === SOUTH ? 'stats.vicidial.transport_error' : null,
                  dialer_version: '2.14-205',
                  started_at: new Date(began).toISOString(),
                  finished_at: over ? new Date(began + takesOn(dialer)).toISOString() : null,
                }
              })
            : []),
          {
            id: 'run-2',
            dialer_id: EAST,
            request: null,
            function: 'sync_vicidial_stats',
            window_start: shift(today, -2),
            window_end: today,
            status: 'ok',
            rows_written: 42,
            error_code: null,
            dialer_version: '2.14-205',
            started_at: new Date(scheduled - 60 * 1000).toISOString(),
            finished_at: new Date(scheduled).toISOString(),
          },
          {
            id: 'run-1',
            dialer_id: SOUTH,
            request: null,
            function: 'sync_vicidial_stats',
            window_start: shift(today, -2),
            window_end: today,
            status: 'failed',
            rows_written: 0,
            error_code: 'stats.vicidial.sync_failed',
            dialer_version: null,
            started_at: new Date(Date.now() - 23 * 60 * 1000).toISOString(),
            finished_at: new Date(Date.now() - 22 * 60 * 1000).toISOString(),
          },
        ],
        total: 2,
        limit: 20,
        offset: 0,
      }
      return res(ctx2.status(200), ctx2.json(status))
    }),

    rest.post('/admin/vicidial/stats/sync', async (req, res, ctx2) => {
      const gated = gate(req.headers.get('authorization'), req.url, true)
      if (!gated.ok) return res(ctx2.status(gated.status), ctx2.json(gated.body))
      if (mode() === 'sync_off') {
        return res(ctx2.status(409), ctx2.json(body('syncing is switched off', 'stats.vicidial.sync_disabled')))
      }
      const { start, end, dialer_id } = (await req.json()) as { start?: string; end?: string; dialer_id?: string }
      if (!start || !end || start > end || end > dialerToday()) {
        return res(ctx2.status(422), ctx2.json(body('start must not be after end, and end not after today', 'stats.vicidial.invalid_range')))
      }
      if (rangeDays({ start, end }) > MAX_RANGE_DAYS) {
        return res(ctx2.status(422), ctx2.json(body(`at most ${MAX_RANGE_DAYS} days`, 'stats.vicidial.range_too_large')))
      }
      const began = Date.now() + 1500
      const dialers = MOCK_DIALERS.filter(({ id, active }) => (dialer_id ? id === dialer_id : active)).map(({ id }) => id)
      const id = `asked-${began}`
      job = { id, start, end, began, takes: Math.min(20_000, rangeDays({ start, end }) * 1000), dialers }
      return res(
        ctx2.status(202),
        ctx2.json({
          request_id: id,
          requested_at: new Date().toISOString(),
          start,
          end,
          jobs: dialers.map((dialer) => ({ dialer_id: dialer, job_id: `vicidial-sync:${dialer}:${start}:${end}` })),
        })
      )
    }),
  ]
}
