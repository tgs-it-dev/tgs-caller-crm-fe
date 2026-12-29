'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Eye, EyeOff, Pencil } from 'lucide-react'
import { snapshotExtras, snapshotValue } from '@/components/admin/InteractionPanels'
import { LeadDetailsDialog, PolicyNumberDialog } from '@/components/admin/LeadRecordDialogs'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { DataTable, type DataColumn } from '@/components/ui/DataTable'
import { PageShell } from '@/components/ui/PageShell'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import { AuthError, isReadOnly } from '@/lib/auth'
import { planOf, revealCartNumbers, type CartNumbers } from '@/lib/cart'
import { formatDateTime, formatMileage, formatMoney, formatPhone, localZoneName } from '@/lib/format'
import { SOURCE_LABEL } from '@/lib/leadSource'
import { formatMonth } from '@/lib/policies'
import { POLICY_STATUS_LABEL, POLICY_STATUS_TONE } from '@/lib/retention'
import {
  fetchLeadHistory,
  isLeadNotFound,
  shownInHistory,
  type LeadHistory,
  type LeadHistoryEvent,
} from '@/lib/leads'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'
import { tokens } from '@/lib/theme'

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; history: LeadHistory }

type Lead = LeadHistory['lead']
type Status = LeadHistory['status']
type Outcome = NonNullable<Status['latest_fronter']>
type Cart = LeadHistory['carts'][number]
/** `ownSale`: the event is on a call a closer started as an Own Sale, which has no fronter. */
type Row = LeadHistoryEvent & { id: string; ownSale: boolean }

const HISTORY_PAGE_SIZE = 10

/** The fronter outcome that puts a lead on the team's callback list. */
const CALLBACK = 'Callback'

type Tone = 'neutral' | 'teal' | 'amber' | 'done'

export const STAGE_BADGE: Record<Status['stage'], { label: string; tone: Tone }> = {
  leads: { label: 'Added', tone: 'neutral' },
  qualified: { label: 'Qualified', tone: 'teal' },
  transferred: { label: 'Transferred', tone: 'amber' },
  sold: { label: 'Sold', tone: 'done' },
  paid: { label: 'Paid', tone: 'done' },
}

const FIELD_LABEL: Record<string, string> = {
  first_name: 'First name',
  last_name: 'Last name',
  phone_no: 'Phone',
  email: 'Email',
  address: 'Address',
  company: 'Company',
  mileage: 'Mileage',
  vehicle_year: 'Year',
  vehicle_make: 'Make',
  vehicle_model: 'Model',
  vin: 'VIN',
  license_plate: 'License plate',
  policy_number: 'Policy number',
}

/** Form answers the lead card already shows, so the form card leaves them out. */
const ON_THE_LEAD = new Set([...Object.keys(FIELD_LABEL), 'phone'])

/** How a transfer ended, when the next event doesn't already say so. */
const UNANSWERED: Partial<Record<string, { label: string; tone: 'red' | 'caution' }>> = {
  failed: { label: 'Failed', tone: 'red' },
  initiated: { label: 'Waiting', tone: 'caution' },
  offered: { label: 'Waiting', tone: 'caution' },
}

function messageFor(err: unknown): string {
  if (isLeadNotFound(err)) return 'There is no lead with that id.'
  if (err instanceof AuthError && err.status === 403)
    return 'You no longer have access to lead detail.'
  if (err instanceof AuthError && err.status === 401)
    return 'Your session has ended. Please sign in again.'
  return 'Could not load this lead.'
}

export function vehicleOf(lead: Lead) {
  return [lead.vehicle_year, lead.vehicle_make, lead.vehicle_model]
    .filter((part) => part !== null && part !== '')
    .join(' ')
}

