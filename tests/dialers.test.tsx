import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { rest } from 'msw'
import { setupServer } from 'msw/node'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DialerDialog } from '@/components/admin/dialers/DialerDialog'
import { DialersScreen } from '@/components/admin/dialers/DialersScreen'
import { UserFormDialog } from '@/components/admin/UserFormDialog'
import { ACCESS_TOKEN_KEY, type Role } from '@/lib/auth'
import type { DialerItem, DialerTest, LinkedAgent, LinkFileCheck } from '@/lib/dialers'
import type { User } from '@/lib/users'

// The Dialers page, and the same links on the Users form, against MSW.

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => {} }),
  usePathname: () => '/admin/dialers',
}))
const signedIn = vi.hoisted(() => ({ roles: ['super_admin'] as Role[] }))
vi.mock('@/components/auth/CurrentUserProvider', () => ({
  useCurrentUser: () => ({ status: 'ready', user: { id: '8', name: 'Sam', roles: signedIn.roles } }),
}))

const dialer = (id: string, name: string, over: Partial<DialerItem> = {}): DialerItem => ({
  id,
  name,
  base_url: `https://${id}.example.com`,
  api_user: 'reports',
  active: true,
  history_from: '2026-09-01',
  closer_ingroups: ['sales'],
  sale_statuses: ['SALE'],
  fronter_statuses: ['XFER'],
  connection: 'ok',
  error_code: null,
  last_synced_at: null,
  timezone_differs: false,
  agents_seen: 10,
  agents_linked: 8,
  ...over,
})
const EAST = dialer('east', 'East dialer')
const WEST = dialer('west', 'West dialer', {
  connection: 'failing',
  error_code: 'stats.vicidial.transport_error',
})

const person = (id: string, name: string, link: LinkedAgent['link']): LinkedAgent => ({
  user_id: id,
  username: name.toLowerCase(),
  name,
  team_name: null,
  roles: ['fronter'],
  active: true,
  link,
})
const ON_EAST = { dialer_id: 'east', dialer_name: 'East dialer', vicidial_user_id: '1001', starts_on: null }

const WORKS: DialerTest = {
  ok: true,
  error_code: null,
  version: '2.14',
  timezone_differs: false,
  campaigns: [],
  ingroups: [{ id: 'transfers', calls: 192 }],
  statuses: [],
}

let sent: unknown[] = []
const record = (method: 'put' | 'post' | 'patch', path: string, answer: unknown) =>
  rest[method](path, async (req, res, ctx) => {
    sent.push(await req.json())
    return res(ctx.json(answer as Record<string, unknown>))
  })

const server = setupServer(
  rest.get('/auth/users', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/teams', (_req, res, ctx) => res(ctx.json({ items: [], total: 0 }))),
  rest.get('/admin/dialers', (_req, res, ctx) =>
    res(ctx.json({ server_ip: '203.0.113.10', items: [EAST, WEST] }))
  ),
  rest.get('/admin/dialers/unlinked', (_req, res, ctx) => res(ctx.json({ items: [] }))),
  rest.get('/admin/dialers/agents', (_req, res, ctx) =>
    res(
      ctx.json({
        items: [person('u-ann', 'Ann', ON_EAST), person('u-bob', 'Bob', null)],
        total: 2,
        limit: 20,
        offset: 0,
      })
    )
  ),
  rest.get('/admin/dialers/:id/ids', (_req, res, ctx) => res(ctx.json({ items: [] }))),
  record('put', '/admin/dialers/agents', { changed: 1 })
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  sent = []
  signedIn.roles = ['super_admin']
  window.localStorage.setItem(ACCESS_TOKEN_KEY, 'token')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  server.resetHandlers()
})

