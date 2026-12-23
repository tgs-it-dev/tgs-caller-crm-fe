import { DialersScreen } from '@/components/admin/dialers/DialersScreen'
import { BackToDesk } from '@/components/admin/vicidial/BackToDesk'
import { RequireRole } from '@/components/auth/RequireRole'
import type { Role } from '@/lib/auth'
import { VICIDIAL_STATS_ENABLED } from '@/lib/vicidialStats'

/** Setting dialers up needs `stats.vicidial.config`, the Super Admin's; View Only reads the page. */
const DIALER_ROLES: readonly Role[] = ['super_admin', 'viewer']

export default function AdminDialersPage() {
  // Off with the stats it feeds: hidden, not just unlinked.
  if (!VICIDIAL_STATS_ENABLED) return <BackToDesk />
  return (
    <RequireRole anyOf={DIALER_ROLES} exact>
      <DialersScreen />
    </RequireRole>
  )
}
