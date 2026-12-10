'use client'

import { PhoneForwarded, Target } from 'lucide-react'
import { Notice, RateBar } from '@/components/admin/vicidial/parts'
import { StatTile } from '@/components/fronter/StatTile'
import { formatPercent } from '@/lib/format'
import { bucketLabel, type ConversionReport } from '@/lib/vicidialStats'

const ICON = { 'aria-hidden': true, strokeWidth: 2 } as const

function ofCalls(numerator: number, denominator: number, closer: boolean): string {
  return `${numerator} of ${denominator} ${closer ? 'handled calls' : 'calls'}`
}

/**
 * Fronter conversion, or closer success, with what each figure is made of.
 * Every rate is the API's; the bars only draw it.
 */
export function ConversionView({ report, busy }: { report: ConversionReport; busy: boolean }) {
  const closer = report.scope === 'closer'
  const { overall } = report
  const nothingCounted = report.statuses_counted.length === 0

  return (
    <div aria-busy={busy} className={`space-y-5 ${busy ? 'opacity-60' : ''}`}>
      {/* A grid, so one tile keeps a card's width instead of stretching across the page. */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatTile
          label={closer ? 'Closer success' : 'Fronter conversion'}
          value={formatPercent(overall.rate)}
          detail={ofCalls(overall.numerator, overall.denominator, closer)}
          icon={<Target {...ICON} />}
        />
        {closer && overall.transfers_in !== null && (
          <StatTile
            label="Transfers to closers"
            value={overall.transfers_in}
            detail="estimate"
            icon={<PhoneForwarded {...ICON} />}
          />
        )}
      </div>

      {nothingCounted ? (
        <Notice tone="info" title={closer ? 'No sale statuses are set.' : 'No fronter statuses are set.'}>
          Nothing counts towards this figure until a Super Admin sets which dialer statuses do.
        </Notice>
      ) : (
        <p className="text-sm leading-[150%] text-slate">
          {closer ? 'Sales' : 'Counted'}: calls ending {report.statuses_counted.join(', ')}
          {closer ? ', over the calls each closer handled.' : ', over every call the fronters worked.'}
        </p>
      )}

      {report.by_team.length > 0 && (
        <section className="rounded-xl border-hairline border-slate bg-white p-5">
          <h2 className="mb-2 text-base font-semibold text-ink">By team</h2>
          <ul aria-label="Rate by team">
            {report.by_team.map((team) => (
              <RateBar
                key={team.team_id}
                label={team.team_name}
                rate={team.rate}
                detail={ofCalls(team.numerator, team.denominator, closer)}
              />
            ))}
          </ul>
        </section>
      )}

      {report.by_bucket.length > 0 && (
        <section className="rounded-xl border-hairline border-slate bg-white p-5">
          <h2 className="mb-2 text-base font-semibold text-ink">By {report.meta.granularity}</h2>
          <ul aria-label={`Rate by ${report.meta.granularity}`}>
            {report.by_bucket.map((bucket) => (
              <RateBar
                key={bucket.bucket_start}
                label={bucketLabel(bucket, report.meta.granularity)}
                rate={bucket.rate}
                detail={ofCalls(bucket.numerator, bucket.denominator, closer)}
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