const button = (name: string | RegExp) => screen.getByRole('button', { name }) as HTMLButtonElement
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('the Dialers page', () => {
  it('shows View Only every dialer, agent and unlinked ID, with nothing to change them', async () => {
    signedIn.roles = ['viewer']
    server.use(
      rest.get('/admin/dialers/unlinked', (_req, res, ctx) =>
        res(
          ctx.json({
            items: [
              { dialer_id: 'east', dialer_name: 'East dialer', vicidial_user_id: '1009', calls: 4, last_active: null },
            ],
          })
        )
      )
    )
    render(<DialersScreen />)
    await screen.findByText('Ann')
    expect(screen.getByText('West dialer is not connected.')).toBeTruthy()
    expect(screen.getByText('1009')).toBeTruthy()
    expect(button('Download list')).toBeTruthy()
    for (const name of ['Add dialer', /^Edit /, 'Test again', 'Upload list', 'Link', /^Ignore /]) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    expect(screen.queryByLabelText("Ann's dialer")).toBeNull()
    expect(screen.queryByLabelText("Ann's dialer user ID")).toBeNull()
    expect(screen.queryByLabelText(/^Whose is 1009/)).toBeNull()
  })

  it('says what to do about a dialer it cannot reach', async () => {
    render(<DialersScreen />)
    const alert = (await screen.findByText('West dialer is not connected.')).closest('[role="alert"]')
    expect(alert?.textContent).toMatch(/ViciWhite/)
    expect(alert?.textContent).toContain('203.0.113.10')
    expect(screen.queryByText('East dialer is not connected.')).toBeNull()
  })

  it('only tests a dialer that answers again, and shows it connected without a reload', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let works = false
    server.use(
      rest.post('/admin/dialers/test', (_req, res, ctx) => {
        works = true
        return res(ctx.json(WORKS))
      }),
      rest.get('/admin/dialers', (_req, res, ctx) =>
        res(
          ctx.json({
            server_ip: null,
            items: [works ? { ...WEST, connection: 'ok', error_code: null } : WEST],
          })
        )
      )
    )
    // Any sync it asked for would be a request the server here doesn't answer, and fail.
    render(<DialersScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Test again' }))
    expect(await screen.findByText(/within 20 minutes/)).toBeTruthy()
    await act(() => vi.advanceTimersByTimeAsync(15_100))
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(screen.queryByText(/answers again/)).toBeNull()
  })

  it('tells a sync service without the key from a dialer that is down', async () => {
    const down = { ...WEST, error_code: 'dialers.password_unreadable' }
    server.use(
      record('post', '/admin/dialers/test', WORKS),
      rest.get('/admin/dialers', (_req, res, ctx) => res(ctx.json({ server_ip: null, items: [down] })))
    )
    render(<DialersScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Test again' }))
    expect(await screen.findByText(/needs to restart the sync service/)).toBeTruthy()
  })

  it('links somebody new at once, and asks why before changing an ID', async () => {
    render(<DialersScreen />)
    await screen.findByText('Ann')
    type("Bob's dialer", 'west')
    type("Bob's dialer user ID", ' 2002 ')
    fireEvent.click(button('Save changes'))
    await waitFor(() =>
      expect(sent).toEqual([
        { changes: [{ user_id: 'u-bob', dialer_id: 'west', vicidial_user_id: '2002' }] },
      ])
    )
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())

    sent = []
    type("Ann's dialer", 'west')
    fireEvent.click(button('Save changes'))
    const dialog = await screen.findByRole('dialog', { name: 'Why is it changing?' })
    const save = within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('radio', { name: /They moved/ }))
    fireEvent.change(within(dialog).getByLabelText('First day on the new one'), {
      target: { value: '2026-12-01' },
    })
    fireEvent.click(save)
    await waitFor(() =>
      expect(sent).toEqual([
        {
          changes: [
            {
              user_id: 'u-ann',
              dialer_id: 'west',
              vicidial_user_id: '1001',
              reason: 'moved',
              moved_on: '2026-12-01',
            },
          ],
        },
      ])
    )
  })

  it('offers the IDs seen on the dialer, says whose the taken ones are, and takes any other typed', async () => {
    const known = (id: string, calls: number, user: string | null) => ({
      vicidial_user_id: id,
      calls,
      last_active: null,
      user_id: user,
      ignored: id === '1099',
    })
    server.use(
      rest.get('/auth/users', (_req, res, ctx) =>
        res(ctx.json({ items: [{ id: 'u-ann', name: 'Ann', active: true, roles: [] }], total: 1 }))
      ),
      rest.get('/admin/dialers/:id/ids', (_req, res, ctx) =>
        res(
          ctx.json({
            items: [known('1001', 10, 'u-ann'), known('1002', 5, null), known('1003', 0, null), known('1099', 9, null)],
          })
        )
      )
    )
    render(<DialersScreen />)
    await screen.findByText('Bob')
    type("Bob's dialer", 'east')
    const box = screen.getByLabelText("Bob's dialer user ID")
    const list = async () =>
      (await screen.findAllByRole('option'))
        .filter((option) => option.closest('[role="listbox"]'))
        .map((option) => `${option.textContent}${option.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''}`)
    fireEvent.mouseDown(box)
    await waitFor(async () =>
      expect(await list()).toEqual([
        '10025 calls in 30 days',
        '1003No calls in 30 days',
        '1001Taken by Ann (off)',
      ])
    )
    type("Bob's dialer user ID", '1004')
    expect(await list()).toEqual(['1004Use this ID'])
    fireEvent.click(screen.getByText('Use this ID'))
    expect((box as HTMLInputElement).value).toBe('1004')

    // One just chosen for somebody else, not saved yet, is taken too.
    type("Bob's dialer user ID", '1002')
    fireEvent.blur(box)
    fireEvent.mouseDown(screen.getByLabelText("Ann's dialer user ID"))
    type("Ann's dialer user ID", '100')
    await waitFor(async () =>
      expect(await list()).toEqual([
        '100110 calls in 30 days',
        '1003No calls in 30 days',
        '1002Taken by Bob (off)',
        '100Use this ID',
      ])
    )
  })

  it('keeps unsaved changes when the filter changes, and drops one that is undone', async () => {
    render(<DialersScreen />)
    await screen.findByText('Ann')
    type("Ann's dialer user ID", '1005')
    expect(screen.getByText('1 change not saved')).toBeTruthy()
    type('Linked or not', 'true')
    await screen.findByText('Ann')
    expect((screen.getByLabelText("Ann's dialer user ID") as HTMLInputElement).value).toBe('1005')
    type("Ann's dialer user ID", '1001')
    expect(screen.queryByText('1 change not saved')).toBeNull()
  })

  it('shows what an uploaded list would change, and saves none of it while there is a problem', async () => {
    const check: LinkFileCheck = {
      file_name: 'ids.xlsx',
      rows: 2,
      new: 2,
      changed: 0,
      unchanged: 0,
      changes: [{ row: 2, username: 'ann', name: 'Ann', before: 'East dialer, 1001', after: 'West dialer, 9' }],
      problems: [{ row: 3, column: 'Dialer', message: 'There is no dialer called North.' }],
      notes: [],
    }
    let answer = check
    server.use(
      rest.post('/admin/dialers/agents/file/check', (_req, res, ctx) => res(ctx.json(answer)))
    )
    render(<DialersScreen />)
    await screen.findByText('Ann')
    fireEvent.click(button('Upload list'))
    const dialog = await screen.findByRole('dialog', { name: 'Upload list' })
    const choose = () => {
      const picker = dialog.querySelector('input[type="file"]') as HTMLInputElement
      fireEvent.change(picker, { target: { files: [new File(['x'], 'ids.xlsx')] } })
      fireEvent.click(within(dialog).getByRole('button', { name: 'Check' }))
    }
    const save = () => within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement
    choose()
    expect(await within(dialog).findByText('There is no dialer called North.')).toBeTruthy()
    expect(within(dialog).getByText('West dialer, 9')).toBeTruthy()
    expect(save().disabled).toBe(true)

    answer = { ...check, new: 1, changed: 1, problems: [] }
    choose()
    const wrong = await within(dialog).findByRole('radio', { name: /old ID was wrong/ })
    expect(save().disabled).toBe(true)
    fireEvent.click(wrong)
    expect(save().disabled).toBe(false)
  })
})

