import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SalesSection } from '@/components/admin/SalesSection'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'
import { saveBlob } from '@/lib/dataImports'
import type { SaleItem } from '@/lib/reporting'

// The sales sheet button on Team stats, against MSW.

vi.mock('@/lib/dataImports', () => ({ saveBlob: vi.fn() }))

const RANGE = { start: '2026-12-01', end: '2026-12-18' }
const SALE = {
  interaction_id: 'call-1',
  lead_name: 'Jane Doe',
  team_name: 'East',
  closer_name: 'Carl',
  sold_at: '2026-12-02T15:00:00Z',
  total_payment: '2400.00',
  down_payment: '400.00',
  monthly_payment: '83.33',
  paid_month: null,
  policy_status: null,
} as SaleItem

let total: number
let asked: string[]

const server = setupServer(
  rest.get('/auth/users', (_req, res, ctx) =>
    res(
      ctx.json({
        items: [{ id: 'carl', name: 'Carl', roles: ['closer'], team_id: 'east' }],
        total: 1,
      })
    )
  ),
  rest.get('/reporting/sales', (_req, res, ctx) =>
    res(
      ctx.json({
        items: total ? [SALE] : [],
        total,
        limit: 50,
        offset: 0,
        totals: {
          count: total,
          total_payment: '0.00',
          down_payment: '0.00',
          monthly_payment: '0.00',
        },
      })
    )
  ),
  rest.get('/reporting/sales/export', (req, res, ctx) => {
    asked.push(req.url.search)
    return res(ctx.delay(50), ctx.body('sheet'))
  })
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  total = 120
  asked = []
  vi.mocked(saveBlob).mockClear()
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterEach(() => {
  cleanup()
  server.resetHandlers()
})

const button = () => screen.getByRole('button', { name: /Download|Preparing/ }) as HTMLButtonElement
const ready = () => waitFor(() => expect(button().disabled).toBe(false))

describe('downloading the sales sheet', () => {
  it('asks for every sale the filters on screen match, and names the file by its dates', async () => {
    render(<SalesSection range={RANGE} teamId="east" />)
    await ready()
    fireEvent.click(button())
    expect(button().textContent).toContain('Preparing...')
    expect(button().disabled).toBe(true)
    await ready()
    expect(saveBlob).toHaveBeenCalledWith(expect.anything(), 'sales-2026-12-01-to-2026-12-18.xlsx')

    await screen.findByRole('option', { name: 'Carl' })
    fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'carl' } })
    await ready()
    fireEvent.click(button())
    await waitFor(() =>
      expect(asked).toEqual([
        '?start=2026-12-01&end=2026-12-18&team_id=east',
        '?start=2026-12-01&end=2026-12-18&team_id=east&closer_id=carl',
      ])
    )
    await ready()
  })

  it('is off when there are no sales', async () => {
    total = 0
    render(<SalesSection range={RANGE} teamId="" />)
    await screen.findByText('No sales during these dates.')
    expect(button().disabled).toBe(true)
  })

  it('says why it could not download, and keeps the list', async () => {
    render(<SalesSection range={RANGE} teamId="" />)
    await ready()
    server.use(
      rest.get('/reporting/sales/export', (_req, res, ctx) =>
        res(
          ctx.status(422),
          ctx.json({
            detail: 'date range cannot exceed 366 days',
            code: 'reporting.range_too_large',
            fields: [],
          })
        )
      )
    )
    fireEvent.click(button())
    await screen.findByText('Date range cannot exceed 366 days.')

    server.use(
      rest.get('/reporting/sales/export', (_req, res, ctx) => res(ctx.status(500), ctx.json({})))
    )
    await ready()
    fireEvent.click(button())
    await screen.findByText('Could not download the sales. Try again.')
    screen.getByText('Jane Doe')
    expect(saveBlob).not.toHaveBeenCalled()
  })
})