function labelFor(key: string) {
  const words = key.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function Card({
  title,
  caption,
  actions,
  children,
}: {
  title: string
  caption?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="h-full min-w-0 rounded-xl border-hairline border-slate bg-white p-5">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3 border-b-hairline border-light-grey pb-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-[120%] text-ink">{title}</h2>
          {caption && <p className="mt-1 text-xs leading-[150%] text-slate">{caption}</p>}
        </div>
        {actions}
      </header>
      {children}
    </section>
  )
}

/** Labels beside their values; two pairs to a row when `wide` and there is room. */
export function Pairs({ wide = false, children }: { wide?: boolean; children: ReactNode }) {
  return (
    <dl
      className={`grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 ${
        wide ? 'md:grid-cols-[7rem_minmax(0,1fr)_7rem_minmax(0,1fr)]' : ''
      }`}
    >
      {children}
    </dl>
  )
}

export function Pair({ label, meta, children }: { label: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <>
      <dt className="text-sm leading-[140%] text-slate">{label}</dt>
      <dd className="min-w-0 break-words text-sm font-medium leading-[140%] text-ink">
        {children}
        {meta && (
          <span className="block text-xs font-normal leading-[150%] text-slate">{meta}</span>
        )}
      </dd>
    </>
  )
}

function who(outcome: Outcome) {
  return [outcome.actor_name, formatDateTime(outcome.at)].filter(Boolean).join(' · ')
}

function since(outcome: Outcome) {
  return [`Since ${formatDateTime(outcome.at)}`, outcome.actor_name].filter(Boolean).join(' · ')
}

function EditButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border-hairline border-slate bg-white px-3 py-1.5 text-xs font-medium text-navy hover:bg-shop-floor"
    >
      <Pencil className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
      {children}
    </button>
  )
}

/**
 * The lead's details, headed by its name unless `title` names the card instead.
 * `action` sits opposite the heading.
 */
export function LeadCard({
  lead,
  title,
  action,
}: {
  lead: Lead
  title?: string
  action?: ReactNode
}) {
  const by = lead.added_by_name ? ` by ${lead.added_by_name}` : ''
  return (
    <section className="h-full min-w-0 rounded-xl border-hairline border-slate bg-white p-5 lg:col-span-2">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 break-words text-xl font-semibold leading-[120%] text-ink">
          {title ?? lead.lead_name}
        </h2>
        {action}
      </div>
      <p className="mt-1 text-sm leading-[140%] text-slate">
        Added {formatDateTime(lead.created_at)}
        {by}
      </p>
      <div className="mt-4 border-t-hairline border-light-grey pt-4">
        <Pairs wide>
          <Pair label="Phone">{formatPhone(lead.phone_no)}</Pair>
          <Pair label="Vehicle">{vehicleOf(lead) || '-'}</Pair>
          <Pair label="Team">{lead.team_name}</Pair>
          <Pair label="VIN">{lead.vin ?? '-'}</Pair>
          <Pair label="Source">{SOURCE_LABEL[lead.source]}</Pair>
          <Pair label="License plate">{lead.license_plate ?? '-'}</Pair>
          {/* Optional, so left out when blank rather than a row of dashes. */}
          {lead.email && <Pair label="Email">{lead.email}</Pair>}
          {lead.mileage != null && <Pair label="Mileage">{formatMileage(lead.mileage)}</Pair>}
          {lead.address && <Pair label="Address">{lead.address}</Pair>}
          {lead.company && <Pair label="Company">{lead.company}</Pair>}
          <Pair label="Added by">{lead.added_by_name ?? '-'}</Pair>
          <Pair label="Last updated">{formatDateTime(lead.updated_at)}</Pair>
        </Pairs>
      </div>
    </section>
  )
}

function WhereItStands({ status }: { status: Status }) {
  const stage = STAGE_BADGE[status.stage]
  const { latest_fronter: fronter, latest_closer: closer, callback } = status
  return (
    <Card title="Where it stands">
      <Pairs>
        <Pair label="Stage">
          <Badge tone={stage.tone}>{stage.label}</Badge>
        </Pair>
        <Pair label="Latest fronter" meta={fronter && who(fronter)}>
          {fronter?.outcome ?? '-'}
        </Pair>
        <Pair label="Latest closer" meta={closer && who(closer)}>
          {closer?.outcome ?? '-'}
        </Pair>
        <Pair label="Callback" meta={callback && since(callback)}>
          {callback ? <Badge tone="caution">Waiting on a callback</Badge> : 'Not on the list'}
        </Pair>
        {status.awaiting_closer && (
          <Pair label="Transfer">
            <Badge tone="caution">Waiting for a closer</Badge>
          </Pair>
        )}
        {status.with_closer && (
          <Pair label="On a call">
            <Badge tone="teal">With {status.with_closer}</Badge>
          </Pair>
        )}
        <Pair label="Do not call">
          {status.do_not_call ? <Badge tone="red">Do not call</Badge> : 'No'}
        </Pair>
      </Pairs>
    </Card>
  )
}

