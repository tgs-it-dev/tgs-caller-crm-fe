'use client'

import { useEffect, useState } from 'react'
import { RangePicker, presetRange, rangeQuery, type DeskRange } from '@/components/ops/RangePicker'
import { EventsTable, LoadState, useDesk } from '@/components/ops/parts'
import { Input } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import type { EventRow, Page } from '@/lib/ops/types'

const PAGE_SIZE = 50

export function AttemptsScreen() {
  const [range, setRange] = useState<DeskRange>(() => presetRange('today'))
  const [outcome, setOutcome] = useState<'all' | 'failed' | 'succeeded' | 'reset'>('all')
  const [typedName, setTypedName] = useState('')
  const [typedIp, setTypedIp] = useState('')
  const [filters, setFilters] = useState({ username: '', ip: '' })
  const [offset, setOffset] = useState(0)

  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters({ username: typedName.trim(), ip: typedIp.trim() })
      setOffset(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [typedName, typedIp])

  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
  if (outcome !== 'all') params.set('outcome', outcome)
  if (filters.username) params.set('username', filters.username)
  if (filters.ip) params.set('ip', filters.ip)
  const { data, last, loading, error, notFound, reload } = useDesk<Page<EventRow>>(
    `/ops/attempts?${rangeQuery(range)}&${params}`
  )
  const view = data ?? last

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold leading-[120%] text-ink">Login attempts</h2>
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
        <EventsTable
          title={`Attempts in this range (${view.total})`}
          rows={view.items}
          emptyMessage="No attempts match."
          toolbar={
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                label="Outcome"
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'failed', label: 'Failed' },
                  { value: 'succeeded', label: 'Signed in' },
                  { value: 'reset', label: 'Reset requests' },
                ]}
                value={outcome}
                onChange={(next) => {
                  setOutcome(next)
                  setOffset(0)
                }}
              />
              <div className="w-56">
                <Input
                  placeholder="Username, exactly"
                  aria-label="Username"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                />
              </div>
              <div className="w-56">
                <Input
                  placeholder="IP address"
                  aria-label="IP address"
                  value={typedIp}
                  onChange={(e) => setTypedIp(e.target.value)}
                />
              </div>
            </div>
          }
          paging={{ total: view.total, limit: PAGE_SIZE, offset, onOffsetChange: setOffset }}
        />
      )}
    </>
  )
}
