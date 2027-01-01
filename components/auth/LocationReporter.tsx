'use client'

import { useEffect, useState } from 'react'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import {
  getLocationTracking,
  readBrowserLocation,
  reportLocation,
} from '@/lib/locationTracking'
import { withSession } from '@/lib/session'

/** How often the setting is read again, and a fresh position sent while it is on. */
const EVERY_MS = 15 * 60_000

/**
 * Asks this browser where it is, when a Super Admin has turned tracking on.
 *
 * Mounted once in `AppProviders`, inside the current user. Nothing is asked
 * until the setting says so, the browser shows its own permission prompt, and a
 * notice says on screen that the location is being shared, so nobody is located
 * without knowing. A refusal is reported too (the API keeps it as "denied"),
 * and is not asked for again until the page is reloaded.
 */
export function LocationReporter() {
  const { status, user } = useCurrentUser()
  const ready = status === 'ready' && Boolean(user) && !user?.must_change_password
  const [on, setOn] = useState(false)
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    if (!ready) return
    let cancelled = false
    let refused = false

    async function tick() {
      if (document.visibilityState === 'hidden') return
      try {
        const { enabled } = await withSession((token) => getLocationTracking(token))
        if (cancelled) return
        setOn(enabled)
        if (!enabled || refused) return
        const report = await readBrowserLocation()
        if (cancelled) return
        if (report.status === 'denied') {
          refused = true
          setBlocked(true)
        } else {
          setBlocked(false)
        }
        await withSession((token) => reportLocation(report, token))
      } catch {
        // A failed read or send is tried again at the next tick; it never breaks the page.
      }
    }

    void tick()
    const timer = window.setInterval(tick, EVERY_MS)
    // Timers pause while a laptop sleeps, so coming back reads the setting again.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void tick()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready])

  if (!ready || !on) return null
  return (
    <p
      role="status"
      className="fixed bottom-3 left-3 z-40 max-w-xs rounded-lg border-hairline border-slate bg-white px-3 py-2 text-xs leading-[150%] text-slate shadow-sm"
    >
      {blocked
        ? 'Your administrator asks for your location, but this browser is blocking it. Allow location for this site in the browser to share it.'
        : 'Your administrator can see the location of this browser while you are signed in.'}
    </p>
  )
}
