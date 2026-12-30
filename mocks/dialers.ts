import { rest } from 'msw'
import type { Role } from '../lib/auth'
import type { DialerItem, LinkChange, LinkFileCheck } from '../lib/dialers'
import { DIALER_CODE, dialerToday } from '../lib/vicidialStats'

// Mock of `/admin/dialers/*`, over the mock users, whose dialer and ID it keeps
// on the users themselves so the Users form, this page and the stats agree.
//
// Three dialers: East and West answer, South is blocked by its firewall. Test
// connection answers by the address: one with "down" in it does not answer, one
// with "denied" refuses the sign-in, and any other works.

export type MockDialerPerson = {
  id: string
  username: string
  name: string
  roles: Role[]
  team_id: string | null
  active: boolean
  vicidial_user_id?: string | null
  dialer_id?: string | null
  dialer_since?: string | null
}

type Context = {
  actor: (authorization: string | null) => { roles: Role[] } | undefined
  people: () => MockDialerPerson[]
  teams: () => { id: string; name: string }[]
}

export const EAST = 'd1a1e000-0000-4000-8000-000000000001'
export const WEST = 'd1a1e000-0000-4000-8000-000000000002'
export const SOUTH = 'd1a1e000-0000-4000-8000-000000000003'

const HOUR = 60 * 60 * 1000
const shift = (by: number) => {
  const day = new Date(`${dialerToday()}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + by)
  return day.toISOString().slice(0, 10)
}

const base = (id: string, name: string, host: string): DialerItem => ({
  id,
  name,
  base_url: `https://${host}.example.com/vicidial/non_agent_api.php`,
  api_user: 'crmreports',
  active: true,
  history_from: shift(-89),
  closer_ingroups: ['sales'],
  sale_statuses: ['SALE', 'PSALE'],
  fronter_statuses: ['XFER', 'RAXFER'],
  connection: 'ok',
  error_code: null,
  last_synced_at: null,
  timezone_differs: false,
  agents_seen: 0,
  agents_linked: 0,
})

export const MOCK_DIALERS: DialerItem[] = [
  base(EAST, 'East dialer', 'east'),
  base(WEST, 'West dialer', 'west'),
  {
    ...base(SOUTH, 'South dialer', 'south-down'),
    connection: 'failing',
    error_code: 'stats.vicidial.transport_error',
  },
]

/** Dialer users seen taking calls, besides the linked ones. */
const SEEN: Record<string, { id: string; calls: number }[]> = {
  [EAST]: [
    { id: '1009', calls: 214 },
    { id: '1010', calls: 88 },
  ],
  [WEST]: [{ id: '2001', calls: 41 }],
}
const IGNORED = new Set<string>()

/** The link the API would send for somebody, or null. IDs seeded without a dialer are on East. */
export function mockLink(person: MockDialerPerson) {
  if (!person.vicidial_user_id) return null
  const dialerId = person.dialer_id ?? (['1003', '1004'].includes(person.vicidial_user_id) ? WEST : EAST)
  return {
    dialer_id: dialerId,
    dialer_name: MOCK_DIALERS.find(({ id }) => id === dialerId)?.name ?? 'Dialer',
    vicidial_user_id: person.vicidial_user_id,
    starts_on: person.dialer_since ?? null,
  }
}

type Refusal = { status: number; body: { detail: string; code: string } }
const refuse = (status: number, detail: string, code: string): Refusal => ({ status, body: { detail, code } })

/** Why these links can't be saved, as the API answers, or null. */
export function mockLinkRefusal(people: MockDialerPerson[], changes: LinkChange[]): Refusal | null {
  const after = new Map(people.map((person) => [person.id, mockLink(person)]))
  for (const change of changes) {
    const was = after.get(change.user_id)
    const { dialer_id, vicidial_user_id } = change
    const unlink = !dialer_id || !vicidial_user_id
    if (!unlink && !DIALER_CODE.test(vicidial_user_id)) {
      return refuse(422, 'Use up to 20 letters, numbers, dashes or underscores.', 'validation_error')
    }
    const same = was && was.dialer_id === dialer_id && was.vicidial_user_id === vicidial_user_id
    if (was && !unlink && !same && !change.reason) {
      return refuse(422, 'Say whether they moved or the old ID was wrong.', 'dialer_agent.reason_required')
    }
    after.set(
      change.user_id,
      unlink ? null : { dialer_id, dialer_name: '', vicidial_user_id, starts_on: null }
    )
  }
  const held = new Map<string, string>()
  for (const [userId, link] of after) {
    if (!link) continue
    const key = `${link.dialer_id}:${link.vicidial_user_id}`
    const other = held.get(key)
    if (other) {
      const name = people.find(({ id }) => id === (changes.some((c) => c.user_id === other) ? userId : other))?.name
      return refuse(409, `${link.vicidial_user_id} on that dialer already belongs to ${name}.`, 'dialer_agent.taken')
    }
    held.set(key, userId)
  }
  return null
}

