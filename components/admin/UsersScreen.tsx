'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Plus, Search, UserCheck, UserCog, UserMinus, Users, X } from 'lucide-react'
import { UserFormDialog } from '@/components/admin/UserFormDialog'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DataTable, type DataColumn } from '@/components/ui/DataTable'
import { Input } from '@/components/ui/Input'
import { PageShell } from '@/components/ui/PageShell'
import { Select } from '@/components/ui/Select'
import { StatCard } from '@/components/ui/StatCard'
import { AuthError, isQaManager, isReadOnly, isSuperAdmin, isTeamAdmin, seesEverything, type Role } from '@/lib/auth'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'
import { listTeams, type Team } from '@/lib/teams'
import { tokens } from '@/lib/theme'
import {
  ASSIGNABLE_ROLES,
  listUsers,
  roleLabel,
  type User,
} from '@/lib/users'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; users: User[]; teams: TeamOption[] }

/** The dialog's subject: a user to edit, null to add one, or closed. */
type Editing = { user: User | null } | null

/** All the Team column, filter and form read of a team. */
type TeamOption = Pick<Team, 'id' | 'name'>

type StaffRole = Exclude<Role, 'super_admin'>

/** Empty string = every team / role / status (no filter). */
type TeamFilter = string
type RoleFilter = '' | StaffRole
type StatusFilter = '' | 'active' | 'inactive'

const STAFF_ROLES = ASSIGNABLE_ROLES.filter(
  (role): role is StaffRole => role !== 'super_admin',
)

const ROLE_BADGE_TONE: Record<StaffRole, 'teal' | 'amber' | 'neutral' | 'red'> = {
  administrator: 'amber',
  qa_manager: 'red',
  qa_agent: 'teal',
  retention: 'amber',
  closer: 'teal',
  fronter: 'neutral',
  viewer: 'neutral',
}

/** Role filter options for the signed-in actor's scope. */
function filterableRoles(actorRoles: readonly Role[]): StaffRole[] {
  if (seesEverything(actorRoles)) return STAFF_ROLES
  if (isQaManager(actorRoles) && !isTeamAdmin(actorRoles)) {
    return STAFF_ROLES.filter((role) => role === 'qa_manager' || role === 'qa_agent')
  }
  if (isTeamAdmin(actorRoles)) {
    return STAFF_ROLES.filter(
      (role) => role === 'administrator' || role === 'closer' || role === 'fronter',
    )
  }
  return STAFF_ROLES
}

/** Rotating badge colours so each team is visually distinct in the Team column. */
const TEAM_BADGE_COLORS = [
  { fg: tokens.navy, bg: 'rgba(31, 58, 95, 0.12)' },
  { fg: tokens.status.blue, bg: 'rgba(62, 124, 177, 0.14)' },
  { fg: tokens.status.green, bg: 'rgba(79, 138, 91, 0.14)' },
  { fg: tokens.status.gold, bg: 'rgba(201, 154, 62, 0.16)' },
  { fg: '#7A5FA3', bg: 'rgba(122, 95, 163, 0.14)' },
  { fg: tokens.status.red, bg: 'rgba(181, 80, 74, 0.12)' },
] as const

function TeamBadge({ name, band }: { name: string; band: number }) {
  const color = TEAM_BADGE_COLORS[band % TEAM_BADGE_COLORS.length]
  return (
    <span
      className="inline-flex max-w-full truncate rounded-md px-2 py-0.5 text-xs font-semibold leading-[170%]"
      style={{ color: color.fg, backgroundColor: color.bg }}
    >
      {name}
    </span>
  )
}

function messageFor(err: unknown): string {
  if (err instanceof AuthError && err.status === 403) {
    return 'You no longer have access to user administration.'
  }
  if (err instanceof AuthError && err.status === 401) {
    return 'Your session has ended. Please sign in again.'
  }
  return 'Could not load the user list.'
}

function staffRoles(roles: Role[]): StaffRole[] {
  return ASSIGNABLE_ROLES.filter(
    (role): role is StaffRole => role !== 'super_admin' && roles.includes(role)
  )
}

function RoleBadges({ roles }: { roles: Role[] }) {
  const shown = staffRoles(roles)
  if (shown.length === 0) return <span className="text-slate">—</span>
  return (
    <span className="flex flex-wrap gap-1.5">
      {shown.map((role) => (
        <Badge key={role} tone={ROLE_BADGE_TONE[role]}>
          {roleLabel(role)}
        </Badge>
      ))}
    </span>
  )
}

