import { Suspense } from 'react'
import { BackToDesk } from '@/components/admin/vicidial/BackToDesk'
import { VicidialStatsScreen } from '@/components/admin/vicidial/VicidialStatsScreen'
import { RequirePermission } from '@/components/auth/RequireRole'
import { VICIDIAL_STATS_ENABLED } from '@/lib/vicidialStats'

export default function AdminVicidialStatsPage() {
  // Off until the build turns it on: hidden, not just unlinked.
  if (!VICIDIAL_STATS_ENABLED) return <BackToDesk />
  return (
    // Team Admins see their own team; a Super Admin every team, and Sync now.
    <RequirePermission permission="stats.vicidial.view">
      {/* The filters live in the URL, which a static export can only read on the client. */}
      <Suspense fallback={null}>
        <VicidialStatsScreen />
      </Suspense>
    </RequirePermission>
  )
}
