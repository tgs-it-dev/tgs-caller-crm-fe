'use client'

import { useEffect, useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { DataTable, type DataColumn } from '@/components/ui/DataTable'
import { Input } from '@/components/ui/Input'
import { Segmented } from '@/components/ui/Segmented'
import {
  SALE_KIND_LABEL,
  SALE_SEARCH_MAX,
  fetchAgentSales,
  fetchMySales,
  searchMySales,
  type AgentSaleItem,
  type AgentSaleKind,
  type AgentSaleList,
  type CloserSaleSearchItem,
  type CloserSaleSearchList,
  type PeriodChoice,
  type SalePolicyStatus,
} from '@/lib/agentStats'
import { AuthError } from '@/lib/auth'
import { formatDateTime, formatMoney, formatPhone } from '@/lib/format'
import type { StatsStage } from '@/lib/fronterStats'
import { waitForMocking } from '@/lib/mockReady'
import { formatMonth } from '@/lib/policies'
import { POLICY_STATUS_LABEL, POLICY_STATUS_TONE } from '@/lib/retention'
import { withSession } from '@/lib/session'

const PAGE_SIZE = 50
const SEARCH_PAGE_SIZE = 20
/** How long after the last key the search goes out, as on the fronter's Leads. */
const SEARCH_WAITS_MS = 300
const SEARCH_FIELDS = 'Search all your sales by name, phone, policy number, VIN, plate or vehicle'

type StatusChoice = 'all' | SalePolicyStatus

const STATUS_OPTIONS: readonly { value: StatusChoice; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: POLICY_STATUS_LABEL.pending },
  { value: 'retained', label: POLICY_STATUS_LABEL.retained },
  { value: 'cancelled', label: POLICY_STATUS_LABEL.cancelled },
]

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; list: T }

function messageFor(err: unknown): string {
  if (err instanceof AuthError && err.status === 401)
    return 'Your session has ended. Please sign in again.'
  if (err instanceof AuthError && err.status === 403)
    return 'You no longer have access to these sales.'
  return 'Could not load these sales.'
}

function amount(value: string | null) {
  return value === null ? '-' : formatMoney(value)
}

type SaleRow = AgentSaleItem | CloserSaleSearchItem

function statusBadge(sale: SaleRow) {
  return sale.policy_status ? (
    <Badge tone={POLICY_STATUS_TONE[sale.policy_status]}>
      {POLICY_STATUS_LABEL[sale.policy_status]}
    </Badge>
  ) : (
    '-'
  )
}

function paidMonth(sale: SaleRow) {
  return sale.paid_month ? (
    <span className="whitespace-nowrap">{formatMonth(sale.paid_month, 'short')}</span>
  ) : (
    '-'
  )
}

const SALE_DATE: DataColumn<SaleRow> = {
  id: 'sold_at',
  header: 'Sale date',
  render: (sale) => <span className="whitespace-nowrap">{formatDateTime(sale.sold_at)}</span>,
}
const QA_COLUMNS: DataColumn<SaleRow>[] = [
  {
    id: 'score',
    header: 'QA score',
    align: 'right',
    render: (sale) => <span className="tabular-nums">{sale.qa_score ?? '-'}</span>,
  },
  {
    id: 'note',
    header: 'QA notes',
    render: (sale) => (
      <span className="block min-w-[180px] max-w-[320px] whitespace-normal">
        {sale.qa_note ?? '-'}
      </span>
    ),
  },
]

function columnsFor(stage: StatsStage, amounts: boolean): DataColumn<AgentSaleItem>[] {
  return [
    { id: 'lead', header: 'Lead', render: (sale) => sale.lead_name },
    ...(stage === 'fronter'
      ? [{ id: 'closer', header: 'Closer', render: (sale: AgentSaleItem) => sale.closer_name }]
      : []),
    SALE_DATE,
    { id: 'policy', header: 'Policy number', render: (sale) => sale.policy_number ?? '-' },
    { id: 'status', header: 'Status', render: statusBadge },
    ...(stage === 'closer' ? [{ id: 'paid', header: 'Paid', render: paidMonth }] : []),
    ...QA_COLUMNS,
    ...(amounts
      ? ([
          { id: 'total', header: 'Total', align: 'right', render: (s) => amount(s.total_payment) },
          { id: 'down', header: 'Down', align: 'right', render: (s) => amount(s.down_payment) },
          {
            id: 'monthly',
            header: 'Monthly',
            align: 'right',
            render: (s) => amount(s.monthly_payment),
          },
        ] satisfies DataColumn<AgentSaleItem>[])
      : []),
  ]
}

