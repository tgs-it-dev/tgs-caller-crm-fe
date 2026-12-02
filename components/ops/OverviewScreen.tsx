'use client'

import { useState } from 'react'
import { FindingLists } from '@/components/ops/FindingList'
import { LocationMap } from '@/components/ops/LocationMap'
import { RangePicker, presetRange, rangeQuery } from '@/components/ops/RangePicker'
import { LoadState, Section, SessionsTable, Tile, useDesk } from '@/components/ops/parts'
import type { Overview } from '@/lib/ops/types'

export function OverviewScreen() {
  const [range, setRange] = useState(() => presetRange('today'))
  const { data, last, loading, error, notFound, reload } = useDesk<Overview>(`/ops/overview?${rangeQuery(range)}`)
  const view = data ?? last

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold leading-[120%] text-ink">Overview</h2>
        <RangePicker value={range} onChange={setRange} />
      </div>

      {!view ? (
        <LoadState loading={loading} error={error} notFound={notFound} what="overview" onRetry={reload} />
      ) : (
        <>
          {error ? <LoadState loading={false} error={error} notFound={false} what="overview" onRetry={reload} /> : null}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            <Tile label="Active now" value={view.active_now} />
            <Tile label="Sign-ins" value={view.sign_ins} />
            <Tile label="Failed attempts" value={view.failed_attempts} tone={view.failed_attempts ? 'red' : undefined} />
            <Tile label="New browsers" value={view.new_browsers} />
            <Tile label="Alerts" value={view.alerts.length} tone={view.alerts.length ? 'red' : undefined} />
            <Tile label="Hints" value={view.hints.length} tone={view.hints.length ? 'amber' : undefined} />
          </div>

          <FindingLists alerts={view.alerts} hints={view.hints} lookup={view.lookup} />

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
            <div className="xl:col-span-2">
              <Section title="Where sessions came from">
                <LocationMap places={view.places.map((p) => ({ ...p, count: p.sessions }))} />
              </Section>
            </div>
            <div className="flex xl:col-span-3">
              <SessionsTable
                title={`Active now (${view.active_sessions.length})`}
                rows={view.active_sessions}
                emptyMessage="Nobody is active right now."
              />
            </div>
          </div>
        </>
      )}
    </>
  )
}