function FronterForm({ form }: { form: LeadHistory['form'] }) {
  if (!form) {
    return (
      <Card title="Fronter form">
        <p className="text-sm text-slate">No form was saved for this lead.</p>
      </Card>
    )
  }
  const extras = snapshotExtras(form.snapshot).filter((key) => !ON_THE_LEAD.has(key))
  const by = form.saved_by ? ` by ${form.saved_by}` : ''
  const { consent } = form

  return (
    <Card
      title="Fronter form"
      caption={`Saved ${formatDateTime(form.saved_at)}${by}`}
    >
      <Pairs>
        <Pair
          label="Consent"
          meta={consent.consent_captured_at && formatDateTime(consent.consent_captured_at)}
        >
          {consent.consent_given ? 'Given' : 'Not given'}
        </Pair>
        <Pair label="Do not call">
          {consent.dnc_flagged
            ? `Yes${consent.dnc_source ? ` (${consent.dnc_source})` : ''}`
            : 'No'}
        </Pair>
        {extras.length === 0 ? (
          <Pair label="Other answers">
            <span className="font-normal text-slate">None recorded</span>
          </Pair>
        ) : (
          extras.map((key) => (
            <Pair key={key} label={labelFor(key)}>
              {snapshotValue(form.snapshot[key])}
            </Pair>
          ))
        )}
      </Pairs>
    </Card>
  )
}

type Reveal =
  | { status: 'hidden' }
  | { status: 'loading' }
  | { status: 'shown'; numbers: CartNumbers }
  | { status: 'error' }

/**
 * One call's cart, masked until a Super Admin asks to see the full numbers. `before` puts more pairs ahead of the payment, in the same grid;
 * `action` sits after Show full numbers.
 */
export function CartCard({
  cart,
  revealable,
  title = 'Card and payment',
  before,
  action,
}: {
  cart: Cart
  revealable: boolean
  title?: string
  before?: ReactNode
  action?: ReactNode
}) {
  const [reveal, setReveal] = useState<Reveal>({ status: 'hidden' })
  const shown = reveal.status === 'shown' ? reveal.numbers : null
  const by = cart.saved_by ? ` by ${cart.saved_by}` : ''

  const show = () => {
    setReveal({ status: 'loading' })
    withSession((token) => revealCartNumbers(cart.interaction_id, token))
      .then((numbers) => setReveal(numbers ? { status: 'shown', numbers } : { status: 'error' }))
      .catch(() => setReveal({ status: 'error' }))
  }

  const toggle =
    reveal.status === 'shown' ? (
      <button
        type="button"
        onClick={() => setReveal({ status: 'hidden' })}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-navy hover:underline"
      >
        <EyeOff className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        Hide numbers
      </button>
    ) : (
      <button
        type="button"
        onClick={show}
        disabled={reveal.status === 'loading'}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-navy hover:underline disabled:text-slate disabled:no-underline"
      >
        <Eye className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        {reveal.status === 'loading' ? 'Showing…' : 'Show full numbers'}
      </button>
    )

  return (
    <Card
      title={title}
      caption={`Saved ${formatDateTime(cart.saved_at)}${by}`}
      actions={
        <div className="flex flex-wrap items-center gap-3">
          {revealable && toggle}
          {action}
        </div>
      }
    >
      {reveal.status === 'error' && (
        <p role="alert" className="mb-3 text-xs leading-[150%] text-status-red">
          Could not show the full numbers. Try again.
        </p>
      )}
      <Pairs wide>
        {before}
        <Pair label="Account">
          <span className="tabular-nums">
            {shown ? shown.account_number : `•••• ${cart.account_last4}`}
          </span>
        </Pair>
        <Pair label="Total">{formatMoney(cart.total_payment)}</Pair>
        <Pair label="Routing">
          <span className="tabular-nums">
            {shown
              ? (shown.routing_number ?? '-')
              : cart.routing_last4
                ? `•••• ${cart.routing_last4}`
                : '-'}
          </span>
        </Pair>
        <Pair label="Down payment">{formatMoney(cart.down_payment)}</Pair>
        <Pair label="Expiry">{cart.expiry ?? '-'}</Pair>
        <Pair label="Monthly">{formatMoney(cart.monthly_payment)}</Pair>
        <Pair label="Policy number">{cart.policy_number ?? '-'}</Pair>
        {/* Here so it sits under Monthly, in the amounts' column. */}
        <Pair label="Plan">{planOf(cart.plan_months)}</Pair>
        <Pair label="Paid">{cart.paid_month ? formatMonth(cart.paid_month) : 'Not paid'}</Pair>
        <Pair label="Policy status">
          {cart.policy_status ? (
            <Badge tone={POLICY_STATUS_TONE[cart.policy_status]}>
              {POLICY_STATUS_LABEL[cart.policy_status]}
            </Badge>
          ) : (
            '-'
          )}
        </Pair>
      </Pairs>
    </Card>
  )
}

