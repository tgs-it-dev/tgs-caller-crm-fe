import { describe, expect, it } from 'vitest'
import { AuthError } from '@/lib/auth'
import {
  callResults,
  lastSyncFailed,
  problemOf,
  rangeProblem,
  readFilters,
  runningSync,
  statsQuery,
  syncProgress,
  type SyncRun,
  type SyncStatus,
} from '@/lib/vicidialStats'

const NOW = new Date('2026-12-10T15:00:00Z')

describe('the filters in the URL', () => {
  it('reads every value it can trust and falls back on the rest', () => {
    const filters = readFilters(
      new URLSearchParams(
        'view=closers&start=2026-11-01&end=2026-11-30&granularity=week&dialer=d-1&team_id=t-1&agent_id=u-9&page=2'
      ),
      NOW
    )
    expect(filters).toEqual({
      view: 'closers',
      start: '2026-11-01',
      end: '2026-11-30',
      granularity: 'week',
      dialerId: 'd-1',
      teamId: 't-1',
      agentId: 'u-9',
      page: 2,
    })

    const junk = readFilters(
      new URLSearchParams('view=conversion&start=2026-02-30&end=nope&granularity=year&team_id=a%20b&agent_id=../x&page=-3'),
      NOW
    )
    expect(junk).toEqual({
      view: 'agents',
      start: '2026-12-01',
      end: '2026-12-10',
      granularity: 'range',
      dialerId: null,
      teamId: null,
      agentId: null,
      page: 0,
    })
  })

  it('builds the query each read sends', () => {
    const base = readFilters(new URLSearchParams('start=2026-11-16&end=2026-11-18'), NOW)
    expect(statsQuery(base).toString()).toBe('start=2026-11-16&end=2026-11-18&granularity=range')
    const narrowed = { ...base, dialerId: 'd-1', teamId: 't-1', agentId: 'u-9' }
    expect(statsQuery(narrowed, { limit: '50' }).toString()).toBe(
      'start=2026-11-16&end=2026-11-18&granularity=range&limit=50&dialer_id=d-1&team_id=t-1&user_id=u-9'
    )
  })

  it('refuses a range the API would refuse, before asking it', () => {
    const today = '2026-12-10'
    expect(rangeProblem({ start: '2026-11-01', end: '2026-11-30' }, today)).toBeNull()
    expect(rangeProblem({ start: '2026-11-30', end: '2026-11-01' }, today)).toMatch(/after the end/)
    expect(rangeProblem({ start: '2026-12-01', end: '2026-12-11' }, today)).toMatch(/after today/)
    // 366 days counting both ends is the most the API takes.
    expect(rangeProblem({ start: '2025-12-10', end: '2026-12-10' }, today)).toBeNull()
    expect(rangeProblem({ start: '2025-12-09', end: '2026-12-10' }, today)).toMatch(/366/)
  })
})

describe('how calls ended', () => {
  it('puts a name to each code, most calls first, and leaves one it does not know as it is', () => {
    const report = { sale_statuses: ['SALE', 'SOLD'], transfer_statuses: ['XFER', 'RAXFER'] }
    expect(callResults({ statuses: { DNQ: 1, B: 2, RAXFER: 5, SOLD: 3 } }, report)).toEqual([
      { code: 'RAXFER', name: 'Transferred', count: 5 },
      { code: 'SOLD', name: 'Sale', count: 3 },
      { code: 'B', name: 'Busy', count: 2 },
      { code: 'DNQ', name: null, count: 1 },
    ])
  })
})

describe('the last sync', () => {
  it('has failed only if a dialer\'s newest finished one did', () => {
    const runs = (...list: [string, SyncRun['status']][]) => ({
      runs: list.map(([dialer_id, status]) => ({ dialer_id, status }) as SyncRun),
    })
    expect(lastSyncFailed(runs(['east', 'running'], ['east', 'ok'], ['east', 'failed']))).toBe(false)
    expect(lastSyncFailed(runs(['east', 'ok'], ['west', 'failed'], ['west', 'ok']))).toBe(true)
  })
})

describe('a failed read', () => {
  it('maps to the state the page draws', () => {
    const fail = (status: number, code: string) => new AuthError('detail', status, code)
    expect(problemOf(fail(403, 'auth.forbidden')).kind).toBe('forbidden')
    expect(problemOf(fail(503, 'stats.vicidial.unconfigured')).kind).toBe('unconfigured')
    expect(problemOf(fail(502, 'stats.vicidial.sync_failed'))).toEqual({ kind: 'sync_failed', message: 'detail' })
    expect(problemOf(fail(422, 'stats.vicidial.range_too_large'))).toEqual({ kind: 'invalid', message: 'detail' })
    expect(problemOf(fail(401, 'auth.not_authenticated')).kind).toBe('session')
    expect(problemOf(fail(404, 'user.not_found')).kind).toBe('invalid')
    expect(problemOf(new Error('network')).kind).toBe('other')
  })
})