export function setMockLink(person: MockDialerPerson, change: LinkChange) {
  const was = mockLink(person)
  if (was?.dialer_id === change.dialer_id && was?.vicidial_user_id === change.vicidial_user_id) return
  person.vicidial_user_id = change.dialer_id ? change.vicidial_user_id : null
  person.dialer_id = change.dialer_id
  person.dialer_since = change.reason === 'moved' ? (change.moved_on ?? dialerToday()) : (change.starts_on ?? null)
}

export function dialerHandlers(ctx: Context) {
  const gate = (headers: Headers): Refusal | null => {
    const actor = ctx.actor(headers.get('authorization'))
    if (!actor) return refuse(401, 'Could not validate credentials', 'auth.not_authenticated')
    return actor.roles.includes('super_admin') ? null : refuse(403, 'Insufficient permission', 'auth.forbidden')
  }
  const linked = () =>
    ctx.people().flatMap((person) => {
      const link = mockLink(person)
      return link ? [{ person, link }] : []
    })
  const ids = (dialerId: string) => {
    const mine = linked().filter(({ link }) => link.dialer_id === dialerId)
    const seen = [
      ...mine.map(({ link }, index) => ({ id: link.vicidial_user_id, calls: 300 - index * 20 })),
      ...(SEEN[dialerId] ?? []),
    ]
    return [...new Map(seen.map((each) => [each.id, each])).values()].map(({ id, calls }) => ({
      vicidial_user_id: id,
      calls,
      last_active: shift(-1),
      user_id: mine.find(({ link }) => link.vicidial_user_id === id)?.person.id ?? null,
      ignored: IGNORED.has(`${dialerId}:${id}`),
    }))
  }
  const item = (dialer: DialerItem): DialerItem => {
    const seen = ids(dialer.id)
    return {
      ...dialer,
      connection: !dialer.active ? 'off' : dialer.connection,
      last_synced_at: new Date(
        dialer.connection === 'failing' ? Date.now() - 5 * HOUR : Math.floor(Date.now() / (HOUR / 4)) * (HOUR / 4)
      ).toISOString(),
      agents_seen: seen.length,
      agents_linked: seen.filter(({ user_id }) => user_id).length,
    }
  }

  return [
    rest.get('/admin/dialers', (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      return res(c.json({ server_ip: '203.0.113.10', items: MOCK_DIALERS.map(item) }))
    }),

    rest.post('/admin/dialers/test', async (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const { base_url } = (await req.json()) as { base_url: string }
      const error_code = base_url.includes('down')
        ? 'stats.vicidial.transport_error'
        : base_url.includes('denied')
          ? 'stats.vicidial.auth_failed'
          : base_url.includes('nolist')
            ? 'stats.vicidial.permission_denied'
            : null
      return res(
        c.delay(600),
        c.json({
          ok: !error_code,
          error_code,
          version: error_code ? null : '2.14-205',
          timezone_differs: false,
          campaigns: error_code ? [] : ['1001', '1002'],
          // An address with "standard" stands for a dialer whose stats leave out the group type.
          inferred_ingroups: !error_code && base_url.includes('standard') ? ['localtransfer', 'sales'] : [],
          ingroups: error_code
            ? []
            : [
                { id: 'localtransfer', calls: 192 },
                { id: 'sales', calls: 0 },
              ],
          statuses: error_code
            ? []
            : [
                { code: 'RAXFER', calls: 1952 },
                { code: 'XFER', calls: 1168 },
                { code: 'NI', calls: 640 },
                { code: 'SALE', calls: 25 },
              ],
        })
      )
    }),

    rest.post('/admin/dialers', async (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const { api_password: _, ...fields } = (await req.json()) as DialerItem & { api_password: string }
      if (MOCK_DIALERS.some(({ name }) => name === fields.name)) {
        const detail = 'Another dialer has that name.'
        return res(
          c.status(409),
          c.json({ detail, code: 'dialer.name_taken', fields: [{ field: 'name', in: 'body', message: detail }] })
        )
      }
      const id = `d1a1e000-0000-4000-8000-00000000000${MOCK_DIALERS.length + 1}`
      const added: DialerItem = { ...base(id, '', ''), ...fields, connection: 'pending' }
      MOCK_DIALERS.push(added)
      return res(c.status(201), c.json({ ...item(added), last_synced_at: null }))
    }),

    // Before the routes that take a dialer's id, which would read these as one.
    rest.get('/admin/dialers/agents', (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const asked = (name: string) => req.url.searchParams.get(name) ?? ''
      const search = asked('search').toLowerCase()
      const teamName = new Map(ctx.teams().map(({ id, name }) => [id, name]))
      const rows = ctx
        .people()
        .map((person) => ({ person, link: mockLink(person) }))
        .filter(
          ({ person, link }) =>
            (link || (person.active && person.roles.some((role) => role === 'fronter' || role === 'closer'))) &&
            (!asked('dialer_id') || link?.dialer_id === asked('dialer_id')) &&
            (!asked('team_id') || person.team_id === asked('team_id')) &&
            (!asked('linked') || Boolean(link) === (asked('linked') === 'true')) &&
            (!search ||
              [person.name, person.username, link?.vicidial_user_id ?? ''].some((text) =>
                text.toLowerCase().includes(search)
              ))
        )
        .sort((a, b) => a.person.name.localeCompare(b.person.name))
      const limit = Number(asked('limit') || 20)
      const offset = Number(asked('offset') || 0)
      return res(
        c.json({
          items: rows.slice(offset, offset + limit).map(({ person, link }) => ({
            user_id: person.id,
            username: person.username,
            name: person.name,
            team_name: teamName.get(person.team_id ?? '') ?? null,
            roles: person.roles,
            active: person.active,
            link,
          })),
          total: rows.length,
          limit,
          offset,
        })
      )
    }),

    rest.put('/admin/dialers/agents', async (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const { changes } = (await req.json()) as { changes: LinkChange[] }
      const wrong = mockLinkRefusal(ctx.people(), changes)
      if (wrong) return res(c.status(wrong.status), c.json(wrong.body))
      for (const change of changes) {
        const person = ctx.people().find(({ id }) => id === change.user_id)
        if (person) setMockLink(person, change)
      }
      return res(c.json({ changed: changes.length }))
    }),

    rest.get('/admin/dialers/unlinked', (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      return res(
        c.json({
          items: MOCK_DIALERS.flatMap((dialer) =>
            ids(dialer.id)
              .filter(({ user_id, ignored }) => !user_id && !ignored)
              .map(({ vicidial_user_id, calls, last_active }) => ({
                dialer_id: dialer.id,
                dialer_name: dialer.name,
                vicidial_user_id,
                calls,
                last_active,
              }))
          ),
        })
      )
    }),

    rest.get('/admin/dialers/agents/file', (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      // Not a real workbook: the API builds that.
      return res(c.body('Username,Name,Dialer,Dialer user ID\r\n'))
    }),

    // A sample answer: the mock does not unpack the file.
    ...(['/check', ''] as const).map((step) =>
      rest.post(`/admin/dialers/agents/file${step}`, async (req, res, c) => {
        const refused = gate(req.headers)
        if (refused) return res(c.status(refused.status), c.json(refused.body))
        const people = ctx.people().filter(({ active, roles }) => active && roles.includes('fronter'))
        const [first] = people
        const check: LinkFileCheck = {
          file_name: 'dialer-user-ids.xlsx',
          rows: people.length,
          new: 1,
          changed: 1,
          unchanged: Math.max(0, people.length - 2),
          changes: [
            { row: 2, username: first.username, name: first.name, before: 'East dialer, 1001', after: 'West dialer, 2101' },
            { row: 3, username: 'both', name: people.at(-1)?.name ?? '', before: null, after: 'East dialer, 1010' },
          ],
          problems: [],
          notes: [],
        }
        return res(c.json(check))
      })
    ),

    rest.patch('/admin/dialers/:dialerId', async (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const dialer = MOCK_DIALERS.find(({ id }) => id === req.params.dialerId)
      if (!dialer) return res(c.status(404), c.json({ detail: 'no such dialer', code: 'dialer.not_found' }))
      const { api_password: _, ...fields } = (await req.json()) as Partial<DialerItem> & { api_password?: string }
      Object.assign(dialer, fields)
      return res(c.json(item(dialer)))
    }),

    rest.get('/admin/dialers/:dialerId/ids', (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      return res(c.json({ items: ids(String(req.params.dialerId)) }))
    }),

    rest.put('/admin/dialers/:dialerId/ignored/:vicidialUserId', async (req, res, c) => {
      const refused = gate(req.headers)
      if (refused) return res(c.status(refused.status), c.json(refused.body))
      const { ignored } = (await req.json()) as { ignored: boolean }
      const key = `${req.params.dialerId}:${req.params.vicidialUserId}`
      if (ignored) IGNORED.add(key)
      else IGNORED.delete(key)
      return res(c.status(204))
    }),
  ]
}
