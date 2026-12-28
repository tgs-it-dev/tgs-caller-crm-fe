import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import { AgentSalesTable } from '@/components/stats/AgentSalesTable'
import { CURRENT_DAY } from '@/lib/agentStats'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'

// A closer's search over all their sales, from the Policies table on My Stats.

const SALE = {
  interaction_id: 'call-1',
  lead_id: 'lead-1',
  sold_at: '2026-03-02T15:00:00Z',
  lead_name: 'Dana Reed',
  lead_phone: '+13235550142',
  vehicle_year: 2019,
  vehicle_make: 'Toyota',
  vehicle_model: 'Camry',
  vin: '4T1B11HK5KU123456',
  license_plate: 'ABC1234',
  policy_number: 'POL-10001',
  policy_status: 'retained',
  paid_month: '2026-03-01',
  team_name: 'East',
  qa_score: 94,
  qa_note: 'Clean call.',
}

const TODAYS = {
  lead_id: 'lead-2',
  interaction_id: 'call-2',
  lead_name: 'Today Buyer',
  closer_name: 'Carl Closer',
  sold_at: '2026-12-28T15:00:00Z',
  policy_number: 'POL-20002',
  policy_status: 'pending',
  paid_month: null,
  qa_score: null,
  qa_note: null,
  total_payment: null,
  down_payment: null,
  monthly_payment: null,
}

const searched: URLSearchParams[] = []
const server = setupServer(
  rest.get('/me/stats/sales', (req, res, ctx) => {
    const items = req.url.searchParams.get('kind') === 'sold' ? [TODAYS] : []
    return res(ctx.json({ items, total: items.length, limit: 50, offset: 0 }))
  }),
  rest.get('/me/sales', (req, res, ctx) => {
    searched.push(req.url.searchParams)
    const params = req.url.searchParams
    const offset = Number(params.get('offset'))
    if (params.get('q') === 'nobody') return res(ctx.json({ items: [], total: 0, limit: 20, offset }))
    // "toyota" finds more than a page.
    const total = params.get('q') === 'toyota' ? 45 : 1
    return res(ctx.json({ items: [SALE], total, limit: 20, offset }))
  })
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  searched.length = 0
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterEach(cleanup)

async function renderTable() {
  render(<AgentSalesTable userId={null} stage="closer" choice={CURRENT_DAY} searchable />)
  await screen.findByText('Today Buyer')
  return screen.getByRole('searchbox')
}

it('searches every sale once typing stops, keeps the box focused, and brings the list back', async () => {
  const box = await renderTable()
  fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }))
  expect(await screen.findByText('No cancelled policies in this period.')).toBeTruthy()

  box.focus()
  fireEvent.change(box, { target: { value: '  camry ' } })
  const table = await screen.findByRole('table', { name: 'Sales matching your search' })
  expect(within(table).getByText('2019 Toyota Camry')).toBeTruthy()
  expect(Object.fromEntries(searched[0])).toEqual({ q: 'camry', limit: '20', offset: '0' })
  expect(searched).toHaveLength(1)
  expect(document.activeElement).toBe(box)

  // Cleared, the period's list is back on the tab it was left on.
  fireEvent.change(box, { target: { value: '' } })
  expect(await screen.findByText('No cancelled policies in this period.')).toBeTruthy()
  expect(searched).toHaveLength(1)
})

it('sends the status picked from the first page, and says when nothing matches', async () => {
  const box = await renderTable()
  fireEvent.change(box, { target: { value: 'toyota' } })
  await screen.findByRole('table', { name: 'Sales matching your search' })
  fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
  await waitFor(() => expect(searched.at(-1)?.get('offset')).toBe('20'))

  fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }))
  await waitFor(() => expect(searched.at(-1)?.get('policy_status')).toBe('cancelled'))
  expect(searched.at(-1)?.get('offset')).toBe('0')

  fireEvent.change(box, { target: { value: 'nobody' } })
  expect(await screen.findByText('No sales match this search.')).toBeTruthy()
})