function vehicleOf(sale: CloserSaleSearchItem): string {
  const parts = [sale.vehicle_year, sale.vehicle_make, sale.vehicle_model].filter(Boolean)
  return parts.length ? parts.join(' ') : '-'
}

/** A search finds a sale by any of these, so they all show. */
const SEARCH_COLUMNS: DataColumn<CloserSaleSearchItem>[] = [
  { id: 'lead', header: 'Lead', render: (sale) => sale.lead_name },
  {
    id: 'phone',
    header: 'Phone',
    render: (sale) => <span className="whitespace-nowrap">{formatPhone(sale.lead_phone)}</span>,
  },
  SALE_DATE,
  { id: 'vehicle', header: 'Vehicle', render: vehicleOf },
  { id: 'vin', header: 'VIN', render: (sale) => sale.vin ?? '-' },
  { id: 'plate', header: 'Plate', render: (sale) => sale.license_plate ?? '-' },
  { id: 'policy', header: 'Policy number', render: (sale) => sale.policy_number ?? '-' },
  { id: 'status', header: 'Status', render: statusBadge },
  { id: 'paid', header: 'Paid', render: paidMonth },
  ...QA_COLUMNS,
]

/**
 * The sales behind an agent's Sold, Paid or Cancelled figure, newest first. Paid
 * is counted by month, so its tab shows on a month only. A fronter has Sold only.
 * With no `userId`, the signed-in closer's own.
 *
 * `searchable` adds a search over every sale the closer made, whatever the period,
 * at the top right. While it has text the table shows the matches; clearing it
 * brings the period's list back where it was. The table itself never remounts,
 * so the box keeps its focus.
 */
