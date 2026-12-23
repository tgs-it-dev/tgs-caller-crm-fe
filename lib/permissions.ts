import type { Role } from '@/lib/auth'

/**
 * What a screen or a control asks for, rather than a role name.
 *
 * Mirrors `src/core/permissions.py` in the backend, so a role that gains one
 * later is a line in each map, not a hunt through screens. The backend is
 * still the one that decides: the static bundle is public, so hiding a
 * control here only keeps people from a request the API would refuse.
 */
export type Permission = 'stats.vicidial.view' | 'stats.vicidial.sync' | 'stats.vicidial.config'

const ROLE_PERMISSIONS: Partial<Record<Role, readonly Permission[]>> = {
  super_admin: ['stats.vicidial.view', 'stats.vicidial.sync', 'stats.vicidial.config'],
  administrator: ['stats.vicidial.view'],
  // View Only reads the dialer's figures; it never syncs or sets a dialer up.
  viewer: ['stats.vicidial.view'],
}

/** Whether any of these roles carries the permission. */
export function can(roles: readonly Role[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role]?.includes(permission) ?? false)
}
