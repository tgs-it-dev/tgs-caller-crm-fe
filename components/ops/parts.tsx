'use client'

import { ReactNode, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { DataTable, type DataColumn, type ServerPaging } from '@/components/ui/DataTable'
import { DeskNotFound, DeskSessionEnded, deskFetch } from '@/lib/ops/desk'
import {
  END_REASON_LABEL,
  EVENT_LABEL,
  KIND_LABEL,
  browserName,
  formatWhen,
  mapLink,
  placeName,
} from '@/lib/ops/format'
import type { BrowserInfo, EventRow, IpInfo, PersonInfo, SessionRow } from '@/lib/ops/types'

// Detail pages take the id as a query, as the rest of the app does: the static
// export prerenders one shell per route, never one page per id.
export const personHref = (id: string) => `/ops/people/?id=${encodeURIComponent(id)}`
export const sessionHref = (id: string) => `/ops/sessions/?id=${encodeURIComponent(id)}`
export const browserHref = (id: string) => `/ops/devices/?id=${encodeURIComponent(id)}`
export const ipHref = (ip: string) => `/ops/ip/?ip=${encodeURIComponent(ip)}`

type Loaded<T> = { path: string | null; data: T | null; error: string | null; notFound: boolean }

/**
 * Read one desk path. `data` belongs to `path`; `last` is the latest answer for
 * any path, so a list keeps its rows on screen while the next page loads. An
 * ended session sends the tab to /login.
 */
export function useDesk<T>(path: string | null) {
  const router = useRouter()
  const [state, setState] = useState<Loaded<T>>({ path: null, data: null, error: null, notFound: false })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    if (!path) return
    let cancelled = false
    deskFetch<T>(path).then(
      (data) => {
        if (!cancelled) setState({ path, data, error: null, notFound: false })
      },
      (err: unknown) => {
        if (cancelled) return
        if (err instanceof DeskSessionEnded) {
          router.replace('/login')
          return
        }
        setState({
          path,
          data: null,
          notFound: err instanceof DeskNotFound,
          error:
            err instanceof DeskNotFound
              ? null
              : err instanceof Error && err.message
                ? err.message
                : 'Could not load this. Check your connection and try again.',
        })
      }
    )
    return () => {
      cancelled = true
    }
  }, [path, version, router])

  const current = state.path === path
  return {
    data: current ? state.data : null,
    last: state.data,
    loading: path !== null && !current,
    error: current ? state.error : null,
    notFound: current && state.notFound,
    reload: () => setVersion((v) => v + 1),
  }
}

/** A white card with a title rule, matching the CRM's cards. */
export function Section({
  title,
  actions,
  children,
  note,
}: {
  title: ReactNode
  actions?: ReactNode
  note?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border-hairline border-slate bg-white p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b-hairline border-light-grey pb-4">
        <h2 className="text-lg font-medium leading-[120%] text-ink">{title}</h2>
        {actions}
      </div>
      {note ? <p className="mb-4 text-sm text-body-text">{note}</p> : null}
      {children}
    </section>
  )
}

export function LoadState({
  loading,
  error,
  notFound,
  what,
  onRetry,
}: {
  loading: boolean
  error: string | null
  notFound: boolean
  what: string
  onRetry: () => void
}) {
  if (notFound) return <p className="py-10 text-center text-sm text-slate">No such {what}.</p>
  if (error) {
    return (
      <div className="max-w-md">
        <Alert>{error}</Alert>
        <button type="button" onClick={onRetry} className="text-sm font-medium text-status-blue hover:underline">
          Try again
        </button>
      </div>
    )
  }
  if (loading) return <p className="py-10 text-center text-sm text-slate">Loading…</p>
  return null
}

export function Tile({ label, value, tone }: { label: string; value: number; tone?: 'red' | 'amber' }) {
  const colour = tone === 'red' ? 'text-status-red' : tone === 'amber' ? 'text-status-gold' : 'text-ink'
  return (
    <div className="rounded-xl border-hairline border-slate bg-white p-5">
      <p className="text-sm leading-[120%] text-body-text">{label}</p>
      <p className={`mt-4 text-[32px] font-semibold leading-none tabular-nums ${colour}`}>{value}</p>
    </div>
  )
}

const linkClass = 'font-medium text-status-blue hover:underline'

export function PersonLink({ person }: { person: PersonInfo | null | undefined }) {
  if (!person) return <span className="text-slate">Unknown account</span>
  return (
    <span className="inline-flex flex-col">
      <Link href={personHref(person.id)} className={linkClass}>
        {person.name}
      </Link>
      <span className="text-xs text-slate">
        {person.username}
        {person.active ? '' : ' · deactivated'}
      </span>
    </span>
  )
}

/** City, country, provider, nickname and a "possibly VPN" badge, linking to the IP's page. */
export function IpChip({ ip, compact = false }: { ip: IpInfo | null | undefined; compact?: boolean }) {
  if (!ip) return <span className="text-slate">-</span>
  const place = placeName(ip)
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <Link href={ipHref(ip.ip)} className={`${linkClass} break-all`}>
          {ip.label ?? ip.ip}
        </Link>
        {ip.possibly_vpn ? <Badge tone="amber">Possibly VPN</Badge> : null}
      </span>
      {!compact ? (
        <span className="text-xs text-slate">
          {[ip.label ? ip.ip : null, place ? `${place} (approx.)` : 'Location unknown', ip.provider]
            .filter(Boolean)
            .join(' · ')}
        </span>
      ) : null}
    </span>
  )
}

