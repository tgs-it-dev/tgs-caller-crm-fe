'use client'

import { useId, useState, type FormEvent } from 'react'
import MuiAlert from '@mui/material/Alert'
import { Eye, EyeOff } from 'lucide-react'
import { ResetPasswordFields, useResetPassword } from '@/components/admin/ResetPassword'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { AuthError, isQaManager, isSuperAdmin, isTeamAdmin, type Role } from '@/lib/auth'
import { newPasswordProblem } from '@/lib/passwords'
import { can } from '@/lib/permissions'
import { withSession } from '@/lib/session'
import type { Team } from '@/lib/teams'
import { listAvailableClosers } from '@/lib/transfers'
import {
  createUser,
  grantableRoles,
  roleLabel,
  updateUser,
  type User,
  type UserPatch,
} from '@/lib/users'
import { DIALER_CODE, VICIDIAL_STATS_ENABLED } from '@/lib/vicidialStats'

/** Copy for the codes whose own wording is written for an API, not a person. */
const FIELD_COPY: Record<string, string> = {
  'user.already_exists': 'That username is already taken.',
  'user.already_exists:email': 'Another account already uses that email.',
  'user.unknown_roles': 'That is not a role this console can assign.',
  'user.team_required': 'Choose a team.',
  'team.super_admin_forbidden': 'Super Admin accounts are not assigned to a team.',
}

/** The API's rule. It lowercases what it stores, so either case is fine here. */
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,64}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function bannerFor(err: AuthError): string {
  if (err.code === 'user.cannot_demote_self') {
    return 'You cannot remove your own elevated role or deactivate yourself.'
  }
  if (err.code === 'user.grant_forbidden') {
    return 'You cannot grant that role, or assign it on another team.'
  }
  if (err.code === 'user.not_found') return 'That user no longer exists.'
  if (err.code === 'team.not_found') return 'That team no longer exists. Reload and try again.'
  if (err.code === 'team.super_admin_forbidden') {
    return 'Super Admin accounts are not assigned to a team.'
  }
  if (err.status === 403) {
    return 'You cannot grant that role, or you no longer have access to user administration.'
  }
  if (err.status === 401) return 'Your session has ended. Please sign in again.'
  return err.message
}

const sameRoles = (a: Role[], b: Role[]) =>
  a.length === b.length && a.every((role) => b.includes(role))

/** These cover every team, so an account holding one has no team and no other role. */
const COMPANY_WIDE: readonly Role[] = ['super_admin', 'qa_manager', 'qa_agent']
/** Whether an account has a team turns on these, so they are set only when it is made. */
const FIXED_AT_CREATION: readonly Role[] = ['qa_manager', 'qa_agent']
/** The roles that work one team's leads, so whoever holds one is on that team. */
const TEAM_ROLES: readonly Role[] = ['fronter', 'closer', 'administrator']

const holdsTeamRole = (roles: readonly Role[]) => roles.some((role) => TEAM_ROLES.includes(role))

/**
 * Whether an account holding these roles is on a team, as the API decides it.
 * Retention works every team's policies, so it decides nothing: on its own the
 * account has no team, and with a team role it is on that role's team.
 */
function needsTeam(roles: readonly Role[]): boolean {
  return holdsTeamRole(roles) && !roles.some((role) => COMPANY_WIDE.includes(role))
}

/** Offers waiting on this closer, or 0 when that cannot be read, so a save is never blocked. */
async function waitingFor(user: User): Promise<number> {
  try {
    const closers = await withSession((token) => listAvailableClosers(token))
    return closers.find((row) => row.user_id === user.id)?.waiting ?? 0
  } catch {
    return 0
  }
}

