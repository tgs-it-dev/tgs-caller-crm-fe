'use client'

import { ReactNode, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { BrowserScreen, BrowsersScreen } from '@/components/ops/BrowserScreens'
import { IpScreen } from '@/components/ops/IpScreen'
import { PeopleScreen, PersonScreen } from '@/components/ops/PeopleScreens'
import { SessionScreen, SessionsScreen } from '@/components/ops/SessionScreens'

// Each desk section is one static page for its list and every detail: the id
// comes as `?id=` (or `?ip=`), as /admin/reports/lead does, since the export
// can't prerender a page per id.
//
// The Suspense boundary sits here, inside a client component, not in the page.
// A server-side boundary around a query read leaves a hole the static export
// can't fill on navigation, and Next then falls back to a full page load.
function Query({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>
}

function PeopleChosen() {
  const id = useSearchParams().get('id')
  return id ? <PersonScreen id={id} /> : <PeopleScreen />
}

function SessionsChosen() {
  const id = useSearchParams().get('id')
  return id ? <SessionScreen id={id} /> : <SessionsScreen />
}

function BrowsersChosen() {
  const id = useSearchParams().get('id')
  return id ? <BrowserScreen id={id} /> : <BrowsersScreen />
}

function IpChosen() {
  const ip = useSearchParams().get('ip')
  return ip ? (
    <IpScreen ip={ip} />
  ) : (
    <p className="text-sm text-slate">Open an IP from any list to see everything that came from it.</p>
  )
}

export function PeopleRoute() {
  return (
    <Query>
      <PeopleChosen />
    </Query>
  )
}

export function SessionsRoute() {
  return (
    <Query>
      <SessionsChosen />
    </Query>
  )
}

export function BrowsersRoute() {
  return (
    <Query>
      <BrowsersChosen />
    </Query>
  )
}

export function IpRoute() {
  return (
    <Query>
      <IpChosen />
    </Query>
  )
}