/** Stable colour index per team key, in first-seen order after sort. */
function teamBandIndexById(users: User[]): Map<string, number> {
  const bands = new Map<string, number>()
  let next = 0
  for (const user of users) {
    const key = user.team_id ?? '__unassigned__'
    if (!bands.has(key)) {
      bands.set(key, next)
      next += 1
    }
  }
  return bands
}

function matchesSearch(user: User, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return user.name.toLowerCase().includes(q) || user.username.toLowerCase().includes(q)
}

function matchesFilters(
  user: User,
  filters: { search: string; role: RoleFilter; status: StatusFilter },
): boolean {
  if (!matchesSearch(user, filters.search)) return false
  if (filters.role && !user.roles.includes(filters.role)) return false
  if (filters.status === 'active' && !user.active) return false
  if (filters.status === 'inactive' && user.active) return false
  return true
}

/** Roster counts for the team scope — used by the quick-filter strip. */
function rosterFigures(users: User[], qaView: boolean) {
  return {
    total: users.length,
    active: users.filter((user) => user.active).length,
    inactive: users.filter((user) => !user.active).length,
    // Fourth chip: Team Admins for SA/TA, QA Agents for a QA Manager desk.
    focus: users.filter((user) =>
      qaView ? user.roles.includes('qa_agent') : user.roles.includes('administrator'),
    ).length,
  }
}

/** Removable active-filter pill under the toolbar (HubSpot filter bar). */
function ActiveFilterChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      onClick={onRemove}
      className="inline-flex items-center gap-1.5 rounded-md border-hairline border-slate bg-shop-floor px-2.5 py-1 text-xs font-medium leading-[170%] text-ink hover:border-navy hover:text-navy"
    >
      {label}
      <X className="h-3.5 w-3.5 shrink-0 text-slate" strokeWidth={2} aria-hidden />
      <span className="sr-only">Remove filter</span>
    </button>
  )
}

