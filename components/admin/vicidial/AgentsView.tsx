'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { BadgeDollarSign, ChevronDown, ChevronRight, Phone, PhoneForwarded, PhoneMissed } from 'lucide-react'
import { NotInTable } from '@/components/admin/vicidial/NotInTable'
import { AgentCell, CountAndRate, percent } from '@/components/admin/vicidial/parts'
import { StatTile } from '@/components/fronter/StatTile'
import { DataTable, type DataColumn, type ServerPaging } from '@/components/ui/DataTable'
import {
  agentLabel,
  bucketLabel,
  callResults,
  type DispositionRow,
  type DispositionsReport,
} from '@/lib/vicidialStats'

const rowId = (row: DispositionRow) => `${row.bucket_start}:${row.agent.dialer_id}:${row.agent.vicidial_user_id}`

/** How everybody's calls went: the totals, then a row each, which opens onto every way they ended. */
export function AgentsView({
  report,
  paging,
  splitter,
  canLink,
  busy,
}: {
  report: DispositionsReport
  paging: ServerPaging
  /** The choice of days, weeks or months, which belongs to the table. */
  splitter: ReactNode
  canLink: boolean
  busy: boolean
}) {
  const [open, setOpen] = useState<string | null>(null)
  const { summary, unlinked } = report
  const granularity = report.meta.granularity
  const severalDialers = report.meta.dialers.length > 1

  const columns = useMemo<DataColumn<DispositionRow>[]>(
    () => [
      {
        id: 'agent',
        header: 'Agent',
        render: (row) => {
          const id = rowId(row)
          const Arrow = open === id ? ChevronDown : ChevronRight
          return (
            <AgentCell
              agent={row.agent}
              // A longer stretch with a day missing is said once, in the banner.
              partial={granularity === 'day' && !row.data_complete}
              dialer={severalDialers ? row.agent.dialer_name : null}
              name={
                <button
                  type="button"
                  aria-expanded={open === id}
                  onClick={() => setOpen(open === id ? null : id)}
                  className="-ml-1 inline-flex items-center gap-1 font-medium text-ink hover:underline"
                >
                  <Arrow aria-hidden className="h-4 w-4 text-slate" />
                  {agentLabel(row.agent)}
                </button>
              }
            />
          )
        },
      },
      ...(granularity === 'range'
        ? []
        : [
            {
              id: 'period',
              header: 'Dates',
              render: (row: DispositionRow) => (
                <span className="whitespace-nowrap">{bucketLabel(row, granularity)}</span>
              ),
            },
          ]),
      {
        id: 'calls',
        header: 'Calls',
        align: 'right',
        render: (row) => <span className="tabular-nums">{row.calls.toLocaleString()}</span>,
      },
      {
        id: 'transfers',
        header: 'Transferred',
        align: 'right',
        render: (row) => <CountAndRate count={row.transfers} rate={row.transfer_rate} />,
      },
      {
        id: 'sales',
        header: 'Sales',
        align: 'right',
        render: (row) => <CountAndRate count={row.sales} rate={row.conversion_rate} />,
      },
    ],
    [granularity, open, severalDialers]
  )

  const ofTheirs = (rate: number | null) =>
    rate === null ? undefined : `${percent(rate)} of ${summary.handled.toLocaleString()}`

  return (
    <div aria-busy={busy} className={`space-y-5 ${busy ? 'opacity-60' : ''}`}>
      <div className={`grid grid-cols-1 gap-5 sm:grid-cols-2 ${summary.no_agent === null ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}>
        <StatTile
          label="Calls"
          value={summary.calls.toLocaleString()}
          detail={summary.no_agent === null ? undefined : `${summary.handled.toLocaleString()} with an agent`}
          icon={<Phone strokeWidth={2} aria-hidden />}
        />
        <StatTile
          label="Transferred"
          value={summary.transfers.toLocaleString()}
          detail={ofTheirs(summary.transfer_rate)}
          icon={<PhoneForwarded strokeWidth={2} aria-hidden />}
        />
        <StatTile
          label="Sales"
          value={summary.sales.toLocaleString()}
          detail={ofTheirs(summary.conversion_rate)}
          icon={<BadgeDollarSign strokeWidth={2} aria-hidden />}
        />
        {summary.no_agent !== null && (
          <StatTile
            label="Never reached an agent"
            value={summary.no_agent.toLocaleString()}
            detail={summary.dropped ? `${summary.dropped.toLocaleString()} had no agent free` : undefined}
            icon={<PhoneMissed strokeWidth={2} aria-hidden />}
          />
        )}
      </div>

      <DataTable
        title="Agents"
        ariaLabel="Each agent's calls, transfers and sales"
        actions={splitter}
        toolbar={
          report.items.length > 0 ? (
            <p className="text-sm leading-[140%] text-slate">Click a name to see how their calls ended.</p>
          ) : undefined
        }
        rows={report.items}
        columns={columns}
        getRowId={rowId}
        expandedRowId={open}
        renderExpanded={(row) => <Results row={row} report={report} />}
        emptyMessage="No calls in these dates."
        paging={paging}
      />

      <NotInTable
        noAgent={summary.no_agent ?? 0}
        dropped={summary.dropped ?? 0}
        unlinked={unlinked}
        severalDialers={severalDialers}
        canLink={canLink}
      />
    </div>
  )
}

/** Every way one row's calls ended, in words, the dialer's own code beside each. */
function Results({ row, report }: { row: DispositionRow; report: DispositionsReport }) {
  const results = callResults(row, report)
  if (results.length === 0) return <p className="text-sm text-slate">No calls.</p>
  return (
    <dl className="grid grid-cols-1 gap-x-10 gap-y-2 py-1 sm:grid-cols-2 lg:grid-cols-3">
      {results.map(({ code, name, count }) => (
        <div key={code} className="flex items-baseline justify-between gap-4 text-sm">
          <dt className="text-body-text">
            {name ?? code} {name && <span className="text-xs text-slate">{code}</span>}
          </dt>
          <dd className="font-semibold tabular-nums text-ink">{count.toLocaleString()}</dd>
        </div>
      ))}
    </dl>
  )
}