export function AgentSalesTable({
  userId,
  stage,
  choice,
  amounts = false,
  searchable = false,
}: {
  userId: string | null
  stage: StatsStage
  choice: PeriodChoice
  /** A Super Admin's view: the amounts come back, so they get columns. */
  amounts?: boolean
  /** The closer's own My Stats: search all of their sales. */
  searchable?: boolean
}) {
  // The fields, not the object: a parent may build a new one every render.
  const { period, day } = choice
  const monthly = period === 'month'
  const kinds: AgentSaleKind[] =
    stage === 'closer' ? ['sold', ...(monthly ? (['paid'] as const) : []), 'cancelled'] : ['sold']
  const [picked, setPicked] = useState<AgentSaleKind>('sold')
  const kind = kinds.includes(picked) ? picked : 'sold'
  const [offset, setOffset] = useState(0)
  const [load, setLoad] = useState<LoadState<AgentSaleList>>({ status: 'loading' })

  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [searchStatus, setSearchStatus] = useState<StatusChoice>('all')
  const [searchOffset, setSearchOffset] = useState(0)
  const [found, setFound] = useState<LoadState<CloserSaleSearchList>>({ status: 'loading' })
  const searching = searchable && q !== ''

  // Adjusting state during render, not in an effect, when the period or agent changes.
  const [asked, setAsked] = useState({ period, day, userId })
  if (asked.period !== period || asked.day !== day || asked.userId !== userId) {
    setAsked({ period, day, userId })
    setOffset(0)
    setLoad({ status: 'loading' })
  }

  useEffect(() => {
    let cancelled = false
    const page = { limit: PAGE_SIZE, offset }
    const asking = { period, day }

    waitForMocking()
      .then(() =>
        withSession((token) =>
          userId
            ? fetchAgentSales(userId, stage, asking, kind, page, token)
            : fetchMySales(asking, kind, page, token)
        )
      )
      .then((list) => {
        if (!cancelled) setLoad({ status: 'ready', list })
      })
      .catch((err) => {
        if (!cancelled) setLoad({ status: 'error', message: messageFor(err) })
      })

    return () => {
      cancelled = true
    }
  }, [userId, stage, period, day, kind, offset])

  // The search goes out once typing stops; a new one starts on the first page.
  useEffect(() => {
    const next = text.trim()
    if (next === q) return
    const timer = setTimeout(() => {
      setQ(next)
      setSearchOffset(0)
      setFound({ status: 'loading' })
    }, SEARCH_WAITS_MS)
    return () => clearTimeout(timer)
  }, [text, q])

  useEffect(() => {
    if (!searchable || !q) return
    let cancelled = false
    const search = { q, status: searchStatus === 'all' ? null : searchStatus }
    const page = { limit: SEARCH_PAGE_SIZE, offset: searchOffset }

    waitForMocking()
      .then(() => withSession((token) => searchMySales(search, page, token)))
      .then((list) => {
        if (!cancelled) setFound({ status: 'ready', list })
      })
      .catch((err) => {
        if (!cancelled) setFound({ status: 'error', message: messageFor(err) })
      })

    // Only the newest reply is drawn, so a slow one can't replace it.
    return () => {
      cancelled = true
    }
  }, [searchable, q, searchStatus, searchOffset])

  function choose(next: AgentSaleKind) {
    setPicked(next)
    setOffset(0)
    setLoad({ status: 'loading' })
  }

  function chooseStatus(next: StatusChoice) {
    setSearchStatus(next)
    setSearchOffset(0)
    setFound({ status: 'loading' })
  }

  const list = load.status === 'ready' ? load.list : null
  const matches = found.status === 'ready' ? found.list : null
  const shown = searching ? found : load
  const shownList = searching ? matches : list

  const search = searchable ? (
    <div className="w-full sm:w-72">
      <Input
        type="search"
        size="small"
        placeholder="Search all sales"
        aria-label={SEARCH_FIELDS}
        title={SEARCH_FIELDS}
        value={text}
        onChange={(event) => setText(event.target.value)}
        maxLength={SALE_SEARCH_MAX}
      />
    </div>
  ) : undefined

  return (
    <DataTable<SaleRow>
      title="Policies"
      ariaLabel={searching ? 'Sales matching your search' : `${SALE_KIND_LABEL[kind]} policies`}
      actions={search}
      toolbar={
        <div className="flex flex-col gap-3">
          {searching ? (
            <>
              <p className="text-sm text-slate">Matching all your sales, from any date.</p>
              <Segmented
                label="Policy status"
                options={STATUS_OPTIONS}
                value={searchStatus}
                onChange={chooseStatus}
              />
            </>
          ) : (
            kinds.length > 1 && (
              <Segmented
                label="Which policies"
                options={kinds.map((value) => ({ value, label: SALE_KIND_LABEL[value] }))}
                value={kind}
                onChange={choose}
              />
            )
          )}
          {shown.status === 'error' && <Alert>{shown.message}</Alert>}
        </div>
      }
      rows={shownList?.items ?? []}
      columns={
        (searching ? SEARCH_COLUMNS : columnsFor(stage, amounts)) as DataColumn<SaleRow>[]
      }
      getRowId={(sale) => sale.interaction_id}
      emptyMessage={
        shown.status === 'loading'
          ? searching
            ? 'Searching your sales…'
            : 'Loading policies…'
          : shown.status === 'error'
            ? 'No policies to show.'
            : searching
              ? 'No sales match this search.'
              : `No ${SALE_KIND_LABEL[kind].toLowerCase()} policies in this period.`
      }
      paginate={false}
      paging={
        shownList
          ? {
              total: shownList.total,
              limit: shownList.limit,
              offset: shownList.offset,
              onOffsetChange: (next) => {
                if (searching) {
                  setSearchOffset(next)
                  setFound({ status: 'loading' })
                } else {
                  setOffset(next)
                  setLoad({ status: 'loading' })
                }
              },
            }
          : undefined
      }
      minWidth="max-content"
    />
  )
}
