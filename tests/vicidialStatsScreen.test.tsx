import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { VicidialStatsScreen } from '@/components/admin/vicidial/VicidialStatsScreen'
import { ACCESS_TOKEN_KEY, type Role } from '@/lib/auth'
import type { DispositionsReport, StatsMeta, SyncRun, SyncStatus } from '@/lib/vicidialStats'

// The page under the real screen code, the API answered by MSW. Next's router
// and the signed-in user are the only stand-ins.

const nav = vi.hoisted(() => ({
  params: new URLSearchParams('start=2026-11-16&end=2026-11-18'),
  replace: (_to: string) => {},
}))
vi.mock('next/navigation', () => ({
  useSearchParams: () => nav.params,
  useRouter: () => ({ replace: (to: string) => nav.replace(to) }),
  usePathname: () => '/admin/vicidial-stats',
}))

const signedIn = vi.hoisted(() => ({ roles: ['super_admin'] as Role[] }))
vi.mock('@/components/auth/CurrentUserProvider', () => ({
  useCurrentUser: () => ({ status: 'ready', user: { id: '8', name: 'Sam', roles: signedIn.roles } }),
}))

const STATS = '/admin/vicidial/stats'

const META: StatsMeta = {
  start: '2026-11-16',
  end: '2026-11-18',
  granularity: 'day',
  stat_date_basis: 'dialer_server_tz',
  source: 'vicidial_api',
  data_complete: true,
  last_synced_at: '2026-12-10T13:31:02Z',
  dialers: [],
}

const coverage = (id: string, name: string, over: Partial<StatsMeta['dialers'][number]> = {}) => ({
  id,
  name,
  data_complete: true,
  last_synced_at: '2026-12-10T13:31:02Z',
  failed_days: [],
  history_from: '2026-09-01',
  ...over,
})

const SYNC: SyncStatus = {
  sync_enabled: true,
  last_synced_at: '2026-12-10T13:31:02Z',
  failed_runs_24h: 0,
  days: [],
  runs: [],
  total: 0,
  limit: 20,
  offset: 0,
}

const agent = (id: string, name: string | null) => ({
  dialer_id: 'east',
  dialer_name: 'East dialer',
  vicidial_user_id: id,
  user_id: name ? `u-${id}` : null,
  name,
  team_id: name ? 't-east' : null,
  team_name: name ? 'East Coast' : null,
  active: name ? true : null,
})

const NINE = ['XFER', 'NA', 'N', 'NI', 'DROP', 'CALLBK', 'RAXFER', 'B', 'AA']

const REPORT: DispositionsReport = {
  meta: META,
  sale_statuses: ['SALE', 'PSALE'],
  statuses: NINE.map((status, index) => ({ status, call_count: 90 - index })),
  items: [
    {
      bucket_start: '2026-11-17',
      bucket_end: '2026-11-17',
      agent: agent('1001', 'Fiona Fronter'),
      calls: 10,
      statuses: { XFER: 7, AA: 3 },
      sales: 0,
      // Not sales over calls on purpose: the page must show the API's figure.
      conversion_rate: 0.4,
      data_complete: true,
    },
    {
      bucket_start: '2026-11-17',
      bucket_end: '2026-11-17',
      agent: agent('1009', null),
      calls: 0,
      statuses: {},
      sales: 0,
      conversion_rate: null,
      data_complete: true,
    },
  ],
  total: 2,
  limit: 50,
  offset: 0,
}

const json = (status: number, body: Record<string, unknown>) =>
  rest.get(`${STATS}/dispositions`, (_req, res, ctx) => res(ctx.status(status), ctx.json(body)))

const server = setupServer(
  rest.get('/auth/users', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/teams', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/admin/dialers', (_req, res, ctx) => res(ctx.json({ server_ip: null, items: [] }))),
  rest.get(`${STATS}/sync-runs`, (_req, res, ctx) => res(ctx.json(SYNC))),
  json(200, REPORT)
)

/** The tab, hidden or showing, as the browser reports it. */
function hide(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
  nav.params = new URLSearchParams('start=2026-11-16&end=2026-11-18')
  signedIn.roles = ['super_admin']
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  hide(false)
  server.resetHandlers()
})

