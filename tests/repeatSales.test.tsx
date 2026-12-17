import { cleanup, render, screen, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { FunnelLeads } from '@/components/admin/FunnelLeads'
import { TeamStatsScreen } from '@/components/admin/TeamStatsScreen'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'

// A lead sold twice, on Reports and Team stats.

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {} }),
  usePathname: () => '/admin/reports',
}))
vi.mock('@/components/auth/CurrentUserProvider', () => ({
  useCurrentUser: () => ({ status: 'ready', user: { id: '8', name: 'Sam', roles: ['super_admin'] } }),
}))

const WINDOW = { start: '2026-12-01', end: '2026-12-14', timezone: 'America/New_York' }
const FUNNEL = { ...WINDOW, leads: 2, qualified: 2, transferred: 2, sold: 2, paid: 0 }
const row = (interaction_id: string | null, created_at: string) => ({
  lead_id: 'lead-1',
  interaction_id,
  lead_name: 'Dana Reed',
  lead_phone: '+13235550142',
  team_id: 't-1',
  team_name: 'East',
  created_at,
  stage: 'sold',
  fronter_outcome: 'Qualified',
  closer_outcome: 'Sale',
})
const FIGURES = {
  leads: 2,
  no_answer: 0,
  callback: 0,
  qualified: 2,
  transferred: 2,
  sold: 2,
  sales: 3,
  paid: 0,
  conversion_rate: 0,
}

const server = setupServer(
  rest.get('/reporting/funnel/sold', (_req, res, ctx) =>
    res(
      ctx.json({
        items: [row('call-2', '2026-12-14T20:45:00Z'), row(null, '2026-12-02T15:00:00Z')],
        total: 2,
        timezone: WINDOW.timezone,
        limit: 50,
        offset: 0,
      })
    )
  ),
  rest.get('/teams', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/auth/users', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/reporting/teams', (_req, res, ctx) =>
    res(ctx.json({ ...WINDOW, teams: [{ team_id: 't-1', team_name: 'East', ...FIGURES }], total: FIGURES }))
  ),
  rest.get('/reporting/sales', (_req, res, ctx) =>
    res(
      ctx.json({
        ...WINDOW,
        items: [],
        total: 0,
        limit: 50,
        offset: 0,
        totals: { count: 0, total_payment: '0', down_payment: '0', monthly_payment: '0' },
      })
    )
  )
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token'))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('lists both sales to one lead as rows of their own, and marks the further one', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  render(<FunnelLeads id="list" stage="sold" funnel={FUNNEL} teamId={null} />)
  const table = await screen.findByRole('table', { name: 'Leads behind Sold' })
  const rows = within(table).getAllByRole('row').slice(1)
  expect(rows.map((each) => within(each).queryByText('Repeat sale') !== null)).toEqual([true, false])
  expect(within(rows[0]).getByText('Call opened')).toBeTruthy()
  // React complains about two rows with one key, and may then repeat or lose one.
  expect(errors.mock.calls.flat().some((said) => String(said).includes('same key'))).toBe(false)
})

it('shows the sales made beside Sold in the team comparison', async () => {
  render(<TeamStatsScreen />)
  const table = await screen.findByRole('table', { name: 'Figures by team' })
  const heads = within(table).getAllByRole('columnheader').map((head) => head.textContent)
  const cells = within(table).getAllByRole('row')[1].querySelectorAll('td')
  expect(cells[heads.indexOf('Sold')].textContent).toBe('2')
  expect(cells[heads.indexOf('Sales made')].textContent).toBe('3')
})
