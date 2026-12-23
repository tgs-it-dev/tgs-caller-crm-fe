import { describe, expect, it } from 'vitest'
import type { Role } from '@/lib/auth'
import { can, type Permission } from '@/lib/permissions'

const ALL: Permission[] = ['stats.vicidial.view', 'stats.vicidial.sync', 'stats.vicidial.config']

describe('the permission map', () => {
  it('gives each role exactly what the backend gives it', () => {
    const expected: Record<Role, Permission[]> = {
      super_admin: ALL,
      administrator: ['stats.vicidial.view'],
      qa_manager: [],
      qa_agent: [],
      retention: [],
      closer: [],
      fronter: [],
      viewer: ['stats.vicidial.view'],
    }
    for (const [role, held] of Object.entries(expected) as [Role, Permission[]][]) {
      expect(ALL.filter((permission) => can([role], permission)), role).toEqual(held)
    }
  })

  it('adds up across roles and refuses an account with none', () => {
    expect(can(['closer', 'administrator'], 'stats.vicidial.view')).toBe(true)
    expect(can(['closer', 'administrator'], 'stats.vicidial.sync')).toBe(false)
    expect(can([], 'stats.vicidial.view')).toBe(false)
  })
})
