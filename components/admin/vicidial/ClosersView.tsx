'use client'

import { useMemo, type ReactNode } from 'react'
import { BadgeDollarSign, PhoneIncoming, TrendingUp } from 'lucide-react'
import { NotInTable } from '@/components/admin/vicidial/NotInTable'
import { AgentCell, CountAndRate, percent } from '@/components/admin/vicidial/parts'
import { StatTile } from '@/components/fronter/StatTile'
import { DataTable, type DataColumn, type ServerPaging } from '@/components/ui/DataTable'
import { bucketLabel, codeLabel, type CloserReport, type CloserRow } from '@/lib/vicidialStats'

/**
 * What became of the calls passed to closers: those on the queues ticked as
 * closers' on the Dialers page, whoever took them.
 */
export function ClosersView({
  report,
  paging,
  splitter,
  canLink,
  busy,
}: {
  report: CloserReport
  paging: ServerPaging
  splitter: ReactNode
  canLink: boolean
  busy: boolean
}) {
  const { summary, unlinked } = report
  const granularity = report.meta.granularity
  const severalDialers = report.meta.dialers.length > 1

  const columns = useMemo<DataColumn<CloserRow>[]>(
    () => [
      {
        id: 'closer',
        header: 'Closer',
        render: (row) => (
          <AgentCell
            agent={row.agent}
            partial={granularity === 'day' && !row.data_complete}
            // The row's own, which for somebody who moved isn't always the one they are on now.
            dialer={severalDialers ? row.dialer_name : null}
          />
        ),
      },
      ...(granularity === 'range'
        ? []
        : [
            {
              id: 'period',
              header: 'Dates',
              render: (row: CloserRow) => (
                <span className="whitespace-nowrap">{bucketLabel(row, granularity)}</span>
              ),
            },
          ]),
      { id: 'queue', header: 'Queue', render: (row) => codeLabel(row.ingroup_id) },
      {
        id: 'handled',
        header: 'Calls taken',
        align: 'right',
        render: (row) => <span className="tabular-nums">{row.calls_handled.toLocaleString()}</span>,
      },
      {
        id: 'sales',
        header: 'Sales',
        align: 'right',
        render: (row) => <CountAndRate count={row.sales} rate={row.success_rate} />,
      },
    ],
    [granularity, severalDialers]
  )

  return (
    <div aria-busy={busy} className={`space-y-5 ${busy ? 'opacity-60' : ''}`}>
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
        <StatTile
          label="Calls taken by closers"
          value={summary.calls_handled.toLocaleString()}
          icon={<PhoneIncoming strokeWidth={2} aria-hidden />}
        />
        <StatTile
          label="Sales"
          value={summary.sales.toLocaleString()}
          icon={<BadgeDollarSign strokeWidth={2} aria-hidden />}
        />
        <StatTile
          label="Calls that became a sale"
          value={percent(summary.success_rate)}
          icon={<TrendingUp strokeWidth={2} aria-hidden />}
        />
      </div>

      <DataTable
        title="Closers"
        ariaLabel="Each closer's calls and sales"
        actions={splitter}
        toolbar={
          <p className="text-sm leading-[140%] text-slate">
            Only calls that came through a closer queue.
          </p>
        }
        rows={report.items}
        columns={columns}
        getRowId={(row) =>
          `${row.bucket_start}:${row.dialer_id}:${row.agent.vicidial_user_id}:${row.ingroup_id}`
        }
        emptyMessage="No closer calls in these dates."
        paging={paging}
      />

      <NotInTable unlinked={unlinked} severalDialers={severalDialers} canLink={canLink} />
    </div>
  )
}
