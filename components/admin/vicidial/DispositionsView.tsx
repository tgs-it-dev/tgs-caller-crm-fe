'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { AgentCell, Rate, StatusHeading } from '@/components/admin/vicidial/parts'
import { DataTable, type DataColumn, type ServerPaging } from '@/components/ui/DataTable'
import {
  bucketLabel,
  otherCount,
  statusColumns,
  type DispositionRow,
  type DispositionsReport,
} from '@/lib/vicidialStats'

function count(id: string, header: ReactNode, value: (row: DispositionRow) => number): DataColumn<DispositionRow> {
  return {
    id,
    header,
    align: 'right',
    render: (row) => <span className="tabular-nums">{value(row)}</span>,
  }
}

/**
 * Each agent's calls by dialer status for every day, week or month in the range.
 *
 * The eight statuses with the most calls get a column; the rest fold into
 * Other, which opens them in place. The order comes from the API and counts the
 * whole result, so turning a page never moves a column.
 */
export function DispositionsView({
  report,
  paging,
  busy,
}: {
  report: DispositionsReport
  paging: ServerPaging
  busy: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const granularity = report.meta.granularity
  // Memoised on the list itself, so the columns below are rebuilt only when it changes.
  const { shown, folded } = useMemo(() => statusColumns(report.statuses), [report.statuses])

  const showDialer = report.meta.dialers.length > 1

  const columns = useMemo<DataColumn<DispositionRow>[]>(() => {
    const other: DataColumn<DispositionRow>[] =
      folded.length === 0
        ? []
        : [
            {
              id: 'other',
              header: (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded((open) => !open)}
                  className="inline-flex items-center gap-1 font-semibold text-ink underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-navy"
                >
                  {expanded ? (
                    <ChevronDown aria-hidden className="h-4 w-4" />
                  ) : (
                    <ChevronRight aria-hidden className="h-4 w-4" />
                  )}
                  Other ({folded.length})
                </button>
              ),
              align: 'right',
              render: (row) => <span className="tabular-nums">{otherCount(row, folded)}</span>,
            },
            ...(expanded
              ? folded.map((status) =>
                  count(`status-${status}`, <StatusHeading code={status} />, (row) => row.statuses[status] ?? 0)
                )
              : []),
          ]
    // A week or month with one partial day is partial in every row; the banner says that once.
    const daily = granularity === 'day'
    return [
      {
        id: 'agent',
        header: 'Agent',
        render: (row) => (
          <AgentCell
            agent={row.agent}
            partial={daily && !row.data_complete}
            dialer={showDialer ? row.agent.dialer_name : null}
          />
        ),
      },
      {
        id: 'period',
        header: 'Period',
        render: (row) => <span className="whitespace-nowrap">{bucketLabel(row, granularity)}</span>,
      },
      { id: 'team', header: 'Team', render: (row) => row.agent.team_name ?? '-' },
      count('calls', 'Calls', (row) => row.calls),
      // Next to Calls, so the figure that matters never scrolls out of sight.
      {
        id: 'conversion',
        header: 'Conversion',
        align: 'right',
        render: (row) => <Rate value={row.conversion_rate} />,
      },
      ...shown.map((status) =>
        count(`status-${status}`, <StatusHeading code={status} />, (row) => row.statuses[status] ?? 0)
      ),
      ...other,
    ]
  }, [expanded, folded, granularity, showDialer, shown])

  return (
    <div aria-busy={busy} className={busy ? 'opacity-60' : undefined}>
      <DataTable
        title="Agent dispositions"
        ariaLabel="Each agent's calls by dialer status"
        toolbar={
          <p className="text-sm leading-[140%] text-slate">
            Conversion is calls with a sale status ({report.sale_statuses.join(', ') || 'none set'}) over all
            the agent&apos;s calls.
          </p>
        }
        rows={report.items}
        columns={columns}
        getRowId={(row) => `${row.bucket_start}:${row.agent.dialer_id}:${row.agent.vicidial_user_id}`}
        emptyMessage="No calls in this range."
        paging={paging}
        minWidth="max-content"
      />
    </div>
  )
}
