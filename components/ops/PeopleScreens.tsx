'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FindingLists } from '@/components/ops/FindingList'
import { LocationMap } from '@/components/ops/LocationMap'
import {
  BrowserChip,
  EventsTable,
  Facts,
  IpChip,
  LoadState,
  MapLink,
  PersonLink,
  Section,
  SessionsTable,
  useDesk,
} from '@/components/ops/parts'
import { DataTable, type DataColumn } from '@/components/ui/DataTable'
import { Input } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import { formatRolesLabel, type Role } from '@/lib/auth'
import { formatWhen } from '@/lib/ops/format'
import type { Page, PersonDetail, PersonInfo, PersonListItem } from '@/lib/ops/types'

const PAGE_SIZE = 50

export function rolesLabel(person: Pick<PersonInfo, 'roles'>): string {
  return formatRolesLabel(person.roles as Role[]) || '-'
}

export function PeopleScreen() {
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [active, setActive] = useState<'all' | 'true' | 'false'>('all')
  const [sort, setSort] = useState<'name' | 'last_sign_in'>('name')
  const [offset, setOffset] = useState(0)

  // Searches 300 ms after typing stops, as the CRM's own lists do.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(typed.trim())
      setOffset(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [typed])

  const params = new URLSearchParams({ sort, limit: String(PAGE_SIZE), offset: String(offset) })
  if (search) params.set('search', search)
  if (active !== 'all') params.set('active', active)
  const { data, last, loading, error, notFound, reload } = useDesk<Page<PersonListItem>>(`/ops/people?${params}`)
  const view = data ?? last

  const columns: DataColumn<PersonListItem>[] = [
    { id: 'person', header: 'Person', render: (p) => <PersonLink person={p} /> },
    {
      id: 'roles',
      header: 'Roles and team',
      render: (p) => (
        <span className="inline-flex flex-col">
          <span>{rolesLabel(p)}</span>
          <span className="text-xs text-slate">{p.team ?? 'No team'}</span>
        </span>
      ),
    },
    { id: 'last', header: 'Last active', render: (p) => formatWhen(p.last_sign_in_at) },
    { id: 'ip', header: 'Last IP', render: (p) => <IpChip ip={p.last_ip} /> },
    { id: 'browsers', header: 'Browsers', align: 'right', render: (p) => p.browsers },
    { id: 'sessions', header: 'Active sessions', align: 'right', render: (p) => p.active_sessions },
    {
      id: 'findings',
      header: 'Last 7 days',
      render: (p) => (
        <span className="text-xs">
          <span className={p.alerts_7d ? 'font-medium text-status-red' : 'text-slate'}>
            {p.alerts_7d} alert{p.alerts_7d === 1 ? '' : 's'}
          </span>
          <span className="text-slate"> · </span>
          <span className={p.hints_7d ? 'text-status-gold' : 'text-slate'}>
            {p.hints_7d} hint{p.hints_7d === 1 ? '' : 's'}
          </span>
        </span>
      ),
    },
  ]

  return (
    <>
      <h2 className="text-2xl font-semibold leading-[120%] text-ink">People</h2>
      {!view ? (
        <LoadState loading={loading} error={error} notFound={notFound} what="list" onRetry={reload} />
      ) : (
        <DataTable
          title={`Every CRM account (${view.total})`}
          ariaLabel="People"
          rows={view.items}
          columns={columns}
          getRowId={(p) => p.id}
          emptyMessage="Nobody matches."
          minWidth={980}
          toolbar={
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-64">
                <Input
                  placeholder="Search name or username"
                  aria-label="Search name or username"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                />
              </div>
              <Segmented
                label="Account state"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'true', label: 'Active' },
                  { value: 'false', label: 'Deactivated' },
                ]}
                value={active}
                onChange={(next) => {
                  setActive(next)
                  setOffset(0)
                }}
              />
              <Segmented
                label="Order"
                options={[
                  { value: 'name', label: 'By name' },
                  { value: 'last_sign_in', label: 'Most recently active' },
                ]}
                value={sort}
                onChange={(next) => {
                  setSort(next)
                  setOffset(0)
                }}
              />
            </div>
          }
          paging={{ total: view.total, limit: PAGE_SIZE, offset, onOffsetChange: setOffset }}
        />
      )}
    </>
  )
}

export function PersonScreen({ id }: { id: string }) {
  const { data, loading, error, notFound, reload } = useDesk<PersonDetail>(`/ops/people/${encodeURIComponent(id)}`)

  if (!data) {
    return (
      <>
        <BackLink />
        <LoadState loading={loading} error={error} notFound={notFound} what="person" onRetry={reload} />
      </>
    )
  }
  const { person } = data
  const alerts = data.findings_30d.filter((f) => f.level === 'alert')
  const hints = data.findings_30d.filter((f) => f.level === 'hint')

  return (
    <>
      <BackLink />
      <Section title={person.name}>
        <Facts
          rows={[
            ['Username', person.username],
            ['Roles', rolesLabel(person)],
            ['Team', person.team ?? 'No team'],
            ['Account', person.active ? 'Active' : 'Deactivated'],
            ['Browsers used', data.browsers.length],
            ['IPs used', data.networks.length],
          ]}
        />
      </Section>

      <h3 className="text-lg font-medium text-ink">Last 30 days</h3>
      <FindingLists alerts={alerts} hints={hints} lookup={data.lookup} />

      <DataTable
        title={`Browsers (${data.browsers.length})`}
        ariaLabel="Browsers"
        rows={data.browsers}
        getRowId={(b) => b.id}
        emptyMessage="No browser with a device ID yet. Older sign-ins have none."
        pageSize={10}
        columns={[
          { id: 'browser', header: 'Browser', render: (b) => <BrowserChip browser={b} /> },
          { id: 'first', header: 'First used', render: (b) => formatWhen(b.first_used_at) },
          { id: 'last', header: 'Last used', render: (b) => formatWhen(b.last_used_at) },
        ]}
      />

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        <div className="flex xl:col-span-3">
          <DataTable
            title={`Networks (${data.networks.length})`}
            ariaLabel="Networks"
            rows={data.networks}
            getRowId={(n) => n.ip}
            emptyMessage="No sign-ins on record."
            pageSize={10}
            minWidth={620}
            columns={[
              {
                id: 'ip',
                header: 'IP',
                render: (n) => (
                  <span className="inline-flex flex-col gap-1">
                    <IpChip ip={n} />
                    <MapLink ip={n} />
                  </span>
                ),
              },
              { id: 'first', header: 'First seen', render: (n) => formatWhen(n.first_seen_at) },
              { id: 'last', header: 'Last seen', render: (n) => formatWhen(n.last_seen_at) },
              { id: 'events', header: 'Sign-ins and renewals', align: 'right', render: (n) => n.events },
            ]}
          />
        </div>
        <div className="xl:col-span-2">
          <Section title="Where they signed in from">
            <LocationMap places={data.networks.map((n) => ({ ...n, count: n.events }))} unit="sign-ins and renewals" />
          </Section>
        </div>
      </div>

      <SessionsTable title="Sessions" rows={data.sessions} showPerson={false} />
      <EventsTable title="Recent events" rows={data.events} showPerson={false} />
    </>
  )
}

function BackLink() {
  return (
    <Link href="/ops/people" className="text-sm font-medium text-status-blue hover:underline">
      Back to People
    </Link>
  )
}