export function BrowserChip({ browser }: { browser: Partial<BrowserInfo> | null | undefined }) {
  if (!browser?.id) return <span className="text-slate">Unknown browser</span>
  const kind = browser.kind ? KIND_LABEL[browser.kind] : null
  return (
    <span className="inline-flex flex-col">
      <Link href={browserHref(browser.id)} className={linkClass}>
        {browserName(browser)}
      </Link>
      <span className="text-xs text-slate">{[kind, browser.model].filter(Boolean).join(' · ') || 'Browser'}</span>
    </span>
  )
}

export function StatusBadge({ session }: { session: Pick<SessionRow, 'status' | 'reason'> }) {
  if (session.status === 'active') return <Badge tone="teal" dot>Active</Badge>
  if (session.status === 'idle') return <Badge tone="amber">Idle</Badge>
  const reason = session.reason ? END_REASON_LABEL[session.reason] ?? session.reason : 'Ended'
  return <Badge tone={session.reason === 'reuse_detected' ? 'red' : 'neutral'}>{reason}</Badge>
}

export function MapLink({ ip }: { ip: IpInfo | null | undefined }) {
  const href = ip ? mapLink(ip) : null
  if (!href) return null
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`${linkClass} text-sm`}>
      Open on map
    </a>
  )
}

/** Label beside value, two to a row where there is room. */
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm md:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex gap-3">
          <dt className="w-40 shrink-0 text-slate">{label}</dt>
          <dd className="min-w-0 break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function SessionsTable({
  title,
  rows,
  showPerson = true,
  showBrowser = true,
  emptyMessage = 'No sessions.',
  toolbar,
  paging,
}: {
  title: string
  rows: SessionRow[]
  showPerson?: boolean
  showBrowser?: boolean
  emptyMessage?: string
  toolbar?: ReactNode
  paging?: ServerPaging
}) {
  const columns: DataColumn<SessionRow>[] = [
    ...(showPerson ? [{ id: 'person', header: 'Person', render: (s: SessionRow) => <PersonLink person={s.person} /> }] : []),
    ...(showBrowser ? [{ id: 'browser', header: 'Browser', render: (s: SessionRow) => <BrowserChip browser={s.browser} /> }] : []),
    {
      id: 'ip',
      header: 'IP',
      render: (s) => (
        <span className="inline-flex flex-col gap-1">
          <IpChip ip={s.last_ip} compact={false} />
          {s.first_ip && s.last_ip && s.first_ip.ip !== s.last_ip.ip ? (
            <span className="text-xs text-slate">Started from {s.first_ip.label ?? s.first_ip.ip}</span>
          ) : null}
        </span>
      ),
    },
    {
      id: 'started',
      header: 'Started',
      render: (s) => (
        <span className="inline-flex flex-col">
          <Link href={sessionHref(s.id)} className={linkClass}>
            {formatWhen(s.started_at)}
          </Link>
          {s.began_before_tracking ? <span className="text-xs text-slate">Already running when tracking began</span> : null}
        </span>
      ),
    },
    { id: 'last', header: 'Last seen', render: (s) => formatWhen(s.ended_at ?? s.last_seen_at) },
    { id: 'status', header: 'Status', render: (s) => <StatusBadge session={s} /> },
  ]
  return (
    <DataTable
      title={title}
      ariaLabel={title}
      rows={rows}
      columns={columns}
      getRowId={(s) => s.id}
      emptyMessage={emptyMessage}
      toolbar={toolbar}
      pageSize={10}
      paging={paging}
      minWidth={760}
    />
  )
}

export function EventsTable({
  title,
  rows,
  emptyMessage = 'Nothing recorded.',
  toolbar,
  paging,
  showPerson = true,
}: {
  title: string
  rows: EventRow[]
  emptyMessage?: string
  toolbar?: ReactNode
  paging?: ServerPaging
  showPerson?: boolean
}) {
  const columns: DataColumn<EventRow>[] = [
    { id: 'at', header: 'When', render: (e) => formatWhen(e.at) },
    {
      id: 'what',
      header: 'What',
      render: (e) => (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className={e.kind === 'login_failed' || e.kind === 'reuse_detected' ? 'text-status-red' : undefined}>
            {EVENT_LABEL[e.kind] ?? e.kind}
          </span>
          {e.from_audit_trail ? <Badge>From before tracking</Badge> : null}
        </span>
      ),
    },
    ...(showPerson
      ? [
          {
            id: 'person',
            header: 'Account',
            render: (e: EventRow) =>
              e.person ? (
                <PersonLink person={e.person} />
              ) : e.attempted_username ? (
                <span className="inline-flex flex-col">
                  <span>{e.attempted_username}</span>
                  <span className="text-xs text-slate">Name as typed</span>
                </span>
              ) : (
                <span className="text-slate">-</span>
              ),
          },
        ]
      : []),
    {
      id: 'browser',
      header: 'Browser',
      render: (e) =>
        e.browser ? (
          <BrowserChip browser={e.browser} />
        ) : (
          <span className="inline-flex flex-col">
            <span>{[e.user_agent_browser, e.os].filter(Boolean).join(' on ') || 'Unknown browser'}</span>
            <span className="text-xs text-slate">No device ID</span>
          </span>
        ),
    },
    {
      id: 'ip',
      header: 'IP',
      render: (e) => (
        <span className="inline-flex flex-col gap-1">
          <IpChip ip={e.ip} />
          {e.forwarded_chain && e.ip && e.forwarded_chain.trim() !== e.ip.ip ? (
            <span className="break-all text-xs text-slate" title="What the request claimed, left of our own proxy">
              Claimed: {e.forwarded_chain}
            </span>
          ) : null}
        </span>
      ),
    },
  ]
  return (
    <DataTable
      title={title}
      ariaLabel={title}
      rows={rows}
      columns={columns}
      getRowId={(e) => e.id}
      emptyMessage={emptyMessage}
      toolbar={toolbar}
      pageSize={10}
      paging={paging}
      minWidth={820}
    />
  )
}
