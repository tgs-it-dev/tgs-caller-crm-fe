'use client'

import type { ReactNode } from 'react'
import MuiAlert from '@mui/material/Alert'
import { Badge } from '@/components/ui/Badge'
import { formatPercent } from '@/lib/format'
import { agentLabel, type DialerAgent } from '@/lib/vicidialStats'

/** A rate as the API sent it, without a ".0" to read past: "72.2%", "100%". */
export const percent = (rate: number | null) => formatPercent(rate).replace('.0%', '%')

/** The agent, with their team and what a reader needs to know about the row. */
export function AgentCell({
  agent,
  partial,
  dialer,
  name,
}: {
  agent: DialerAgent
  /** Some of this row's days are not all in. */
  partial: boolean
  /** Which dialer, where there is more than one. */
  dialer: string | null
  /** The name as something to click, where there is more to see. */
  name?: ReactNode
}) {
  const under = [agent.team_name, dialer].filter(Boolean).join(', ')
  return (
    <span className="inline-flex flex-col">
      <span className="inline-flex items-center gap-2 whitespace-nowrap">
        {name ?? agentLabel(agent)}
        {agent.active === false && <Badge>Inactive</Badge>}
        {partial && <Badge tone="amber">Partial</Badge>}
      </span>
      {under && <span className="text-xs text-slate">{under}</span>}
    </span>
  )
}

/** A count and its rate: "13 (72.2%)". A rate with nothing to divide by is left out. */
export function CountAndRate({ count, rate }: { count: number; rate: number | null }) {
  return (
    <span className="whitespace-nowrap tabular-nums">
      {count.toLocaleString()}
      {rate !== null && <span className="text-slate"> ({percent(rate)})</span>}
    </span>
  )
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
