'use client'

import { ReactNode, useState } from 'react'
import Link from 'next/link'
import {
  BrowserChip,
  EventsTable,
  Facts,
  LoadState,
  PersonLink,
  Section,
  SessionsTable,
  useDesk,
} from '@/components/ops/parts'
import { Badge } from '@/components/ui/Badge'
import { DataTable, type DataColumn } from '@/components/ui/DataTable'
import { Segmented } from '@/components/ui/Segmented'
import { KIND_LABEL, browserName, formatWhen, matchSentence } from '@/lib/ops/format'
import type { BrowserDetail, BrowserListItem, Page } from '@/lib/ops/types'

const PAGE_SIZE = 50

function screenText(screen: unknown): string | null {
  if (!screen || typeof screen !== 'object') return null
  const s = screen as Record<string, number>
  if (!s.w || !s.h) return null
  const parts = [`${s.w} × ${s.h}`]
  if (s.dpr) parts.push(`at ${s.dpr}x`)
  if (s.depth) parts.push(`${s.depth}-bit colour`)
  return parts.join(', ')
}

export function BrowsersScreen() {
  const [shared, setShared] = useState<'all' | 'shared'>('all')
  const [offset, setOffset] = useState(0)
  const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
  if (shared === 'shared') params.set('shared', 'true')
  const { data, last, loading, error, notFound, reload } = useDesk<Page<BrowserListItem>>(`/ops/devices?${params}`)
  const view = data ?? last

  const columns: DataColumn<BrowserListItem>[] = [
    { id: 'browser', header: 'Browser', render: (b) => <BrowserChip browser={b} /> },
    { id: 'screen', header: 'Screen', render: (b) => screenText(b.screen) ?? '-' },
    {
      id: 'accounts',
      header: 'Accounts used in it',
      render: (b) => (
        <span className="flex flex-col gap-2">
          {b.accounts.length ? b.accounts.map((p, i) => <PersonLink key={p?.id ?? i} person={p} />) : '-'}
          {b.accounts.length > 1 ? <Badge tone="red">{b.accounts.length} accounts</Badge> : null}
        </span>
      ),
    },
    { id: 'last', header: 'Last seen', render: (b) => formatWhen(b.last_seen_at) },
    {
      id: 'matches',
      header: 'Possible matches',
      render: (b) => (b.has_possible_matches ? <Badge tone="amber">Has possible matches</Badge> : <span className="text-slate">-</span>),
    },
  ]

  return (
    <>
      <h2 className="text-2xl font-semibold leading-[120%] text-ink">Browsers</h2>
      <p className="-mt-2 text-sm text-body-text">
        One row per device ID, which lives in one browser profile. Chrome and Edge on one computer are two
        browsers, linked only by a hint.
      </p>
      {!view ? (
        <LoadState loading={loading} error={error} notFound={notFound} what="list" onRetry={reload} />
      ) : (
        <DataTable
          title={`Browsers (${view.total})`}
          ariaLabel="Browsers"
          rows={view.items}
          columns={columns}
          getRowId={(b) => b.id}
          emptyMessage="No browsers."
          minWidth={900}
          toolbar={
            <Segmented
              label="Which browsers"
              options={[
                { value: 'all', label: 'All' },
                { value: 'shared', label: 'Used by two or more accounts' },
              ]}
              value={shared}
              onChange={(next) => {
                setShared(next)
                setOffset(0)
              }}
            />
          }
          paging={{ total: view.total, limit: PAGE_SIZE, offset, onOffsetChange: setOffset }}
        />
      )}
    </>
  )
}

type Details = Record<string, unknown>

const text = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : typeof value === 'object' ? JSON.stringify(value) : String(value)

const yesNo = (value: unknown): string | null => (typeof value === 'boolean' ? (value ? 'Yes' : 'No') : null)

const nested = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

