'use client'

import { ReactNode, useEffect, useSyncExternalStore } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useDesk } from '@/components/ops/parts'
import { getCurrentUser, landingRouteForRoles, readToken } from '@/lib/auth'
import { waitForMocking } from '@/lib/mockReady'
import {
  DESK_SESSION_CHANGED,
  deskExpiresAt,
  hasDeskSession,
  keepDeskSessionFresh,
  signOutDesk,
} from '@/lib/ops/desk'
import { viewerZoneName } from '@/lib/ops/format'
import type { DeskAccount } from '@/lib/ops/types'
import { withSession } from '@/lib/session'

const TABS = [
  { href: '/ops', label: 'Overview', exact: true },
  { href: '/ops/people', label: 'People' },
  { href: '/ops/sessions', label: 'Sessions' },
  { href: '/ops/devices', label: 'Browsers' },
  { href: '/ops/attempts', label: 'Login attempts' },
  // The IP page is reached from an IP; it lights no tab.
] as const

const RENEW_BEFORE_MS = 60_000

function subscribe(onChange: () => void) {
  window.addEventListener(DESK_SESSION_CHANGED, onChange)
  return () => window.removeEventListener(DESK_SESSION_CHANGED, onChange)
}

/**
 * Everything under /ops sits in this shell, outside the CRM's providers.
 *
 * Without a desk session nothing renders, not even for a moment: a signed-out
 * visitor goes to /login and a CRM user to their own landing page, the way any
 * desk they can't open behaves. With one, it keeps the desk's tokens renewed.
 */
export function OpsShell({ children }: { children: ReactNode }) {
  const router = useRouter()
  // The server's answer is false, so the static page carries none of the desk.
  const desk = useSyncExternalStore(subscribe, hasDeskSession, () => false)

  useEffect(() => {
    // Read again rather than trusting `desk`: the first pass after hydration
    // still carries the server's false.
    if (hasDeskSession()) return
    let cancelled = false
    if (!readToken()) {
      router.replace('/login')
      return
    }
    waitForMocking()
      .then(() => withSession(getCurrentUser))
      .then(
        (user) => {
          if (!cancelled) router.replace(landingRouteForRoles(user.roles))
        },
        () => {
          if (!cancelled) router.replace('/login')
        }
      )
    return () => {
      cancelled = true
    }
  }, [desk, router])

  useEffect(() => {
    if (!desk) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let cancelled = false
    const tick = () => {
      if (cancelled) return
      clearTimeout(timer)
      const expiresAt = deskExpiresAt()
      if (expiresAt === null) return
      const wait = expiresAt - RENEW_BEFORE_MS - Date.now()
      if (wait > 0) {
        timer = setTimeout(tick, wait)
        return
      }
      // A refused renewal clears the session, which re-renders this shell
      // without a desk and sends the tab to /login.
      keepDeskSessionFresh().then(tick, () => {
        timer = setTimeout(tick, 15_000)
      })
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick()
    }
    tick()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', tick)
    return () => {
      cancelled = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', tick)
    }
  }, [desk])

  if (!desk) return null
  return <Desk>{children}</Desk>
}

function Desk({ children }: { children: ReactNode }) {
  const router = useRouter()
  const pathname = (usePathname() || '/ops').replace(/\/$/, '') || '/'
  const me = useDesk<DeskAccount>('/ops/me')

  return (
    <div className="flex min-h-screen flex-col bg-shop-floor">
      <header className="border-b-hairline border-slate bg-white px-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pt-5">
          <div>
            <h1 className="text-xl font-semibold leading-[120%] text-ink">Security desk</h1>
            <p className="mt-1 text-xs text-slate">Times in {viewerZoneName()}, your own time zone</p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            {me.data ? (
              <span className="text-right">
                <span className="block font-medium text-ink">{me.data.name}</span>
                <span className="block text-xs text-slate">{me.data.username}</span>
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                signOutDesk()
                router.replace('/login')
              }}
              className="rounded-md border-hairline border-slate px-3 py-1.5 font-medium text-ink hover:bg-shop-floor"
            >
              Sign out
            </button>
          </div>
        </div>
        <nav aria-label="Desk" className="mt-4 flex gap-1 overflow-x-auto">
          {TABS.map((tab) => {
            const active =
              'exact' in tab && tab.exact ? pathname === tab.href : pathname === tab.href || pathname.startsWith(`${tab.href}/`)
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={`whitespace-nowrap border-b-2 px-3 pb-3 pt-1 text-sm font-medium transition-colors ${
                  active ? 'border-navy text-ink' : 'border-transparent text-body-text hover:text-ink'
                }`}
              >
                {tab.label}
              </Link>
            )
          })}
        </nav>
      </header>
      <main className="flex flex-1 flex-col gap-5 px-6 py-6">{children}</main>
      <footer className="px-6 pb-6 text-xs text-slate">
        IP geolocation by{' '}
        <a href="https://db-ip.com" target="_blank" rel="noopener noreferrer" className="text-status-blue hover:underline">
          DB-IP
        </a>
        . Locations are approximate.
      </footer>
    </div>
  )
}