export function UserFormDialog({
  user,
  actorRoles,
  isSelf,
  teams,
  onClose,
  onSaved,
}: {
  /** The user being edited, or null to add one. */
  user: User | null
  /** Signed-in roles — Super Admin, Team Admin and QA Manager get different ceilings. */
  actorRoles: Role[]
  /** This is the signed-in admin's own account. */
  isSelf: boolean
  /**
   * The teams to pick from. A Super Admin picks one when creating and may change
   * it when editing, except for a super_admin, qa_manager or qa_agent account, or
   * Retention on its own, which has none. A QA Manager only ever creates QA
   * Agents, so never picks one.
   * A Team Admin leaves `team_id` out and the API pins the account to their own team.
   */
  teams: Pick<Team, 'id' | 'name'>[]
  onClose: () => void
  onSaved: () => void
}) {
  const formId = useId()
  const offerable = grantableRoles(actorRoles)
  const canPickTeam = isSuperAdmin(actorRoles)
  const qaManagerOnly = isQaManager(actorRoles) && !isSuperAdmin(actorRoles) && !isTeamAdmin(actorRoles)
  const startingTeam = user?.team_id ?? ''
  const [name, setName] = useState(user?.name ?? '')
  const [username, setUsername] = useState(user?.username ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const startingDialerId = user?.vicidial_user_id ?? ''
  const [dialerId, setDialerId] = useState(startingDialerId)
  // Keep the full set so an edit cannot strip roles the actor is not allowed
  // to grant (those checkboxes are simply not offered). QA Manager create
  // defaults to qa_agent — that is the only role they may grant.
  const [roles, setRoles] = useState<Role[]>(
    user?.roles ?? (qaManagerOnly ? ['qa_agent'] : []),
  )
  const [active, setActive] = useState(user?.active ?? true)
  const [teamId, setTeamId] = useState(startingTeam)
  const creatingSuperAdmin = !user && roles.includes('super_admin')
  const companyWide = roles.some((role) => COMPANY_WIDE.includes(role))
  // Retention on its own covers every team; with a team role it takes that role's team.
  const retentionOnly = roles.includes('retention') && !holdsTeamRole(roles)
  // Picking or changing someone's team is the Super Admin's.
  const showTeamField = !companyWide && !retentionOnly && canPickTeam
  // On create, and on an edit giving a team role to an account that had no team.
  const mustPickTeam = showTeamField && (!user || !needsTeam(user.roles))
  // Saving Retention on its own takes the account off the team it is on.
  const leavingTeam =
    canPickTeam && retentionOnly && startingTeam
      ? (teams.find((team) => team.id === startingTeam)?.name ?? 'their team')
      : null
  // Whoever holds the email can reset the password, so only the Super Admin,
  // who resets passwords, gives or changes one. Everyone else adds by username.
  const showEmailField = canPickTeam
  // Links the account to its figures in VICIdial stats; whoever may configure those sets it.
  // Behind the same flag as the page: until the API stores it, a save would drop it unsaid.
  const showDialerField = VICIDIAL_STATS_ENABLED && can(actorRoles, 'stats.vicidial.config')
  const strands =
    Boolean(user?.active && user.roles.includes('closer')) &&
    (!active || !roles.includes('closer') || (showTeamField && Boolean(teamId) && teamId !== startingTeam))
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Shown once before a save that leaves a closer's waiting offers with nobody to take them.
  const [strandWarning, setStrandWarning] = useState<string | null>(null)
  // A Super Admin editing someone can switch this dialog to set their password.
  const canResetPassword = Boolean(user) && canPickTeam
  const resetFormId = useId()
  const [view, setView] = useState<'edit' | 'reset'>('edit')
  const [passwordReset, setPasswordReset] = useState(false)
  const reset = useResetPassword(user?.id ?? null, () => {
    setPasswordReset(true)
    setView('edit')
  })

  function roleLocked(role: Role): boolean {
    // A QA or Retention account's roles stay as they are, and nobody else becomes one.
    if (user && FIXED_AT_CREATION.some((fixed) => role === fixed || user.roles.includes(fixed))) {
      return true
    }
    // Only lock the elevated role the actor themselves holds — SA ≠ Team Admin ≠ QA Manager.
    if (!isSelf) return false
    if (role === 'super_admin') return isSuperAdmin(actorRoles)
    if (role === 'administrator') return isTeamAdmin(actorRoles)
    if (role === 'qa_manager') return isQaManager(actorRoles)
    return false
  }

  /** What can be answered without asking the server. */
  function checkHere(): Record<string, string> {
    const found: Record<string, string> = {}
    if (!name.trim()) found.name = 'Enter a name.'
    if (roles.length === 0) found.roles = 'Choose at least one role.'
    if (!user && !USERNAME_PATTERN.test(username.trim())) {
      found.username = 'Use 3 to 64 letters, numbers, dots, dashes or underscores.'
    }
    if (showEmailField && email.trim() && !EMAIL_PATTERN.test(email.trim())) {
      found.email = 'Enter a valid email address.'
    }
    if (showDialerField && dialerId.trim() && !DIALER_CODE.test(dialerId.trim())) {
      found.vicidial_user_id = 'Use up to 20 letters, numbers, dashes or underscores.'
    }
    // Super Admin must name the team on create; Team Admin may omit it.
    if (mustPickTeam && !teamId) found.team_id = 'Choose a team.'
    // Retention on its own has no team, so only a Super Admin leaves an account with just that.
    if (retentionOnly && !isSuperAdmin(actorRoles)) {
      found.roles = 'Keep Fronter or Closer. Only a Super Admin can make an account Retention only.'
    }
    // Keyed `password` so its own 422 lands on this same input.
    if (!user) {
      const problem = newPasswordProblem(password)
      if (problem) found.password = problem
    }
    return found
  }

  /** Put the server's answer where it belongs: on the input it names, or up top. */
  function showFailure(err: unknown) {
    if (!(err instanceof AuthError)) {
      setBanner('Something went wrong. Please try again.')
      return
    }
    if (err.code === 'user.vicidial_user_id_taken') {
      setProblems({ vicidial_user_id: 'Another account already uses that dialer user ID.' })
      return
    }
    const named = err.fields.filter((field) => field.field)
    if (named.length > 0) {
      setProblems(
        Object.fromEntries(
          named.map((field) => [
            field.field as string,
            FIELD_COPY[`${err.code}:${field.field}`] ?? FIELD_COPY[err.code] ?? field.message,
          ])
        )
      )
      return
    }
    setBanner(bannerFor(err))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    const found = checkHere()
    setProblems(found)
    setBanner(null)
    if (Object.keys(found).length > 0) return

    setSaving(true)
    try {
      if (user) {
        // Only what moved: every field of the patch is optional to the API.
        const patch: UserPatch = {}
        if (name !== user.name) patch.name = name
        if (!sameRoles(roles, user.roles)) patch.roles = roles
        if (active !== user.active) patch.active = active
        if (showTeamField && teamId && teamId !== startingTeam) patch.team_id = teamId
        if (showEmailField && email.trim() !== (user.email ?? '')) {
          patch.email = email.trim() || null
        }
        if (showDialerField && dialerId.trim() !== startingDialerId) {
          patch.vicidial_user_id = dialerId.trim() || null
        }
        if (strands && !strandWarning) {
          const waiting = await waitingFor(user)
          if (waiting > 0) {
            setStrandWarning(
              `${user.name} has ${waiting} ${waiting === 1 ? 'lead' : 'leads'} waiting in their queue. ` +
                `They stay there until ${user.name} can take them again.`
            )
            setSaving(false)
            return
          }
        }
        if (Object.keys(patch).length > 0) {
          await withSession((token) => updateUser(user.id, patch, token))
        }
      } else {
        // A Team Admin omits team_id so the API pins their own team; a Super Admin
        // sends one, except for a company-wide account (no team). The password is
        // always set here: people sign in by username, and the email is only for
        // Forgot password.
        await withSession((token) =>
          createUser(
            {
              username: username.trim(),
              ...(email.trim() ? { email: email.trim() } : {}),
              ...(showDialerField && dialerId.trim() ? { vicidial_user_id: dialerId.trim() } : {}),
              name,
              roles,
              password,
              ...(mustPickTeam ? { team_id: teamId } : {}),
            },
            token
          )
        )
      }
      // Left saving: the list closes this dialog once it has reloaded.
      onSaved()
    } catch (err) {
      showFailure(err)
      setSaving(false)
    }
  }

  const toggleRole = (role: Role) => {
    if (!offerable.includes(role) || roleLocked(role)) return
    setRoles((held) => {
      const next = held.includes(role) ? held.filter((r) => r !== role) : [...held, role]
      // A company-wide role stands alone: selecting it drops the team and any
      // team-scoped roles, and selecting a team-scoped role drops it.
      if (COMPANY_WIDE.includes(role) && next.includes(role)) {
        setTeamId('')
        return [role]
      }
      return next.filter((r) => r === role || !COMPANY_WIDE.includes(r))
    })
  }

  // A move, so only for someone already on a team.
  const movingTo =
    user && startingTeam && teamId !== startingTeam
      ? teams.find((team) => team.id === teamId)
      : undefined
  const resetting = view === 'reset' && canResetPassword ? user : null

  return (
    <Dialog
      open
      title={resetting ? `Reset password for ${resetting.name}` : user ? 'Edit user' : 'Add user'}
      onClose={onClose}
      busy={saving || reset.saving}
      actions={
        resetting ? (
          <div className="flex w-full gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                reset.clear()
                setView('edit')
              }}
              disabled={reset.saving}
            >
              Back
            </Button>
            <Button
              type="submit"
              form={resetFormId}
              isLoading={reset.saving}
              loadingText="Saving…"
            >
              Reset password
            </Button>
          </div>
        ) : (
          <div className="flex w-full gap-3">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              isLoading={saving}
              loadingText={user ? 'Saving…' : 'Creating…'}
            >
              {user ? (strands && strandWarning ? 'Save anyway' : 'Save changes') : 'Create user'}
            </Button>
          </div>
        )
      }
    >
      {resetting ? (
        <ResetPasswordFields formId={resetFormId} reset={reset} />
      ) : (
        <form id={formId} onSubmit={submit} noValidate className="space-y-5 pt-1">
          {banner && <Alert>{banner}</Alert>}
          {strands && strandWarning && (
            <MuiAlert severity="warning" role="status" sx={{ mb: 0 }}>
              {strandWarning}
            </MuiAlert>
          )}

          <Input
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            error={Boolean(problems.name)}
            helperText={problems.name}
            autoFocus
          />

          <Input
            label="Username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoCapitalize="none"
            spellCheck={false}
            // The API has no way to change a username once it is set.
            disabled={Boolean(user)}
            error={Boolean(problems.username)}
            helperText={
              problems.username ??
              (user
                ? 'A username cannot be changed.'
                : 'They sign in with this. It cannot be changed later.')
            }
          />

          {showEmailField && (
            <Input
              label="Email (optional)"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoCapitalize="none"
              spellCheck={false}
              error={Boolean(problems.email)}
              helperText={
                problems.email ??
                (user
                  ? 'Forgot password sends a link here. Clear it to remove it.'
                  : 'Lets them reset a forgotten password themselves.')
              }
            />
          )}

          {showDialerField && (
            <Input
              label="Dialer user ID (optional)"
              value={dialerId}
              onChange={(event) => setDialerId(event.target.value)}
              autoCapitalize="none"
              spellCheck={false}
              error={Boolean(problems.vicidial_user_id)}
              helperText={
                problems.vicidial_user_id ??
                'Their user on VICIdial, such as 1001. Links their dialer figures to this account.'
              }
            />
          )}

          {showTeamField && (
            <div>
              <Select
                label="Team"
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
                required={mustPickTeam}
              >
                {/* Someone already on a team can be moved, not taken off it. */}
                {!startingTeam && <option value="">Select a team</option>}
                {[...teams]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
              </Select>
              {problems.team_id && (
                <p role="alert" className="mt-2 text-xs leading-[150%] text-status-red">
                  {problems.team_id}
                </p>
              )}
              {movingTo && (
                <p className="mt-2 text-xs leading-[150%] text-slate">
                  After you save, they will only see {movingTo.name}&apos;s leads and calls.{' '}
                  <strong>
                    If they are on a call right now, have them record its outcome first. They
                    cannot do it after the move.
                  </strong>
                </p>
              )}
            </div>
          )}
          {canPickTeam && creatingSuperAdmin && (
            <p className="text-xs leading-[150%] text-slate">
              Super Admin accounts are not assigned to a team.
            </p>
          )}
          {canPickTeam && !user && roles.includes('qa_manager') && (
            <p className="text-xs leading-[150%] text-slate">
              A QA Manager oversees every team, so is not assigned to one.
            </p>
          )}
          {!user && roles.includes('qa_agent') && (
            <p className="text-xs leading-[150%] text-slate">
              A QA Agent reviews sales from every team, so is not assigned to one.
            </p>
          )}
          {canPickTeam && !user && retentionOnly && (
            <p className="text-xs leading-[150%] text-slate">
              Retention on its own works policies from every team, so is not assigned to one.
            </p>
          )}
          {leavingTeam && (
            <p className="text-xs leading-[150%] text-slate">
              Retention on its own has no team, so saving takes them off {leavingTeam}.
            </p>
          )}

          {!user && (
            <div className="space-y-2">
              <Input
                label="Password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                error={Boolean(problems.password)}
                helperText={problems.password ?? "At least 8 characters. They'll choose their own password when they first sign in."}
                endAdornment={
                  <button
                    type="button"
                    onClick={() => setShowPassword((shown) => !shown)}
                    className="text-slate transition-colors hover:text-ink"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5" strokeWidth={2} aria-hidden />
                    ) : (
                      <Eye className="h-5 w-5" strokeWidth={2} aria-hidden />
                    )}
                  </button>
                }
              />
              <p className="text-xs leading-[150%] text-slate">
                Tell them this password yourself. They can change it later in Settings.
              </p>
            </div>
          )}

          <fieldset>
            <legend className="mb-3 text-sm font-medium text-black">Roles</legend>
            {/* A column: each control is an inline-flex label, so they would
                otherwise run together on one line. */}
            <div className="flex flex-col items-start gap-2">
              {offerable.map((role) => (
                <Checkbox
                  key={role}
                  label={roleLabel(role)}
                  checked={roles.includes(role)}
                  onChange={() => toggleRole(role)}
                  disabled={roleLocked(role)}
                />
              ))}
            </div>
            {isSuperAdmin(actorRoles) && !user && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                Only Super Admin can create a QA Manager. QA Managers create QA Agents.
              </p>
            )}
            {qaManagerOnly && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                You can create QA Agents. They review sales from every team.
              </p>
            )}
            {user?.roles.includes('qa_manager') && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                A QA Manager&apos;s role is set when the account is created.
              </p>
            )}
            {user?.roles.includes('qa_agent') && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                A QA Agent&apos;s role is set when the account is created.
              </p>
            )}
            {/* Not offered here, but kept in the roles, so a save never drops it. */}
            {!isSuperAdmin(actorRoles) && roles.includes('retention') && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                {isSelf ? 'You also work' : 'They also work'} Retention, which only a Super Admin
                can change.
              </p>
            )}
            {isSelf && isTeamAdmin(actorRoles) && !isSuperAdmin(actorRoles) && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                You cannot remove your own Team Admin role.
              </p>
            )}
            {isSelf && isQaManager(actorRoles) && !isSuperAdmin(actorRoles) && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                You cannot remove your own QA Manager role.
              </p>
            )}
            {isSelf && isSuperAdmin(actorRoles) && (
              <p className="mt-2 text-xs leading-[150%] text-slate">
                You cannot remove your own Super Admin role.
              </p>
            )}
            {problems.roles && (
              <p role="alert" className="mt-2 text-xs leading-[150%] text-status-red">
                {problems.roles}
              </p>
            )}
          </fieldset>

          {user && (
            <div>
              <Checkbox
                label="Active"
                checked={active}
                onChange={(event) => setActive(event.target.checked)}
                disabled={isSelf}
              />
              <p className="mt-2 text-xs leading-[150%] text-slate">
                {isSelf
                  ? 'You cannot deactivate yourself.'
                  : 'Deactivating signs this person out and stops them signing back in.'}
              </p>
            </div>
          )}

          {canResetPassword && (
            <div className="border-t-hairline border-light-grey pt-4">
              <p className="text-sm font-medium text-black">Password</p>
              <p className="mt-1 text-xs leading-[150%] text-slate">
                Set a new one and tell them yourself. Every session they have ends.
              </p>
              {passwordReset && (
                <p role="status" className="mt-2 text-xs leading-[150%] text-status-green">
                  Password reset. Tell {user?.name} the new one.
                </p>
              )}
              <div className="mt-3 w-[180px]">
                <Button
                  type="button"
                  variant="secondary"
                  size="small"
                  onClick={() => setView('reset')}
                  disabled={saving}
                >
                  Reset password…
                </Button>
              </div>
            </div>
          )}
        </form>
      )}
    </Dialog>
  )
}
