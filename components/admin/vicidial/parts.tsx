'use client'

import type { ReactNode } from 'react'
import MuiAlert from '@mui/material/Alert'
import { Badge } from '@/components/ui/Badge'
import { formatPercent } from '@/lib/format'
import { agentLabel, codeLabel, statusName, type DialerAgent } from '@/lib/vicidialStats'

/** The agent, with what a reader needs to know about the row beside the name. */
export function AgentCell({
  agent,
  partial,
  dialer,
}: {
  agent: DialerAgent
  partial: boolean
  /** Which dialer, where there is more than one. */
  dialer: string | null
}) {
  const unmapped = agent.user_id === null && agent.vicidial_user_id !== ''
  return (
    <span className="inline-flex flex-col whitespace-nowrap">
      <span className="inline-flex items-center gap-2">
        {agentLabel(agent)}
        {agent.active === false && <Badge>Inactive</Badge>}
        {unmapped && <Badge tone="amber">Unmapped</Badge>}
        {partial && <Badge tone="amber">Partial</Badge>}
      </span>
      {dialer && <span className="text-xs text-slate">{dialer}</span>}
    </span>
  )
}

/** A status code as a column heading, with what it means on hover when it's one of VICIdial's own. */
export function StatusHeading({ code }: { code: string }) {
  const name = statusName(code)
  if (!name) return <>{codeLabel(code)}</>
  return (
    <abbr title={name} className="cursor-help">
      {code}
    </abbr>
  )
}

/** A rate exactly as the API sent it; null reads "n/a", never 0%. */
export function Rate({ value }: { value: number | null }) {
  if (value === null) {
    return (
      <span className="tabular-nums text-slate">
        {formatPercent(null)}
        <span className="sr-only"> (no calls to divide by)</span>
      </span>
    )
  }
  return <span className="tabular-nums">{formatPercent(value)}</span>
}

/**
 * A state that is not a figure: not set up, failed, incomplete. `role="alert"`
 * where it reports a failure, so a screen reader hears it.
 */
export function Notice({
  tone,
  title,
  children,
}: {
  tone: 'error' | 'warning' | 'info'
  title: string
  children?: ReactNode
}) {
  return (
    <MuiAlert severity={tone} variant="outlined" role={tone === 'info' ? 'status' : 'alert'}>
      <p className="font-semibold">{title}</p>
      {children && <div className="mt-1 text-sm leading-[150%]">{children}</div>}
    </MuiAlert>
  )
}

/** One labelled bar, drawn to the API's rate: a picture of a figure, never a new one. */
export function RateBar({
  label,
  rate,
  detail,
}: {
  label: string
  rate: number | null
  detail: string
}) {
  const width = rate === null ? 0 : Math.min(Math.max(rate, 0), 1) * 100
  return (
    <li className="grid grid-cols-[minmax(0,10rem)_minmax(0,1fr)_auto] items-center gap-3 py-1.5">
      <span className="truncate text-sm text-ink">{label}</span>
      <span aria-hidden className="h-2 overflow-hidden rounded-full bg-light-grey">
        <span className="block h-full rounded-full bg-navy" style={{ width: `${width}%` }} />
      </span>
      <span className="whitespace-nowrap text-right text-sm tabular-nums text-body-text">
        <Rate value={rate} /> <span className="text-slate">{detail}</span>
      </span>
    </li>
  )
}
