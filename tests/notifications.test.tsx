import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { NotificationBell } from '@/components/dashboard/NotificationBell'
import { ACCESS_TOKEN_KEY } from '@/lib/auth'
import type { NotificationItem } from '@/lib/notifications'
import type { SocketFrame } from '@/lib/realtimeSocket'

// The closer's bell: the unread count, the panel, and what the socket pushes.

const pushed = vi.hoisted(() => ({ push: [] as string[] }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: (href: string) => pushed.push.push(href) }),
  usePathname: () => '/closer',
}))

// The socket stands in for the server: a test sends frames through `socket.send`.
const socket = vi.hoisted(() => ({ send: (_frame: SocketFrame) => {} }))
vi.mock('@/lib/realtimeSocket', async (load) => ({
  ...(await load<typeof import('@/lib/realtimeSocket')>()),
  followSocket: ({ onFrame, onRead }: { onFrame: (f: SocketFrame) => void; onRead: () => void }) => {
    socket.send = onFrame
    onRead()
    return () => {}
  },
}))

const item = (id: string, minutesAgo: number, read = false): NotificationItem => ({
  id,
  type: 'transfer.offered',
  title: 'New transfer',
  body: `Lead ${id} from Felix Fronter`,
  created_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  read_at: read ? new Date().toISOString() : null,
  is_read: read,
})

let items: NotificationItem[] = []
let unread = 0
const reads: string[] = []
const asked: URLSearchParams[] = []
const server = setupServer(
  rest.get('/notifications', (req, res, ctx) => {
    asked.push(req.url.searchParams)
    const offset = Number(req.url.searchParams.get('offset'))
    const only = req.url.searchParams.get('unread_only') === 'true'
    const list = only ? items.filter((it) => !it.read_at) : items
    return res(
      ctx.json({ items: list.slice(offset, offset + 20), total: list.length, unread_count: unread, limit: 20, offset })
    )
  }),
  rest.post('/notifications/read-all', (_req, res, ctx) => res(ctx.json({ updated: unread, unread_count: 0 }))),
  rest.post('/notifications/:id/read', (req, res, ctx) => {
    reads.push(String(req.params.id))
    return res(ctx.json({ ...items[0], read_at: new Date().toISOString(), is_read: true }))
  })
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  items = []
  unread = 0
  reads.length = 0
  asked.length = 0
  pushed.push.length = 0
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
  window.history.replaceState(null, '', '/closer')
})
afterEach(cleanup)

const renderBell = () => render(<NotificationBell collapsed={false} icon={null} />)
// The open panel hides the page behind it from screen readers, the bell included.
const bellNamed = (name: string) => screen.getByRole('button', { name, hidden: true })

it('shows the unread count, capped at 99+, and none at zero', async () => {
  items = [item('a', 3)]
  unread = 120
  renderBell()
  const bell = await screen.findByRole('button', { name: 'Notifications, 120 unread' })
  expect(within(bell).getByText('99+')).toBeTruthy()
  cleanup()

  unread = 0
  renderBell()
  expect(await screen.findByRole('button', { name: 'Notifications' })).toBeTruthy()
  expect(screen.queryByText('0')).toBeNull()
})

it('opens on the unread ones, and All has the rest by day, or says there are none', async () => {
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }))
  expect(await screen.findByText('Nothing unread.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'All' }))
  expect(await screen.findByText('No notifications yet.')).toBeTruthy()
  cleanup()

  items = [item('new', 4), item('old', 26 * 60, true)]
  unread = 1
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
  const panel = await screen.findByRole('dialog', { name: 'Notifications' })
  await within(panel).findByText('Lead new from Felix Fronter')
  expect(within(panel).queryByText('Lead old from Felix Fronter')).toBeNull()
  expect(asked.at(-1)?.get('unread_only')).toBe('true')

  fireEvent.click(within(panel).getByRole('button', { name: 'All' }))
  await within(panel).findByText('Lead old from Felix Fronter')
  // Over a day old: under its own day, Yesterday or a date depending on the clock.
  const [today, older] = within(panel).getAllByRole('region')
  expect(today.getAttribute('aria-label')).toBe('Today')
  expect(older.getAttribute('aria-label')).not.toBe('Today')
  expect(within(older).getByText('Lead old from Felix Fronter')).toBeTruthy()
  expect(within(today).getByText('4 min ago')).toBeTruthy()
  expect(within(today).getByText('(unread)')).toBeTruthy()
})

it('names the fronter on a transfer', async () => {
  items = [{ ...item('t', 2), payload: { fronter_name: 'Finn Ross', lead_name: 'Dana Reed', lead_phone: '+13235550142' } }]
  unread = 1
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
  const name = await screen.findByText('Finn Ross')
  expect(name.parentElement?.textContent).toBe('Finn Ross sent you a transfer (unread)')
  expect(screen.getByText(/^Dana Reed · /)).toBeTruthy()
})

it('loads the next page as the list is scrolled to the end', async () => {
  items = Array.from({ length: 25 }, (_, n) => item(`n${n}`, n, true))
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications' }))
  fireEvent.click(await screen.findByRole('button', { name: 'All' }))
  await screen.findByText('Lead n19 from Felix Fronter')
  expect(screen.queryByText('Lead n24 from Felix Fronter')).toBeNull()
  fireEvent.scroll(screen.getByTestId('notification-list'))
  expect(await screen.findByText('Lead n24 from Felix Fronter')).toBeTruthy()
  expect(asked.at(-1)?.get('offset')).toBe('20')
})

it('opening one marks it read and goes to the Queue', async () => {
  items = [item('a', 3)]
  unread = 1
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 1 unread' }))
  fireEvent.click(await screen.findByText('Lead a from Felix Fronter'))
  expect(pushed.push).toEqual(['/closer/queue'])
  await waitFor(() => expect(reads).toEqual(['a']))
  await waitFor(() => expect(bellNamed('Notifications')).toBeTruthy())
})

it('Mark all read clears the count', async () => {
  items = [item('a', 3), item('b', 5)]
  unread = 2
  renderBell()
  fireEvent.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }))
  await screen.findByText('Lead a from Felix Fronter')
  fireEvent.click(screen.getByRole('button', { name: 'Mark all read', hidden: true }))
  await waitFor(() => expect(bellNamed('Notifications')).toBeTruthy())
  expect(screen.queryByText('(unread)')).toBeNull()
})

it('a pushed transfer counts once and shows a toast, except on the Queue', async () => {
  renderBell()
  await screen.findByRole('button', { name: 'Notifications' })
  const created = item('n1', 0)
  act(() => socket.send({ type: 'notification.created', data: created }))
  act(() => socket.send({ type: 'notification.created', data: created }))
  expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'Open queue' }))
  expect(pushed.push).toEqual(['/closer/queue'])

  // Read in another tab: the count follows.
  act(() => socket.send({ type: 'notification.read', data: { id: 'n1', read_at: new Date().toISOString() } }))
  expect(screen.getByRole('button', { name: 'Notifications' })).toBeTruthy()

  window.history.replaceState(null, '', '/closer/queue')
  act(() => socket.send({ type: 'notification.created', data: item('n2', 0) }))
  expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeTruthy()
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Open queue' })).toBeNull())
})
