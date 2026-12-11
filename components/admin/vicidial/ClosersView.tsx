'use client'

import { useMemo } from 'react'
import { AgentCell, Rate } from '@/components/admin/vicidial/parts'
import { DataTable, type DataColumn, type ServerPaging } from '@/components/ui/DataTable'
import { bucketLabel, codeLabel, type CloserReport, type CloserRow } from '@/lib/vicidialStats'

function count(id: string, header: string, value: (row: CloserRow) => number): DataColumn<CloserRow> {
  return {
    id,
    header,
    align: 'right',
    render: (row) => <span className="tabular-nums">{value(row)}</span>,
  }
}

/**
 * Each closer's calls on the closer in-groups: transfers in, handled, sales and
 * success. Most sales first, in the order the API sends.
 */
export function ClosersView({
  report,
  paging,
  busy,
}: {
  report: CloserReport
  paging: ServerPaging
  busy: boolean
}) {
  const granularity = report.meta.granularity
  const showDialer = report.meta.dialers.length > 1
  const estimated = report.items.some((row) => row.transfers_in_estimated)

  const columns = useMemo<DataColumn<CloserRow>[]>(
    () => [
      {
        id: 'closer',
        header: 'Closer',
        // Day view only: a partial week or month is said once, in the banner.
        render: (row) => (
          <AgentCell
            agent={row.agent}
            partial={granularity === 'day' && !row.data_complete}
            // The row's own, which for somebody who moved isn't always the one they are on now.
            dialer={showDialer ? row.dialer_name : null}
          />
        ),
      },
      {
        id: 'period',
        header: 'Period',
        render: (row) => <span className="whitespace-nowrap">{bucketLabel(row, granularity)}</span>,
      },
      { id: 'team', header: 'Team', render: (row) => row.agent.team_name ?? '-' },
      { id: 'ingroup', header: 'In-group', render: (row) => codeLabel(row.ingroup_id) },
      {
        id: 'transfers',
        header: 'Transfers in',
        align: 'right',
        render: (row) => (
          <span className="tabular-nums">
            {row.transfers_in}
            {row.transfers_in_estimated && <span className="text-slate"> est.</span>}
          </span>
        ),
      },
      count('handled', 'Handled', (row) => row.calls_handled),
      count('sales', 'Sales', (row) => row.sales),
      { id: 'success', header: 'Success', align: 'right', render: (row) => <Rate value={row.success_rate} /> },
    ],
    [granularity, showDialer]
  )

  return (
    <div aria-busy={busy} className={busy ? 'opacity-60' : undefined}>
      <DataTable
        title="Closer performance"
        ariaLabel="Each closer's transfers, handled calls, sales and success rate"
        toolbar={
          <p className="text-sm leading-[140%] text-slate">
            Success is sales over the calls the closer handled.
            {estimated &&
              ' Transfers in are an estimate: every call on the closer queues.'}
          </p>
        }
        rows={report.items}
        columns={columns}
        getRowId={(row) => `${row.bucket_start}:${row.dialer_id}:${row.agent.vicidial_user_id}:${row.ingroup_id}`}
        emptyMessage="No closer calls in this range."
        paging={paging}
        minWidth="max-content"
      />
    </div>
  )
}
