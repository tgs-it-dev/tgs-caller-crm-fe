import { describe, expect, it } from 'vitest'
import { AuthError } from '@/lib/auth'
import {
  otherCount,
  statusName,
  problemOf,
  rangeProblem,
  readFilters,
  statsQuery,
  statusColumns,
} from '@/lib/vicidialStats'

const NOW = new Date('2026-12-10T15:00:00Z')

describe('the filters in the URL', () => {
  it('reads every value it can trust and falls back on the rest', () => {
    const filters = readFilters(
      new URLSearchParams(
        'view=closers&start=2026-11-01&end=2026-11-30&granularity=week&stage=closer&team_id=t-1&agent_id=u-9&page=2&unmapped=1'
      ),
      NOW
    )
    expect(filters).toEqual({
      view: 'closers',
      start: '2026-11-01',
      end: '2026-11-30',
      granularity: 'week',
      stage: 'closer',
      teamId: 't-1',
      agentId: 'u-9',
      includeUnmapped: true,
      page: 2,
    })

    const junk = readFilters(
      new URLSearchParams('view=x&start=2026-02-30&end=nope&granularity=year&stage=qa&team_id=a%20b&agent_id=../x&page=-3'),
      NOW
    )
    expect(junk).toEqual({
      view: 'dispositions',
      start: '2026-12-01',
      end: '2026-12-10',
      granularity: 'month',
      stage: 'fronter',
      teamId: null,
      agentId: null,
      includeUnmapped: false,
      page: 0,
    })
  })

  it('builds the query each read sends', () => {
    const base = readFilters(new URLSearchParams('start=2026-11-16&end=2026-11-18'), NOW)
    expect(statsQuery(base).toString()).toBe('start=2026-11-16&end=2026-11-18&granularity=month')
    const narrowed = { ...base, teamId: 't-1', agentId: 'u-9', includeUnmapped: true }
    expect(statsQuery(narrowed, { scope: 'closer' }).toString()).toBe(
      'start=2026-11-16&end=2026-11-18&granularity=month&scope=closer&team_id=t-1&user_id=u-9&include_unmapped=true'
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

describe('status columns', () => {
  it('shows the API top eight in its order and folds the rest into Other', () => {
    const statuses = 'XFER NA N NI DROP CALLBK RAXFER B AA AB DNC'
      .split(' ')
      .map((status, index) => ({ status, call_count: 100 - index }))
    const { shown, folded } = statusColumns(statuses)
    expect(shown).toEqual(['XFER', 'NA', 'N', 'NI', 'DROP', 'CALLBK', 'RAXFER', 'B'])
    expect(folded).toEqual(['AA', 'AB', 'DNC'])
    expect(otherCount({ statuses: { AA: 2, DNC: 3, XFER: 40 } }, folded)).toBe(5)
    // VICIdial's own codes say what they mean; a dialer's custom ones stay bare.
    expect(statusName('B')).toBe('Busy')
    expect(statusName('RAXFER')).toBeNull()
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