/** Every field the collector sends, in words. Anything new still shows, as raw text. */
const DETAIL_ROWS: [string, string, (d: Details) => ReactNode][] = [
  ['screen', 'Screen', (d) => screenText(d.screen)],
  ['screen_avail', 'Usable screen', (d) => {
    const s = nested(d.screen)
    return s.avail_w ? `${s.avail_w} × ${s.avail_h}` : null
  }],
  ['window', 'Window', (d) => {
    const w = nested(d.window)
    return w.w ? `${w.w} × ${w.h}` : null
  }],
  ['touch_points', 'Touch points', (d) => text(d.touch_points)],
  ['cores', 'Processor cores', (d) => text(d.cores)],
  ['memory', 'Memory', (d) => (typeof d.memory === 'number' ? `${d.memory} GB${d.memory >= 8 ? ' or more (browsers stop at 8)' : ''}` : null)],
  ['gpu', 'Graphics card', (d) => text(d.gpu)],
  ['gpu_vendor', 'Graphics vendor', (d) => text(d.gpu_vendor)],
  ['ua_platform_version', 'OS version (from the browser)', (d) => text(nested(d.ua_ch).platform_version)],
  ['ua_model', 'Model code', (d) => text(nested(d.ua_ch).model)],
  ['ua_arch', 'Processor', (d) => {
    const h = nested(d.ua_ch)
    return h.architecture ? `${h.architecture}${h.bitness ? `, ${h.bitness}-bit` : ''}` : null
  }],
  ['ua_browser', 'Full browser version', (d) => text(nested(d.ua_ch).browser_version)],
  ['timezone', 'Time zone', (d) => text(d.timezone)],
  ['utc_offset', 'UTC offset', (d) => (typeof d.utc_offset === 'number' ? `${d.utc_offset >= 0 ? '+' : '-'}${Math.floor(Math.abs(d.utc_offset) / 60)}:${String(Math.abs(d.utc_offset) % 60).padStart(2, '0')}` : null)],
  ['languages', 'Languages', (d) => (Array.isArray(d.languages) ? d.languages.join(', ') : null)],
  ['keyboard', 'Keyboard layout', (d) => text(d.keyboard)],
  ['connection', 'Connection', (d) => {
    const c = nested(d.connection)
    const parts = [
      c.type ? String(c.type) : null,
      c.effective_type ? `${c.effective_type} speed` : null,
      c.downlink ? `${c.downlink} Mbps` : null,
      c.rtt ? `${c.rtt} ms round trip` : null,
    ].filter(Boolean)
    return parts.length ? parts.join(', ') : null
  }],
  ['display', 'Display', (d) => {
    const x = nested(d.display)
    const parts = [
      x.gamut ? `${x.gamut} colour` : null,
      x.hdr ? 'HDR' : null,
      x.dark ? 'dark mode' : null,
      x.reduced_motion ? 'reduced motion' : null,
      x.orientation ? String(x.orientation) : null,
    ].filter(Boolean)
    return parts.length ? parts.join(', ') : null
  }],
  ['cookies', 'Cookies on', (d) => yesNo(d.cookies)],
  ['dnt', 'Do Not Track', (d) => yesNo(d.dnt)],
  ['pdf', 'PDF viewer', (d) => yesNo(d.pdf)],
  ['storage_quota', 'Storage quota', (d) => (typeof d.storage_quota === 'number' ? `${d.storage_quota.toLocaleString()} MB` : null)],
  ['webdriver', 'Driven by automation', (d) =>
    d.webdriver === true ? <Badge tone="red">Yes, a script was driving it</Badge> : yesNo(d.webdriver)],
  ['fonts', 'Fonts found', (d) => (Array.isArray(d.fonts) ? `${d.fonts.length}: ${d.fonts.join(', ')}` : null)],
  ['canvas_hash', 'Drawing test', (d) => short(d.canvas_hash)],
  ['webgl_hash', '3D drawing test', (d) => short(d.webgl_hash)],
  ['audio_hash', 'Audio test', (d) => short(d.audio_hash)],
  ['page', 'Page it came from', (d) => text(d.page)],
  ['referrer', 'Referrer', (d) => text(d.referrer)],
]