export function UsersScreen() {
  const { user: signedIn, refresh: refreshSignedIn } = useCurrentUser()
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [editing, setEditing] = useState<Editing>(null)
  // Bumped to read the list again — after adding someone, or changing one.
  const [reloads, setReloads] = useState(0)
  const [teamFilter, setTeamFilter] = useState<TeamFilter>('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [search, setSearch] = useState('')
  // View Only reads the Super Admin's roster, with no way to add or change anyone.
  const saView = Boolean(signedIn && seesEverything(signedIn.roles))
  const readOnly = Boolean(signedIn && isReadOnly(signedIn.roles))
  // QA Manager desk (not also a Team Admin / SA) — narrower list and create ceiling.
  const qaView = Boolean(
    signedIn && isQaManager(signedIn.roles) && !isSuperAdmin(signedIn.roles) && !isTeamAdmin(signedIn.roles),
  )
  // Only a Super Admin's list spans teams: QA staff have none, and a Team Admin has their own.
  const seesTeams = saView
  const roleOptions = signedIn ? filterableRoles(signedIn.roles) : STAFF_ROLES

  useEffect(() => {
    let cancelled = false

    waitForMocking()
      .then(() =>
        withSession(async (token) => {
          const list = await listUsers(token, {
            teamId: seesTeams && teamFilter ? teamFilter : null,
          })
          // Team names label the Super Admin's Team column, filter and picker.
          const teams: TeamOption[] = saView ? (await listTeams(token)).items : []
          return { list, teams }
        })
      )
      .then(({ list, teams }) => {
        // Super Admin rows are not managed from this tab.
        const users = list.items.filter((user) => !user.roles.includes('super_admin'))
        if (!cancelled) setLoad({ status: 'ready', users, teams })
      })
      .catch((err) => {
        if (!cancelled) setLoad({ status: 'error', message: messageFor(err) })
      })

    return () => {
      cancelled = true
    }
  }, [reloads, saView, qaView, seesTeams, teamFilter])

  const isSelf = (user: User) => user.id === signedIn?.id

  const teamNameById = useMemo(
    () =>
      load.status === 'ready'
        ? new Map(load.teams.map((team) => [team.id, team.name]))
        : new Map<string, string>(),
    [load],
  )

  const sortedUsers = useMemo(() => {
    if (load.status !== 'ready') return []
    const rows = load.users
    if (!seesTeams) {
      return [...rows].sort((a, b) => a.name.localeCompare(b.name))
    }
    return [...rows].sort((a, b) => {
      const aName = a.team_id ? (teamNameById.get(a.team_id) ?? '') : 'zzz'
      const bName = b.team_id ? (teamNameById.get(b.team_id) ?? '') : 'zzz'
      const byTeam = aName.localeCompare(bName)
      if (byTeam !== 0) return byTeam
      return a.name.localeCompare(b.name)
    })
  }, [load, seesTeams, teamNameById])

  // Quick-filter counts stay on the team-scoped roster so picking a view never
  // zeroes out the other chips the way filtered-table stats would.
  const figures = useMemo(() => rosterFigures(sortedUsers, qaView), [sortedUsers, qaView])

  const visibleUsers = useMemo(
    () =>
      sortedUsers.filter((user) =>
        matchesFilters(user, { search, role: roleFilter, status: statusFilter }),
      ),
    [sortedUsers, search, roleFilter, statusFilter],
  )

  const filtersActive = Boolean(search.trim() || roleFilter || statusFilter || teamFilter)

  function clearFilters() {
    setSearch('')
    setRoleFilter('')
    setStatusFilter('')
    setTeamFilter('')
  }

  const focusRole: StaffRole = qaView ? 'qa_agent' : 'administrator'

  /** HubSpot view chips: one dimension at a time for status / focus role. */
  function selectView(view: 'all' | 'active' | 'inactive' | 'focus') {
    setSearch('')
    if (view === 'all') {
      setRoleFilter('')
      setStatusFilter('')
      return
    }
    if (view === 'focus') {
      setRoleFilter(focusRole)
      setStatusFilter('')
      return
    }
    setRoleFilter('')
    setStatusFilter(view)
  }

  // null when role + status are combined in a way that isn't one of the views.
  const activeView: 'all' | 'active' | 'inactive' | 'focus' | null =
    roleFilter === focusRole && !statusFilter
      ? 'focus'
      : statusFilter === 'active' && !roleFilter
        ? 'active'
        : statusFilter === 'inactive' && !roleFilter
          ? 'inactive'
          : !roleFilter && !statusFilter
            ? 'all'
            : null

  const teamBands = useMemo(() => teamBandIndexById(visibleUsers), [visibleUsers])

  const columns: DataColumn<User>[] = [
    { id: 'name', header: 'Name', render: (user) => user.name },
    {
      id: 'username',
      header: 'Username',
      render: (user) => <span className="break-all">{user.username}</span>,
    },
    {
      id: 'roles',
      header: 'Role',
      render: (user) => <RoleBadges roles={user.roles} />,
    },
    ...(seesTeams
      ? [
          {
            id: 'team_name',
            header: 'Team',
            render: (user: User) => {
              if (!user.team_id) {
                return <span className="text-slate">—</span>
              }
              return (
                <TeamBadge
                  name={teamNameById.get(user.team_id) ?? 'Unknown team'}
                  band={teamBands.get(user.team_id) ?? 0}
                />
              )
            },
          } satisfies DataColumn<User>,
        ]
      : []),
    {
      id: 'status',
      header: 'Status',
      render: (user) =>
        user.active ? (
          <Badge tone="done" dot>
            Active
          </Badge>
        ) : (
          <Badge>Inactive</Badge>
        ),
    },
    ...(readOnly
      ? []
      : [
          {
            id: 'actions',
            header: 'Actions',
            align: 'right',
            render: (user: User) => (
              <button
                type="button"
                onClick={() => setEditing({ user })}
                className="font-medium text-navy underline hover:text-black"
              >
                Edit<span className="sr-only"> {user.name}</span>
              </button>
            ),
          } satisfies DataColumn<User>,
        ]),
  ]

  const activeFilterChips: { key: string; label: string; clear: () => void }[] = []
  if (roleFilter) {
    activeFilterChips.push({
      key: 'role',
      label: `Role: ${roleLabel(roleFilter)}`,
      clear: () => setRoleFilter(''),
    })
  }
  if (statusFilter) {
    activeFilterChips.push({
      key: 'status',
      label: `Status: ${statusFilter === 'active' ? 'Active' : 'Inactive'}`,
      clear: () => setStatusFilter(''),
    })
  }
  if (teamFilter && load.status === 'ready') {
    activeFilterChips.push({
      key: 'team',
      label: `Team: ${teamNameById.get(teamFilter) ?? 'Unknown'}`,
      clear: () => setTeamFilter(''),
    })
  }
  if (search.trim()) {
    activeFilterChips.push({
      key: 'search',
      label: `Search: ${search.trim()}`,
      clear: () => setSearch(''),
    })
  }

  return (
    <PageShell title="Users">
      {load.status === 'loading' && (
        <p className="rounded-xl border-hairline border-slate bg-white px-4 py-10 text-center text-sm text-slate">
          Loading users…
        </p>
      )}

      {load.status === 'error' && <Alert>{load.message}</Alert>}

      {load.status === 'ready' && (
        <div className="flex flex-1 flex-col gap-5">
          <div
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
            role="toolbar"
            aria-label="User views"
          >
            <StatCard
              label="Total users"
              count={figures.total}
              icon={<Users color={tokens.slate} strokeWidth={2} aria-hidden />}
              selected={activeView === 'all'}
              onClick={() => selectView('all')}
            />
            <StatCard
              label="Active"
              count={figures.active}
              icon={
                <UserCheck
                  color={figures.active > 0 ? tokens.status.bayGreen : tokens.slate}
                  strokeWidth={2}
                  aria-hidden
                />
              }
              selected={activeView === 'active'}
              onClick={() => selectView('active')}
            />
            <StatCard
              label="Inactive"
              count={figures.inactive}
              icon={
                <UserMinus
                  color={figures.inactive > 0 ? tokens.status.gold : tokens.slate}
                  strokeWidth={2}
                  aria-hidden
                />
              }
              selected={activeView === 'inactive'}
              onClick={() => selectView('inactive')}
            />
            <StatCard
              label={qaView ? 'QA agents' : 'Team admins'}
              count={figures.focus}
              icon={<UserCog color={tokens.slate} strokeWidth={2} aria-hidden />}
              selected={activeView === 'focus'}
              onClick={() => selectView('focus')}
            />
          </div>

          <DataTable
            // Remount when discrete filters change so paging resets. Search is
            // left out — putting it in the key remounted the field each keystroke.
            key={`${teamFilter}|${roleFilter}|${statusFilter}`}
            title="All Users"
            ariaLabel="All users"
            rows={visibleUsers}
            columns={columns}
            getRowId={(user) => user.id}
            emptyMessage={
              filtersActive ? 'No users match these filters.' : 'No users yet.'
            }
            pageSize={10}
            actions={
              readOnly ? undefined : (
                <div className="w-[140px]">
                  <Button size="small" onClick={() => setEditing({ user: null })}>
                    <span className="flex items-center justify-center gap-2">
                      <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
                      Add User
                    </span>
                  </Button>
                </div>
              )
            }
            toolbar={
              <div className="flex flex-col gap-3">
                {/* Search leads; property filters sit to the right — CRM index toolbar. */}
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                  <div className="min-w-0 flex-1">
                    <Input
                      // size="small"
                      aria-label="Search by name or username"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search by name or username"
                      autoComplete="off"
                      startAdornment={
                        <Search className="h-4 w-4 text-slate" strokeWidth={2} aria-hidden />
                      }
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-[148px]">
                      <Select
                        size="small"
                        value={roleFilter}
                        aria-label="Filter by role"
                        onChange={(event) => setRoleFilter(event.target.value as RoleFilter)}
                      >
                        <option value="">All roles</option>
                        {roleOptions.map((role) => (
                          <option key={role} value={role}>
                            {roleLabel(role)}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="w-[140px]">
                      <Select
                        size="small"
                        value={statusFilter}
                        aria-label="Filter by status"
                        onChange={(event) =>
                          setStatusFilter(event.target.value as StatusFilter)
                        }
                      >
                        <option value="">All statuses</option>
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                      </Select>
                    </div>
                    {seesTeams && (
                      <div className="w-[168px]">
                        <Select
                          size="small"
                          value={teamFilter}
                          aria-label="Filter by team"
                          onChange={(event) => setTeamFilter(event.target.value)}
                        >
                          <option value="">All teams</option>
                          {[...load.teams]
                            .sort((a, b) => a.name.localeCompare(b.name))
                            .map((team) => (
                              <option key={team.id} value={team.id}>
                                {team.name}
                              </option>
                            ))}
                        </Select>
                      </div>
                    )}
                  </div>
                </div>

                {filtersActive && (
                  <div className="flex flex-wrap items-center gap-2">
                    {activeFilterChips.map((chip) => (
                      <ActiveFilterChip
                        key={chip.key}
                        label={chip.label}
                        onRemove={chip.clear}
                      />
                    ))}
                    <span className="text-xs tabular-nums text-slate">
                      {visibleUsers.length}{' '}
                      {visibleUsers.length === 1 ? 'result' : 'results'}
                    </span>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="ml-auto text-xs font-medium text-navy hover:underline"
                    >
                      Clear all
                    </button>
                  </div>
                )}
              </div>
            }
          />
        </div>
      )}

      {editing && signedIn && load.status === 'ready' && (
        <UserFormDialog
          user={editing.user}
          actorRoles={signedIn.roles}
          isSelf={Boolean(editing.user && isSelf(editing.user))}
          teams={load.teams}
          onClose={() => setEditing(null)}
          onSaved={() => {
            // Their own name or roles may have changed; the sidebar shows both.
            if (editing.user && isSelf(editing.user)) void refreshSignedIn()
            setEditing(null)
            setReloads((count) => count + 1)
          }}
        />
      )}
    </PageShell>
  )
}