describe('the VICIdial stats page', () => {
  it('draws the API figures as sent, n/a for a null rate, and folds statuses past eight', async () => {
    render(<VicidialStatsScreen />)
    const table = await screen.findByRole('table', { name: "Each agent's calls by dialer status" })
    const fiona = within(table).getByText('Fiona Fronter').closest('tr') as HTMLElement
    // 0.4 from the API, though 0 sales of 10 calls would be 0%.
    expect(within(fiona).getByText('40.0%')).toBeTruthy()
    const unmapped = within(table).getByText('Dialer user 1009').closest('tr') as HTMLElement
    expect(within(unmapped).getByText('(no calls to divide by)').parentElement?.textContent).toBe('n/a (no calls to divide by)')
    expect(within(unmapped).getByText('Unmapped')).toBeTruthy()

    // Eight status columns and Other; the ninth opens in place.
    const other = within(table).getByRole('button', { name: /Other \(1\)/ })
    expect(other.getAttribute('aria-expanded')).toBe('false')
    expect(within(table).queryByRole('columnheader', { name: 'AA' })).toBeNull()
    expect(within(fiona).getAllByText('3').length).toBeGreaterThan(0)
    act(() => other.click())
    expect(within(table).getByRole('columnheader', { name: 'AA' })).toBeTruthy()
    // A standard code says what it means on hover.
    expect(within(table).getByText('XFER').closest('abbr')?.getAttribute('title')).toBe('Call transferred')
  })

  it('offers Sync now to a Super Admin only', async () => {
    const { unmount } = render(<VicidialStatsScreen />)
    expect(await screen.findByRole('button', { name: 'Sync now' })).toBeTruthy()
    unmount()
    signedIn.roles = ['administrator']
    render(<VicidialStatsScreen />)
    await screen.findByRole('table')
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull()
  })

  it("reads a Team Admin's link without a team or the unmapped switch", async () => {
    let sent = ''
    server.use(
      rest.get(`${STATS}/dispositions`, (req, res, ctx) => {
        sent = req.url.search
        return res(ctx.json(REPORT))
      })
    )
    signedIn.roles = ['administrator']
    nav.params = new URLSearchParams('start=2026-11-16&end=2026-11-18&team_id=t-west&unmapped=1')
    render(<VicidialStatsScreen />)
    await screen.findByRole('table')
    expect(sent).not.toContain('team_id')
    expect(sent).not.toContain('include_unmapped')
  })

  it('says each failure its own way, with no figures behind it', async () => {
    const cases: [number, string, RegExp][] = [
      [403, 'auth.forbidden', /don't have access/],
      [503, 'stats.vicidial.unconfigured', /not configured yet/],
      [502, 'stats.vicidial.sync_failed', /could not be brought over/],
    ]
    for (const [status, code, says] of cases) {
      server.use(json(status, { detail: 'The sync for 2026-11-17 failed.', code }))
      const { unmount } = render(<VicidialStatsScreen />)
      const alert = await screen.findByText(says)
      expect(alert.closest('[role="alert"], [role="status"]'), code).toBeTruthy()
      expect(screen.queryByRole('table'), code).toBeNull()
      unmount()
    }
  })

  it('warns about a partial range, and tells an empty one apart', async () => {
    server.use(json(200, { ...REPORT, meta: { ...META, data_complete: false } }))
    const { unmount } = render(<VicidialStatsScreen />)
    expect((await screen.findByText(/may be incomplete/)).closest('[role="alert"]')).toBeTruthy()
    unmount()

    server.use(json(200, { ...REPORT, statuses: [], items: [], total: 0 }))
    render(<VicidialStatsScreen />)
    expect(await screen.findByText('No calls in this range.')).toBeTruthy()
    expect(screen.queryByText(/not configured/)).toBeNull()
  })

  it('names the dialer that is behind, whose agent is whose, and narrows to one', async () => {
    let asked: string | null = null
    server.use(
      rest.get(`${STATS}/dispositions`, (req, res, ctx) => {
        asked = req.url.searchParams.get('dialer_id')
        const dialers = [
          coverage('east', 'East dialer'),
          coverage('west', 'West dialer', { data_complete: false, failed_days: ['2026-11-17'] }),
          coverage('new', 'New dialer', { history_from: '2026-11-18' }),
        ]
        return res(ctx.json({ ...REPORT, meta: { ...META, data_complete: false, dialers } }))
      })
    )
    let went = ''
    nav.replace = (to) => {
      went = to
    }
    nav.params = new URLSearchParams('start=2026-11-16&end=2026-11-18&dialer=west&page=2')
    render(<VicidialStatsScreen />)
    const banner = (await screen.findByText(/may be incomplete/)).closest('[role="alert"]') as HTMLElement
    expect(banner.textContent).toMatch(/West dialer: Nov 17, 2026 could not be read/)
    expect(banner.textContent).toMatch(/New dialer's figures start Nov 18, 2026/)
    expect(banner.textContent).not.toMatch(/East dialer/)
    expect(within(screen.getByRole('table')).getAllByText('East dialer').length).toBe(2)
    expect(asked).toBe('west')

    fireEvent.change(screen.getByLabelText('Dialer'), { target: { value: 'east' } })
    expect(went).toContain('dialer=east')
    expect(went).not.toContain('page=')
  })

  it('keeps the last view on screen while the next one loads', async () => {
    const { rerender } = render(<VicidialStatsScreen />)
    await screen.findByText('Fiona Fronter')
    let answer: () => void = () => {}
    server.use(
      rest.get(`${STATS}/dispositions`, async (_req, res, ctx) => {
        await new Promise<void>((resolve) => {
          answer = resolve
        })
        return res(ctx.json(REPORT))
      })
    )
    nav.params = new URLSearchParams('start=2026-11-16&end=2026-11-18&granularity=week')
    rerender(<VicidialStatsScreen />)
    expect(screen.getByText('Fiona Fronter')).toBeTruthy()
    expect(screen.getByText('Fiona Fronter').closest('[aria-busy="true"]')).toBeTruthy()
    await act(async () => answer())
  })

  it('refuses a range the API would refuse without asking it', async () => {
    let asked = false
    server.use(
      rest.get(`${STATS}/dispositions`, (_req, res, ctx) => {
        asked = true
        return res(ctx.json(REPORT))
      })
    )
    nav.params = new URLSearchParams('start=2026-11-30&end=2026-11-01')
    render(<VicidialStatsScreen />)
    expect((await screen.findByText(/start date is after the end date/)).getAttribute('role')).toBe('alert')
    expect(asked).toBe(false)
  })

  it('follows a sync it started, and shows the new figures without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const began = new Date().toISOString()
    let stage: 'before' | 'queued' | 'running' | 'ok' = 'before'
    const run = (id: string, status: SyncRun['status'], started_at: string): SyncRun => ({
      id,
      dialer_id: 'east',
      request: { id, start: '2026-11-16', end: '2026-11-18', requested_at: started_at },
      function: 'sync_vicidial_stats_range',
      window_start: '2026-11-16',
      window_end: '2026-11-18',
      status,
      rows_written: 0,
      error_code: null,
      dialer_version: null,
      started_at,
      finished_at: null,
    })
    // A finished sync of the same dates: it must not be taken for the new one.
    const old = run('old', 'ok', '2026-12-01T00:00:00Z')
    server.use(
      rest.post(`${STATS}/sync`, (_req, res, ctx) => {
        stage = 'queued'
        return res(ctx.status(202), ctx.json({ jobs: [{ dialer_id: 'east', job_id: 'j' }] }))
      }),
      rest.get(`${STATS}/sync-runs`, (_req, res, ctx) =>
        res(
          ctx.json({
            ...SYNC,
            runs: stage === 'running' || stage === 'ok' ? [run('new', stage, began), old] : [old],
            days: [
              {
                dialer_id: 'east',
                stat_date: '2026-11-16',
                status: 'ok',
                attempts: 1,
                error_code: null,
                last_attempt_at: stage === 'running' || stage === 'ok' ? began : '2026-12-01T00:00:00Z',
                last_success_at: null,
              },
            ],
          })
        )
      )
    )

    render(<VicidialStatsScreen />)
    await screen.findByText('Fiona Fronter')
    act(() => screen.getByRole('button', { name: 'Sync now' }).click())
    await act(async () => (await screen.findByRole('button', { name: /^Sync Nov 16/ })).click())
    expect(await screen.findByRole('heading', { name: /^Syncing Nov 16/ })).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Syncing…' }) as HTMLButtonElement).disabled).toBe(true)
    await act(() => vi.advanceTimersByTimeAsync(3100))
    expect(screen.queryByRole('progressbar')).toBeNull()

    stage = 'running'
    await act(() => vi.advanceTimersByTimeAsync(3100))
    expect((await screen.findByRole('progressbar')).getAttribute('aria-valuetext')).toBe('1 of 3 days')

    server.use(json(200, { ...REPORT, items: [{ ...REPORT.items[0], calls: 77 }], total: 1 }))
    stage = 'ok'
    await act(() => vi.advanceTimersByTimeAsync(3100))
    expect(await screen.findByText('77')).toBeTruthy()
    expect(screen.getByText('Sync finished.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sync now' })).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(6000))
    expect(screen.queryByText('Sync finished.')).toBeNull()
  })

  it('picks up the server\'s own syncs, and asks nothing while the tab is hidden', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let asked = 0
    let last = SYNC.last_synced_at
    server.use(
      rest.get(`${STATS}/sync-runs`, (_req, res, ctx) => {
        asked += 1
        return res(ctx.json({ ...SYNC, last_synced_at: last }))
      })
    )
    render(<VicidialStatsScreen />)
    await screen.findByText('Fiona Fronter')
    await vi.waitFor(() => expect(asked).toBe(1))

    act(() => hide(true))
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000))
    expect(asked).toBe(1)

    last = '2026-12-10T13:46:02Z'
    server.use(json(200, { ...REPORT, items: [{ ...REPORT.items[0], calls: 88 }], total: 1 }))
    act(() => hide(false))
    expect(await screen.findByText('88')).toBeTruthy()
    expect(asked).toBe(2)
  })
})