function Carts({
  history,
  revealable,
  onEditPolicy,
}: {
  history: LeadHistory
  revealable: boolean
  onEditPolicy?: (cart: Cart) => void
}) {
  if (history.carts.length === 0) {
    return (
      <Card title="Card and payment">
        <p className="text-sm text-slate">No card was saved for this lead.</p>
      </Card>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-5 [&>*]:flex-1">
      {history.carts.map((cart) => (
        <CartCard
          key={cart.interaction_id}
          cart={cart}
          revealable={revealable}
          action={
            onEditPolicy && (
              <EditButton onClick={() => onEditPolicy(cart)}>
                {cart.policy_number ? 'Edit policy number' : 'Add policy number'}
              </EditButton>
            )
          }
        />
      ))}
    </div>
  )
}

/** What happened, in words, with the pills and the detail that belong beside it. */
function describe(event: Row): {
  text: string
  badges: ReactNode[]
  detail?: ReactNode
} {
  const badges: ReactNode[] = []
  // A later version replaced an earlier outcome on the same call: a correction,
  // or the result of a worked callback. The system can't tell which, so say what
  // it replaced rather than calling it either.
  const replaced = event.previous_outcome ? `Changed from ${event.previous_outcome}` : undefined

  switch (event.kind) {
    case 'added':
      return { text: 'Lead added', badges }
    case 'lead_edited':
    case 'policy_number_changed':
      return {
        text: event.kind === 'lead_edited' ? 'Lead details edited' : 'Policy number changed',
        badges,
        detail: event.changes
          .map((change) => {
            const field = FIELD_LABEL[change.field] ?? change.field
            const shown = (value: string | null | undefined) =>
              value == null ? '-' : change.field === 'mileage' ? formatMileage(value) : value
            return `${field}: ${shown(change.before)} → ${shown(change.after)}`
          })
          .join(' · '),
      }
    case 'fronter_outcome':
      if (event.outcome === CALLBACK) {
        badges.push(
          <Badge key="callback" tone="caution">
            Callback
          </Badge>
        )
      }
      return { text: `Fronter outcome: ${event.outcome}`, badges, detail: replaced }
    case 'own_sale_started':
      badges.push(
        <Badge key="own-sale" tone="teal">
          Own Sale
        </Badge>
      )
      return { text: `Started by ${event.closer_name ?? 'a closer'}, no transfer`, badges }
    case 'qualification':
      if (event.ownSale) {
        return {
          text: (event.version ?? 1) > 1 ? 'Lead details updated' : 'Lead details saved',
          badges,
          detail: `Version ${event.version}`,
        }
      }
      return {
        text: (event.version ?? 1) > 1 ? 'Fronter form updated' : 'Fronter form saved',
        badges,
        detail: `Version ${event.version}`,
      }
    case 'transfer_offered': {
      const unanswered = event.transfer_status ? UNANSWERED[event.transfer_status] : undefined
      if (unanswered) {
        badges.push(
          <Badge key="status" tone={unanswered.tone}>
            {unanswered.label}
          </Badge>
        )
      }
      return { text: `Transfer offered to ${event.closer_name ?? 'any closer'}`, badges }
    }
    case 'transfer_accepted':
      badges.push(
        <Badge key="accepted" tone="teal">
          Accepted
        </Badge>
      )
      return { text: 'Transfer accepted', badges }
    case 'transfer_rejected':
      badges.push(
        <Badge key="rejected" tone="red">
          Rejected
        </Badge>
      )
      return { text: 'Transfer rejected', badges }
    case 'cart_saved': {
      const amounts = event.amounts
      const parts = amounts && [
        `Total ${formatMoney(amounts.total_payment)}`,
        `Down ${formatMoney(amounts.down_payment)}`,
        `Monthly ${formatMoney(amounts.monthly_payment)}`,
        ...(amounts.plan_months != null ? [planOf(amounts.plan_months)] : []),
        ...(amounts.policy_number ? [`Policy ${amounts.policy_number}`] : []),
      ]
      return { text: 'Card saved', badges, detail: parts?.join(' · ') }
    }
    case 'closer_outcome':
      return { text: `Closer outcome: ${event.outcome}`, badges, detail: replaced }
    case 'sold':
      badges.push(
        <Badge key="sold" tone="done">
          Sold
        </Badge>
      )
      return { text: 'Sold', badges, detail: event.outcome }
    case 'do_not_call':
      badges.push(
        <Badge key="dnc" tone="red">
          Do not call
        </Badge>
      )
      return {
        text: 'Number added to the do-not-call list',
        badges,
        detail: event.reason ?? undefined,
      }
  }
}

function historyColumns(): DataColumn<Row>[] {
  return [
    {
      id: 'time',
      header: 'Time',
      render: (row) => (
        <span className="whitespace-nowrap tabular-nums">{formatDateTime(row.at)}</span>
      ),
    },
    {
      id: 'event',
      header: 'Event',
      render: (row) => {
        const { text, badges } = describe(row)
        return (
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{text}</span>
            {badges}
          </span>
        )
      },
    },
    {
      id: 'detail',
      header: 'Details',
      render: (row) => (
        <span className="text-sm text-body-text">{describe(row).detail ?? ''}</span>
      ),
    },
    {
      id: 'by',
      header: 'By',
      render: (row) => <span className="whitespace-nowrap">{row.actor_name ?? '-'}</span>,
    },
  ]
}

function History({ history }: { history: LeadHistory }) {
  const ownSaleCalls = new Set(
    history.events
      .filter((event) => event.kind === 'own_sale_started')
      .map((event) => event.interaction_id)
  )
  const rows: Row[] = history.events
    .filter(shownInHistory)
    .map((event, index) => ({
      ...event,
      id: String(index),
      ownSale: event.interaction_id != null && ownSaleCalls.has(event.interaction_id),
    }))
  return (
    <DataTable
      title="History"
      ariaLabel="Everything that happened to this lead"
      actions={
        <span className="whitespace-nowrap text-xs leading-[150%] text-slate">
          Oldest first · Times in {localZoneName()}
        </span>
      }
      rows={rows}
      columns={historyColumns()}
      getRowId={(row) => row.id}
      getRowSx={(row) => (row.kind === 'sold' ? { backgroundColor: tokens.strip } : undefined)}
      emptyMessage="Nothing has happened to this lead yet."
      pageSize={HISTORY_PAGE_SIZE}
      minWidth={760}
    />
  )
}

/**
 * Everything recorded on a lead and everything that happened to it. Only a Super
 * Admin may show a cart's full numbers, so anyone else gets it masked. The edit
 * buttons show only where a handler is passed.
 */
export function LeadRecord({
  history,
  revealable = false,
  onEditLead,
  onEditPolicy,
}: {
  history: LeadHistory
  revealable?: boolean
  onEditLead?: () => void
  onEditPolicy?: (cart: Cart) => void
}) {
  return (
    <div className="space-y-5">
      {/* Rows stretch, so cards side by side end level rather than leaving a gap. */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <LeadCard
          lead={history.lead}
          action={onEditLead && <EditButton onClick={onEditLead}>Edit</EditButton>}
        />
        <WhereItStands status={history.status} />
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <FronterForm form={history.form} />
        <Carts history={history} revealable={revealable} onEditPolicy={onEditPolicy} />
      </div>
      <History history={history} />
    </div>
  )
}

/** Where the back link goes: the page that opened the lead, Reports otherwise. */
const BACK_FROM: Record<string, { href: string; label: string }> = {
  policies: { href: '/admin/policies', label: 'Back to Policy lookup' },
  'card-edits': { href: '/admin/card-edits', label: 'Back to Card edit requests' },
  agents: { href: '/admin/agent-stats', label: 'Back to Agent stats' },
}
const REPORTS = { href: '/admin/reports', label: 'Back to Reports' }

/** A Super Admin's view of one lead: everything recorded on it, and everything that happened. */
export function LeadDetailScreen() {
  const params = useSearchParams()
  const leadId = params.get('id') ?? ''
  const back = BACK_FROM[params.get('from') ?? ''] ?? REPORTS
  // View Only reads the whole record, full card numbers included (each look is logged),
  // but edits nothing.
  const { user } = useCurrentUser()
  const readOnly = Boolean(user && isReadOnly(user.roles))
  const [load, setLoad] = useState<LoadState>({ status: 'loading' })
  const [editing, setEditing] = useState<'lead' | Cart | null>(null)
  const [saves, setSaves] = useState(0)

  // Adjusting state during render, not in an effect, when another lead is opened.
  const [shown, setShown] = useState(leadId)
  if (shown !== leadId) {
    setShown(leadId)
    setLoad({ status: 'loading' })
    setEditing(null)
  }

  useEffect(() => {
    let cancelled = false

    waitForMocking()
      .then(() => withSession((token) => fetchLeadHistory(leadId, token)))
      .then((history) => {
        if (!cancelled) setLoad({ status: 'ready', history })
      })
      .catch((err) => {
        if (!cancelled) setLoad({ status: 'error', message: messageFor(err) })
      })

    return () => {
      cancelled = true
    }
  }, [leadId, saves])

  const close = () => setEditing(null)
  // The page stays up while the lead is read again.
  const saved = () => {
    setEditing(null)
    setSaves((count) => count + 1)
  }

  return (
    <PageShell
      title={
        <Link href={back.href} className="group inline-flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border-hairline border-slate bg-white text-ink group-hover:bg-shop-floor">
            <ArrowLeft className="h-4 w-4" strokeWidth={2} aria-hidden />
          </span>
          {back.label}
        </Link>
      }
    >
      {load.status === 'loading' && (
        <p className="rounded-xl border-hairline border-slate bg-white px-4 py-10 text-center text-sm text-slate">
          Loading this lead…
        </p>
      )}
      {load.status === 'error' && <Alert>{load.message}</Alert>}
      {load.status === 'ready' && (
        <>
          <LeadRecord
            history={load.history}
            revealable
            onEditLead={readOnly ? undefined : () => setEditing('lead')}
            onEditPolicy={readOnly ? undefined : setEditing}
          />
          {editing === 'lead' && (
            <LeadDetailsDialog history={load.history} onClose={close} onSaved={saved} />
          )}
          {editing && editing !== 'lead' && (
            <PolicyNumberDialog
              cart={editing}
              onACall={Boolean(load.history.status.with_closer)}
              onClose={close}
              onSaved={saved}
            />
          )}
        </>
      )}
    </PageShell>
  )
}