describe('following a sync', () => {
  const range = { start: '2026-11-16', end: '2026-11-19' }
  const T0 = Date.parse('2026-12-10T15:00:00Z')
  const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString()
  // One request's whole range unless `over` says otherwise; its id is the run's.
  const run = (id: string, status: SyncRun['status'], over: Partial<SyncRun> = {}): SyncRun => ({
    id,
    dialer_id: 'east',
    request: { id, ...range, requested_at: at(0) },
    function: 'sync_vicidial_stats_range',
    window_start: range.start,
    window_end: range.end,
    status,
    rows_written: 0,
    error_code: null,
    dialer_version: null,
    started_at: at(0),
    finished_at: null,
    ...over,
  })
  // Days whose turn came `seconds` after the start; a negative one is from an earlier sync.
  const status = (runs: SyncRun[], turns: number[] = []): SyncStatus => ({
    sync_enabled: true,
    last_synced_at: null,
    failed_runs_24h: 0,
    days: turns.map((seconds, index) => ({
      dialer_id: 'east',
      stat_date: `2026-11-${16 + index}`,
      status: 'ok',
      attempts: 1,
      error_code: null,
      last_attempt_at: at(seconds),
      last_success_at: at(seconds),
    })),
    runs,
    total: runs.length,
    limit: 20,
    offset: 0,
  })
  const watch = { range, since: T0, dialers: { east: 'old' } }
  const MIN = 60
  const cron = run('cron', 'running', { function: 'sync_vicidial_stats', request: null })
  const part = (id: string, status: SyncRun['status'], from: string, to: string, request = 'new') =>
    run(id, status, { window_start: from, window_end: to, request: { id: request, ...range, requested_at: at(0) } })

  it('says what each answer means', () => {
    const cases: [string, SyncStatus, number, unknown][] = [
      ['the last sync is not this one', status([run('old', 'ok')]), 5, { state: 'starting' }],
      ['another sync has the turn', status([cron, run('old', 'ok')]), 5, { state: 'waiting' }],
      ['it waits its turn, however long that takes', status([cron, run('old', 'ok')]), 20 * MIN, { state: 'waiting' }],
      [
        'its turn has only just come',
        status([run('cron', 'ok', { ...cron, status: 'ok', finished_at: at(19 * MIN) }), run('old', 'ok')]),
        20 * MIN,
        { state: 'starting' },
      ],
      ['it never started', status([run('old', 'ok')]), 8 * MIN, { state: 'lost' }],
      [
        'one day in, too soon for an estimate, and an earlier sync counts for nothing',
        status([run('new', 'running'), run('old', 'ok')], [0, -90, -90, -90]),
        5,
        { state: 'running', done: 1, total: 4, secondsLeft: null },
      ],
      [
        'three days in, at ten seconds a day',
        status([run('new', 'running')], [0, 10, 20, -90]),
        25,
        { state: 'running', done: 3, total: 4, secondsLeft: 10 },
      ],
      ['the server was cut off', status([run('new', 'running')]), 140 * MIN, { state: 'lost' }],
      ['it finished', status([run('new', 'ok')]), 60, { state: 'done' }],
      ['some days did not', status([run('new', 'partial')]), 60, { state: 'partial' }],
      ['none did', status([run('new', 'failed')]), 60, { state: 'failed' }],
      [
        'the newest days are in and the rest are next',
        status([part('p1', 'ok', '2026-11-18', '2026-11-19')], [-90, -90, 10, 0]),
        25,
        { state: 'running', done: 2, total: 4, secondsLeft: 20 },
      ],
      [
        'the last of the pieces is in',
        status([part('p2', 'ok', '2026-11-16', '2026-11-17'), part('p1', 'ok', '2026-11-18', '2026-11-19')]),
        60,
        { state: 'done' },
      ],
      [
        'a later piece failed, which ends it',
        status([part('p2', 'failed', '2026-11-16', '2026-11-17'), part('p1', 'ok', '2026-11-18', '2026-11-19')]),
        60,
        { state: 'partial' },
      ],
      [
        "another dialer's run says nothing about this one",
        status([run('new', 'ok', { dialer_id: 'west' }), run('old', 'ok')]),
        5,
        { state: 'starting' },
      ],
    ]
    for (const [name, answer, seconds, expected] of cases) {
      expect(syncProgress(answer, watch, T0 + seconds * 1000).east, name).toEqual(expected)
    }
  })

  it('picks up one already going, only if it overlaps and is still alive', () => {
    const going = status([run('new', 'running')])
    const found = { start: '2026-11-01', end: '2026-11-16' }
    expect(runningSync(going, found, T0)?.range).toEqual(range)
    expect(runningSync(going, { start: '2026-11-01', end: '2026-11-15' }, T0)).toBeNull()
    expect(runningSync(going, found, T0 + 140 * MIN * 1000)).toBeNull()
    expect(runningSync(status([cron]), found, T0)).toBeNull()
  })
})
