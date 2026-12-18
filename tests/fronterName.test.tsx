import type { ReactNode } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest'
import { CloserActiveCallScreen } from '@/components/closer/CloserActiveCallScreen'
import { QueueTable } from '@/components/queue/QueueTable'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'
import type { CloserQueueEntry } from '@/lib/queue'
import { handlers } from '@/mocks/handlers'

// Who sent the transfer, in the closer's queue and on the call that opens.

vi.mock('next/navigation', () => ({
  usePathname: () => '/closer/active-call',
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}))
vi.mock('@/components/auth/RequireRole', () => ({
  RequireRole: ({ children }: { children: ReactNode }) => children,
}))
const user = { id: '2', name: 'Carl Closer', roles: ['closer'] }
vi.mock('@/components/auth/CurrentUserProvider', () => ({
  useCurrentUser: () => ({ status: 'ready', user }),
}))

const server = setupServer(...handlers)
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterAll(() => server.close())
afterEach(() => {
  cleanup()
  server.resetHandlers()
})

const entry = (
  id: string,
  status: CloserQueueEntry['status'],
  fronter_name: string | null
): CloserQueueEntry => ({
  id,
  interaction_id: `call-${id}`,
  lead_name: 'Dana Reed',
  lead_phone: '+13235550142',
  fronter_user_id: null,
  fronter_name,
  queued_at: '2026-12-18T15:00:00Z',
  status,
})

it('names the fronter on each transfer, with a dash where there is none', () => {
  render(
    <QueueTable
      role="closer"
      entries={[
        entry('e1948134-aaaa', 'offered', 'Fiona Fronter'),
        entry('7c20fa91-bbbb', 'accepted', 'Frank Fronter'),
        entry('b83d02e7-cccc', 'initiated', null),
        entry('4fa6c15d-dddd', 'own_sale', null),
      ]}
      now={Date.parse('2026-12-18T15:01:00Z')}
      busyTransferId={null}
      onAccept={() => {}}
    />
  )
  const [head, ...rows] = within(screen.getByRole('table')).getAllByRole('row')
  const at = within(head).getAllByRole('columnheader').findIndex((cell) => cell.textContent === 'Fronter')
  expect(rows.map((row) => row.querySelectorAll('td')[at].textContent)).toEqual([
    'Fiona Fronter',
    'Frank Fronter',
    '-',
    '-',
  ])
  expect(screen.queryByText(/e1948134/)).toBeNull()
})

it('shows who transferred the call once it is accepted', async () => {
  render(<CloserActiveCallScreen interactionId="int-1102" transferId="transfer-3002" />)
  const label = await screen.findByText('Transferred by:')
  expect(label.nextElementSibling?.textContent).toBe('Frank Fronter')
  expect(screen.getByText('Transfer Accepted')).toBeTruthy()
})

it('leaves the line out on an Own Sale', async () => {
  server.use(
    rest.get('/interactions/:id', (req, res, ctx) =>
      res(ctx.json({ id: req.params.id, own_sale: true, created_at: '2026-12-18T15:00:00Z' }))
    )
  )
  render(<CloserActiveCallScreen interactionId="int-1104" />)
  await screen.findByText('First name:')
  expect(screen.getByText('Own Sale')).toBeTruthy()
  expect(screen.queryByText('Transferred by:')).toBeNull()
})
