import { DialersScreen } from '@/components/admin/dialers/DialersScreen'
import { BackToDesk } from '@/components/admin/vicidial/BackToDesk'
import { RequirePermission } from '@/components/auth/RequireRole'
import { VICIDIAL_STATS_ENABLED } from '@/lib/vicidialStats'

export default function AdminDialersPage() {
  // Off with the stats it feeds: hidden, not just unlinked.
  if (!VICIDIAL_STATS_ENABLED) return <BackToDesk />
  return (
    <RequirePermission permission="stats.vicidial.config">
      <DialersScreen />
    </RequirePermission>
  )
}
