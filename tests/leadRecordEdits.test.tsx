import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LeadDetailScreen, LeadRecord } from '@/components/admin/LeadDetailScreen'
import { ACCESS_TOKEN_KEY, type Role } from '@/lib/auth'
import type { LeadHistory, LeadResponse } from '@/lib/leads'

// A Super Admin's corrections from a lead's full view, against MSW.

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams('id=lead-1'),
}))
const signedIn = vi.hoisted(() => ({ roles: ['super_admin'] as Role[] }))
vi.mock('@/components/auth/CurrentUserProvider', () => ({
  useCurrentUser: () => ({ status: 'ready', user: { id: '8', name: 'Sam', roles: signedIn.roles } }),
}))

const AT = '2026-12-01T15:00:00Z'
const LEAD: LeadResponse = {
  id: 'lead-1',
  phone_no: '+13235550142',
  source: 'manual',
  first_name: 'Jane',
  last_name: 'Doe',
  email: 'jane@example.com',
  vehicle_make: 'Toyota',
  vehicle_year: 2019,
  vehicle_model: 'Camry',
  mileage: 45000,
  vin: 'VIN123',
  license_plate: 'TX-1',
  created_at: AT,
  updated_at: AT,
}
const cart = (call: string, policy: string | null): LeadHistory['carts'][number] => ({
  interaction_id: call,
  account_last4: '1234',
  routing_last4: null,
  expiry: null,
  policy_number: policy,
  total_payment: '2400.00',
  down_payment: '400.00',
  monthly_payment: '83.33',
  saved_by: 'Carl',
  saved_at: AT,
  paid_month: null,
  policy_status: null,
})

let history: LeadHistory
let sent: { path: string; body: unknown }[]

const server = setupServer(
  rest.get('/leads/lead-1/history', (_req, res, ctx) => res(ctx.json(history))),
  rest.get('/leads/lead-1', (_req, res, ctx) => res(ctx.json(LEAD))),
  rest.patch('/leads/lead-1', async (req, res, ctx) => {
    sent.push({ path: req.url.pathname, body: await req.json() })
    history = { ...history, lead: { ...history.lead, lead_name: 'Janet Doe' } }
    return res(ctx.json(LEAD))
  }),
  rest.patch('/interactions/:id/cart/policy-number', async (req, res, ctx) => {
    sent.push({ path: req.url.pathname, body: await req.json() })
    history = {
      ...history,
      events: [
        {
          kind: 'policy_number_changed',
          at: AT,
          actor_name: 'Sam',
          changes: [{ field: 'policy_number', before: null, after: 'AW200' }],
        },
      ],
    }
    return res(ctx.json({}))
  })
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  sent = []
  signedIn.roles = ['super_admin']
  history = {
    lead: {
      id: 'lead-1',
      lead_name: 'Jane Doe',
      phone_no: LEAD.phone_no,
      vehicle_year: 2019,
      vehicle_make: 'Toyota',
      vehicle_model: 'Camry',
      vin: 'VIN123',
      license_plate: 'TX-1',
      team_id: 't',
      team_name: 'East',
      source: 'manual',
      created_at: AT,
      updated_at: AT,
      added_by_name: null,
    },
    status: {
      stage: 'sold',
      calls: 2,
      latest_fronter: null,
      latest_closer: null,
      callback: null,
      awaiting_closer: false,
      with_closer: null,
      do_not_call: false,
    },
    form: null,
    carts: [cart('call-1', 'AW100'), cart('call-2', null)],
    events: [],
  }
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterEach(() => {
  cleanup()
  server.resetHandlers()
})

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
const field = (label: RegExp) => screen.findByLabelText(label) as Promise<HTMLInputElement>
const save = () => screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement

describe('editing from the lead page', () => {
  it('saves the name, keeps both VIN and plate and the optional fields, locks the phone and shows the result', async () => {
    render(<LeadDetailScreen />)
    await press('Edit')
    const name = await field(/First name/)
    expect((await field(/^Phone/)).disabled).toBe(true)
    fireEvent.change(name, { target: { value: 'Janet' } })
    fireEvent.click(save())

    await screen.findByText('Janet Doe')
    expect(sent).toEqual([
      {
        path: '/leads/lead-1',
        body: {
          first_name: 'Janet',
          last_name: 'Doe',
          // Filled from the lead and sent back as they were; blank ones stay blank.
          email: 'jane@example.com',
          address: null,
          company: null,
          mileage: 45000,
          vehicle_make: 'Toyota',
          vehicle_year: 2019,
          vehicle_model: 'Camry',
          vin: 'VIN123',
          license_plate: 'TX-1',
        },
      },
    ])
  })

  it("changes only the picked sale's policy number, and History says so", async () => {
    render(<LeadDetailScreen />)
    await press('Add policy number')
    const input = await field(/Policy number/)
    expect(save().disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'AW 200' } })
    fireEvent.click(save())

    await screen.findByText('Policy number changed')
    screen.getByText('Policy number: - → AW200')
    expect(sent).toEqual([
      { path: '/interactions/call-2/cart/policy-number', body: { policy_number: 'AW200' } },
    ])
  })

  it('shows a number already in use under the field and keeps what was typed', async () => {
    const message = 'this policy number is already on another sale; check the number'
    server.use(
      rest.patch('/interactions/:id/cart/policy-number', (_req, res, ctx) =>
        res(
          ctx.status(422),
          ctx.json({
            detail: message,
            code: 'validation_error',
            fields: [{ field: 'policy_number', in: 'body', message }],
          })
        )
      )
    )
    render(<LeadDetailScreen />)
    await press('Edit policy number')
    const input = await field(/Policy number/)
    expect(save().disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'AW999' } })
    fireEvent.click(save())

    await within(screen.getByRole('dialog')).findByText(message)
    expect(input.value).toBe('AW999')
  })

  it('warns, without blocking, while a closer is on a call with the lead', async () => {
    history.status.with_closer = 'Carl'
    render(<LeadDetailScreen />)
    await press('Edit policy number')
    await screen.findByText(/A closer is on a call with this lead/)
    fireEvent.change(await field(/Policy number/), { target: { value: 'AW101' } })
    await waitFor(() => expect(save().disabled).toBe(false))
  })

  it('lets View Only see full card numbers, with nothing to edit', async () => {
    signedIn.roles = ['viewer']
    render(<LeadDetailScreen />)
    expect(await screen.findAllByRole('button', { name: 'Show full numbers' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: /^(Edit|Add policy)/ })).toBeNull()
  })

  it('has no edit buttons where none are passed', () => {
    render(<LeadRecord history={history} revealable />)
    expect(screen.queryByRole('button', { name: /^(Edit|Add policy)/ })).toBeNull()
  })
})
