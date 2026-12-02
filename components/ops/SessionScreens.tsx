'use client'

import { useState } from 'react'
import Link from 'next/link'
import { RangePicker, presetRange, rangeQuery, type DeskRange } from '@/components/ops/RangePicker'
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
  StatusBadge,
  useDesk,
} from '@/components/ops/parts'
import { Segmented } from '@/components/ui/Segmented'
import { STARTED_VIA_LABEL, formatWhen } from '@/lib/ops/format'
import type { Page, SessionDetail, SessionRow } from '@/lib/ops/types'

const PAGE_SIZE = 50

export function SessionsScreen() {
  const [range, setRange] = useState<DeskRange>(() => presetRange('today'))
  const [status, setStatus] = useState<'all' | 'active' | 'idle' | 'ended'>('all')
  const [offset, setOffset] = useState(0)

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
  if (status !== 'all') params.set('status', status)
  const { data, last, loading, error, notFound, reload } = useDesk<Page<SessionRow>>(
    `/ops/sessions?${rangeQuery(range)}&${params}`
  )
  const view = data ?? last

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold leading-[120%] text-ink">Sessions</h2>
        <RangePicker
          value={range}
          onChange={(next) => {
            setRange(next)
            setOffset(0)
          }}
        />
      </div>
      {!view ? (
        <LoadState loading={loading} error={error} notFound={notFound} what="list" onRetry={reload} />
      ) : (
        <SessionsTable
          title={`Sessions in this range (${view.total})`}
          rows={view.items}
          emptyMessage="No sessions in this range."
          toolbar={
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                label="Status"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'active', label: 'Active' },
                  { value: 'idle', label: 'Idle' },
                  { value: 'ended', label: 'Ended' },
                ]}
                value={status}
                onChange={(next) => {
                  setStatus(next)
                  setOffset(0)
                }}
              />
              <span className="text-xs text-slate">
                Active: seen in the last 20 minutes. Idle: quiet, but still signed in.
              </span>
            </div>
          }
          paging={{ total: view.total, limit: PAGE_SIZE, offset, onOffsetChange: setOffset }}
        />
      )}
    </>
  )
}

export function SessionScreen({ id }: { id: string }) {
  const { data, loading, error, notFound, reload } = useDesk<SessionDetail>(`/ops/sessions/${encodeURIComponent(id)}`)
  const back = (
    <Link href="/ops/sessions" className="text-sm font-medium text-status-blue hover:underline">
      Back to Sessions
    </Link>
  )
  if (!data) {
    return (
      <>
        {back}
        <LoadState loading={loading} error={error} notFound={notFound} what="session" onRetry={reload} />
      </>
    )
  }
  const s = data.session
  return (
    <>
      {back}
      <Section title="Session" actions={<StatusBadge session={s} />}>
        <Facts
          rows={[
            ['Account', <PersonLink key="p" person={s.person} />],
            ['Browser', <BrowserChip key="b" browser={s.browser} />],
            ['Started', formatWhen(s.started_at)],
            ['Started from', STARTED_VIA_LABEL[s.started_via] ?? s.started_via],
            ['Last seen', formatWhen(s.last_seen_at)],
            [
              s.reason === 'timed_out' ? 'Timed out after' : 'Ended',
              s.status === 'ended' ? formatWhen(s.ended_at) : 'Not ended',
            ],
            [
              'First IP',
              <span key="f" className="inline-flex flex-col gap-1">
                <IpChip ip={s.first_ip} />
                <MapLink ip={s.first_ip} />
              </span>,
            ],
            [
              'Last IP',
              <span key="l" className="inline-flex flex-col gap-1">
                <IpChip ip={s.last_ip} />
                <MapLink ip={s.last_ip} />
              </span>,
            ],
          ]}
        />
        {s.began_before_tracking ? (
          <p className="mt-4 text-sm text-body-text">
            This session was already running when tracking began, so its real start is earlier.
          </p>
        ) : null}
        {s.reason === 'timed_out' ? (
          <p className="mt-4 text-sm text-body-text">
            It stopped renewing, so the moment it really ended is not known. The time shown is its last sign of life.
          </p>
        ) : null}
      </Section>
      <EventsTable title="Everything in this session" rows={data.events} showPerson={false} />
    </>
  )
}