describe('the dialer dialog', () => {
  const open = (edited: DialerItem | null) =>
    render(<DialerDialog dialer={edited} serverIp={null} onClose={() => {}} onSaved={() => {}} />)

  it('saves a new dialer only once a test passed with the details it is saving', async () => {
    server.use(record('post', '/admin/dialers/test', WORKS), record('post', '/admin/dialers', EAST))
    open(null)
    type(/^Name/, 'North dialer')
    type(/^Address/, 'https://north.example.com')
    type(/^Username/, 'reports')
    type(/^Password/, 'first')
    expect(button('Add dialer').disabled).toBe(true)
    fireEvent.click(button('Test connection'))
    await screen.findByText('It works.')
    expect(button('Add dialer').disabled).toBe(false)

    type(/^Password/, 'second')
    expect(button('Add dialer').disabled).toBe(true)
    fireEvent.click(button('Test connection'))
    await screen.findByText('It works.')
    fireEvent.click(screen.getByRole('checkbox', { name: /^transfers/ }))
    fireEvent.click(button('Add dialer'))
    await waitFor(() => expect(sent.length).toBe(3))
    expect(sent[2]).toMatchObject({
      name: 'North dialer',
      api_password: 'second',
      closer_ingroups: ['transfers'],
      sale_statuses: ['SALE'],
      fronter_statuses: ['XFER', 'RAXFER'],
    })
  })

  it('names a missing campaigns_list permission, and the queues a dialer only implied', async () => {
    const answers: DialerTest[] = [
      { ...WORKS, ok: false, error_code: 'stats.vicidial.permission_denied', ingroups: [] },
      { ...WORKS, inferred_ingroups: ['transfers'] },
    ]
    server.use(
      rest.post('/admin/dialers/test', (_req, res, ctx) => res(ctx.json(answers.shift()!)))
    )
    open(null)
    type(/^Name/, 'North dialer')
    type(/^Address/, 'north.example.com')
    type(/^Username/, 'reports')
    type(/^Password/, 'first')
    fireEvent.click(button('Test connection'))
    await screen.findByText(/allow campaigns_list in the user's API allowed functions/)

    fireEvent.click(button('Test connection'))
    await screen.findByText('It works.')
    expect(screen.getByText(/not on the dialer's campaign list: transfers\./)).toBeTruthy()
  })

  it('never shows the saved password, keeps it unless replaced, and needs it for a new address', async () => {
    server.use(record('patch', '/admin/dialers/east', EAST))
    open(EAST)
    expect(screen.getByText('Saved')).toBeTruthy()
    expect(screen.queryByLabelText(/^Password/)).toBeNull()
    type(/^Name/, 'Eastern dialer')
    fireEvent.click(button('Save changes'))
    await waitFor(() => expect(sent.length).toBe(1))
    expect(sent[0]).toMatchObject({ name: 'Eastern dialer' })
    expect(sent[0]).not.toHaveProperty('api_password')
    expect(sent[0]).not.toHaveProperty('history_from')
    cleanup()

    open(EAST)
    type(/^Address/, 'https://elsewhere.example.com')
    expect(screen.getByText('Is this still the same dialer?')).toBeTruthy()
    expect(screen.getByLabelText(/^Password/)).toBeTruthy()
    expect(button('Test connection').disabled).toBe(true)
    expect(button('Save changes').disabled).toBe(true)
  })
})

describe('the Users form', () => {
  it('sends the dialer link, with why it changed, and leaves it out when untouched', async () => {
    const user: User = {
      id: 'u-ann',
      username: 'ann',
      email: null,
      name: 'Ann',
      active: true,
      roles: ['fronter'],
      created_at: '2026-01-01T00:00:00Z',
      team_id: 't-1',
      timezone: 'America/New_York',
      must_change_password: false,
      vicidial_user_id: null,
      dialer_link: ON_EAST,
    }
    server.use(record('patch', '/auth/users/u-ann', user))
    render(
      <UserFormDialog
        user={user}
        actorRoles={['super_admin']}
        isSelf={false}
        teams={[{ id: 't-1', name: 'One' }]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    )
    type('Dialer user ID', '1007')
    fireEvent.click(button('Save changes'))
    expect(await screen.findByText('Say why their dialer user ID is changing.')).toBeTruthy()
    expect(sent).toEqual([])
    fireEvent.click(screen.getByRole('radio', { name: /old ID was wrong/ }))
    fireEvent.click(button('Save changes'))
    await waitFor(() =>
      expect(sent).toEqual([
        { dialer_link: { dialer_id: 'east', vicidial_user_id: '1007', reason: 'correction' } },
      ])
    )
    cleanup()

    sent = []
    render(
      <UserFormDialog
        user={user}
        actorRoles={['super_admin']}
        isSelf={false}
        teams={[{ id: 't-1', name: 'One' }]}
        onClose={() => {}}
        onSaved={() => {}}
      />
    )
    type(/^Name/, 'Anna')
    fireEvent.click(button('Save changes'))
    await waitFor(() => expect(sent).toEqual([{ name: 'Anna' }]))
  })
})
