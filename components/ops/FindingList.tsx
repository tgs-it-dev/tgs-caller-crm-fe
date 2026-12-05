'use client'

import { ReactNode, useState } from 'react'
import Link from 'next/link'
import { BrowserChip, IpChip, PersonLink, Section, sessionHref } from '@/components/ops/parts'
import { HINT_MEANING, findingTitle, formatWhen, matchSentence, traitList } from '@/lib/ops/format'
import type { Finding, Lookup, PossibleMatch } from '@/lib/ops/types'

/**
 * Alerts and hints, always as two lists styled apart.
 *
 * An alert is built only from stored facts. A hint is a possibility, worded as
 * one, and opens onto its evidence: which traits matched and which differed.
 * Nothing here merges or changes anything.
 */
export function FindingLists({
  alerts,
  hints,
  lookup,
}: {
  alerts: Finding[]
  hints: Finding[]
  lookup: Lookup
}) {
  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      <Section
        title={`Alerts (${alerts.length})`}
        note="Facts only: sessions, device IDs, IPs and attempts on record."
      >
        <FindingItems items={alerts} lookup={lookup} empty="No alerts in this range." />
      </Section>
      <Section
        title={`Hints (${hints.length})`}
        note="Possibilities, not facts. Open one to see what it rests on."
      >
        <FindingItems items={hints} lookup={lookup} empty="No hints in this range." />
      </Section>
    </div>
  )
}

function FindingItems({ items, lookup, empty }: { items: Finding[]; lookup: Lookup; empty: string }) {
  const [open, setOpen] = useState<number | null>(null)
  const [shown, setShown] = useState(10)
  if (!items.length) return <p className="py-6 text-center text-sm text-slate">{empty}</p>
  return (
    <>
      <ul className="divide-y divide-light-grey">
        {items.slice(0, shown).map((finding, index) => {
          const isOpen = open === index
          const alert = finding.level === 'alert'
          return (
            <li key={`${finding.type}-${finding.at}-${index}`} className="py-3">
              <button
                type="button"
                onClick={() => setOpen(isOpen ? null : index)}
                aria-expanded={isOpen}
                className="flex w-full items-start gap-3 text-left"
              >
                <span
                  aria-hidden
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${alert ? 'bg-status-red' : 'border border-status-gold'}`}
                />
                <span className="min-w-0 flex-1">
                  <span className={`block text-sm ${alert ? 'font-medium text-ink' : 'text-ink'}`}>
                    {findingTitle(finding, lookup)}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate">
                    {alert ? 'Alert' : 'Hint'} · {formatWhen(finding.at)}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-medium text-status-blue">{isOpen ? 'Hide' : 'Details'}</span>
              </button>
              {isOpen ? <Evidence finding={finding} lookup={lookup} /> : null}
            </li>
          )
        })}
      </ul>
      {items.length > shown ? (
        <button
          type="button"
          onClick={() => setShown((n) => n + 20)}
          className="mt-3 text-sm font-medium text-status-blue hover:underline"
        >
          Show more ({items.length - shown} left)
        </button>
      ) : null}
    </>
  )
}

function Evidence({ finding, lookup }: { finding: Finding; lookup: Lookup }) {
  const e = finding.evidence
  const matches = Array.isArray(e.possible_matches) ? (e.possible_matches as PossibleMatch[]) : []
  const comparison =
    e.comparison && typeof e.comparison === 'object'
      ? (e.comparison as { matched?: string[]; differed?: string[] })
      : null

  return (
    <div className="ml-5 mt-3 space-y-3 rounded-lg bg-shop-floor p-4 text-sm">
      {finding.level === 'hint' && HINT_MEANING[finding.type] ? (
        <p className="text-body-text">{HINT_MEANING[finding.type]}</p>
      ) : null}

      {finding.user_ids.length ? (
        <Row label="Accounts">
          {finding.user_ids.map((id) => (
            <PersonLink key={id} person={lookup.people[id]} />
          ))}
        </Row>
      ) : null}
      {finding.device_ids.length ? (
        <Row label="Browsers">
          {finding.device_ids.map((id) => (
            <BrowserChip key={id} browser={lookup.browsers[id] ?? { id }} />
          ))}
        </Row>
      ) : null}
      {finding.ips.length ? (
        <Row label="IPs">
          {finding.ips.map((ip) => (
            <IpChip key={ip} ip={lookup.ips[ip] ?? null} />
          ))}
        </Row>
      ) : null}
      {finding.session_ids.length ? (
        <Row label="Sessions">
          {finding.session_ids.map((id, i) => (
            <Link key={id} href={sessionHref(id)} className="font-medium text-status-blue hover:underline">
              Session {i + 1}
            </Link>
          ))}
        </Row>
      ) : null}

      {finding.type === 'concurrent_sessions' ? (
        <p className="text-body-text">
          Both sessions were active between {formatWhen(e.overlap_from as string)} and{' '}
          {formatWhen(e.overlap_to as string)}.
          {e.unknown_browser ? ' One session has no device ID, so whether the browsers differ is unknown.' : ''}
        </p>
      ) : null}
      {finding.type.startsWith('failed_burst') ? (
        <p className="text-body-text">
          {String(e.count)} failed attempts from {formatWhen(e.from as string)} to {formatWhen(e.to as string)}.
          {e.no_device_id ? ' None sent a device ID: possibly a script rather than the CRM page.' : ''}
        </p>
      ) : null}
      {comparison ? (
        <p className="text-body-text">
          {comparison.matched?.length ? `Same ${traitList(comparison.matched)}. ` : ''}
          {comparison.differed?.length ? `Different ${traitList(comparison.differed)}.` : ''}
        </p>
      ) : null}
      {finding.type === 'timezone_mismatch' && Array.isArray(e.timezone_countries) ? (
        <p className="text-body-text">
          Time zone {String(e.timezone)} belongs to {(e.timezone_countries as string[]).join(', ')}; the IP is in{' '}
          {String(e.ip_country)}.
        </p>
      ) : null}
      {matches.map((match) => (
        <div key={match.browser.id} className="rounded-md border-hairline border-slate bg-white p-3">
          <BrowserChip browser={match.browser} />
          <p className="mt-2 text-body-text">{matchSentence(match)}</p>
        </div>
      ))}
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="w-20 shrink-0 text-slate">{label}</span>
      <span className="flex min-w-0 flex-wrap gap-x-5 gap-y-2">{children}</span>
    </div>
  )
}