const SHOWN = new Set(['screen', 'window', 'touch_points', 'cores', 'memory', 'gpu', 'gpu_vendor', 'ua_ch', 'timezone', 'utc_offset', 'languages', 'keyboard', 'connection', 'display', 'cookies', 'dnt', 'pdf', 'storage_quota', 'webdriver', 'fonts', 'canvas_hash', 'webgl_hash', 'audio_hash', 'page', 'referrer', 'device_key', 'fingerprint', 'hardware_hash'])

function short(value: unknown): string | null {
  return typeof value === 'string' && value ? `${value.slice(0, 12)}…` : null
}

export function BrowserScreen({ id }: { id: string }) {
  const { data, loading, error, notFound, reload } = useDesk<BrowserDetail>(`/ops/devices/${encodeURIComponent(id)}`)
  const back = (
    <Link href="/ops/devices" className="text-sm font-medium text-status-blue hover:underline">
      Back to Browsers
    </Link>
  )
  if (!data) {
    return (
      <>
        {back}
        <LoadState loading={loading} error={error} notFound={notFound} what="browser" onRetry={reload} />
      </>
    )
  }
  const b = data.browser
  const details = data.details
  const reported: [string, ReactNode][] = DETAIL_ROWS.map(([, label, read]) => [label, read(details)] as [string, ReactNode]).filter(
    ([, value]) => value !== null && value !== undefined && value !== ''
  )
  for (const [key, value] of Object.entries(details)) {
    if (!SHOWN.has(key)) reported.push([key, text(value)])
  }

  return (
    <>
      {back}
      <Section title={browserName(b)}>
        <Facts
          rows={[
            ['Kind', b.kind ? KIND_LABEL[b.kind] : '-'],
            ['Operating system', [b.os, b.os_version].filter(Boolean).join(' ') || '-'],
            ['Browser', b.browser ?? '-'],
            ['Model', b.model ?? 'Not given by this browser'],
            ['First seen', formatWhen(b.first_seen_at)],
            ['Last seen', formatWhen(b.last_seen_at)],
            ['Fingerprint', short(data.fingerprint) ?? '-'],
            ['Hardware hash', short(data.hardware_hash) ?? '-'],
          ]}
        />
      </Section>

      <Section
        title={`Possible matches (${data.possible_matches.length})`}
        note="Other browsers with the same fingerprint or hardware. A possibility to judge, never merged: only a device ID says two sign-ins came from the same browser."
      >
        {data.possible_matches.length ? (
          <ul className="space-y-3">
            {data.possible_matches.map((match) => (
              <li key={match.browser.id} className="rounded-lg border-hairline border-slate p-4 text-sm">
                <BrowserChip browser={match.browser} />
                <p className="mt-2 text-body-text">{matchSentence(match)}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-4 text-center text-sm text-slate">No other browser shares its fingerprint or hardware.</p>
        )}
      </Section>

      <Section title="Accounts used in this browser">
        {data.accounts.length ? (
          <div className="flex flex-wrap gap-x-8 gap-y-3">
            {data.accounts.map((p, i) => (
              <PersonLink key={p?.id ?? i} person={p} />
            ))}
          </div>
        ) : (
          <p className="text-sm text-slate">None yet.</p>
        )}
      </Section>

      <Section title="Everything the browser reported" note="As it last reported it. Each event keeps the values it had then.">
        <Facts
          rows={[
            ...reported,
            ['WiFi name', <span key="w" className="text-slate">Not available from a browser</span>],
            ['Computer name', <span key="c" className="text-slate">Not available from a browser</span>],
          ]}
        />
      </Section>

      <SessionsTable title="Sessions in this browser" rows={data.sessions} showBrowser={false} />
      <EventsTable title="Events from this browser" rows={data.events} />
    </>
  )
}
