'use client'

import { useState } from 'react'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import { Check, Copy } from 'lucide-react'
import { Input } from '@/components/ui/Input'
import { RADIO_CONTROL_SX, RADIO_ROW_SX } from '@/components/ui/radio'
import { dialerTrouble, type KnownId, type LinkAnswer } from '@/lib/dialers'
import { DIALER_CODE, dialerToday } from '@/lib/vicidialStats'

/** A dialer's IDs as suggestions for an `Input list={id}`, which still takes any other. */
export function IdSuggestions({ id, ids }: { id: string; ids: readonly KnownId[] }) {
  return (
    <datalist id={id}>
      {ids
        .filter((known) => !known.user_id && !known.ignored)
        .map((known) => (
          <option key={known.vicidial_user_id} value={known.vicidial_user_id}>
            {`${known.calls.toLocaleString()} ${known.calls === 1 ? 'call' : 'calls'}, nobody's yet`}
          </option>
        ))}
    </datalist>
  )
}

/** What is wrong with a dialer and an ID chosen together, or null. Both blank is fine: no link. */
export function linkProblem(dialerId: string, vicidialUserId: string): string | null {
  const id = vicidialUserId.trim()
  if (!dialerId && !id) return null
  if (!dialerId) return 'Choose the dialer.'
  if (!id) return 'Enter the dialer user ID.'
  return DIALER_CODE.test(id) ? null : 'Use up to 20 letters, numbers, dashes or underscores.'
}

/** What went wrong with a dialer and what to do, with our address to allow when it is the firewall. */
export function TroubleText({ code, serverIp }: { code: string | null; serverIp: string | null }) {
  const { problem, fix, firewall } = dialerTrouble(code)
  const [copied, setCopied] = useState(false)
  return (
    <div className="space-y-1 text-sm leading-[150%]">
      <p>
        {problem} {fix}
      </p>
      {firewall &&
        (serverIp ? (
          <p className="flex items-center gap-2">
            <code className="rounded bg-light-grey px-2 py-0.5 text-ink">{serverIp}</code>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(serverIp).then(() => setCopied(true))
              }}
              className="inline-flex items-center gap-1 font-semibold text-ink underline"
            >
              {copied ? <Check aria-hidden className="h-4 w-4" /> : <Copy aria-hidden className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </p>
        ) : (
          <p>Whoever runs our server can tell you its address.</p>
        ))}
    </div>
  )
}

export type DraftAnswer = { reason: LinkAnswer['reason'] | null; movedOn: string }

export const noAnswer = (): DraftAnswer => ({ reason: null, movedOn: dialerToday() })

/** The answer, once there is a whole one. */
export function answered({ reason, movedOn }: DraftAnswer): LinkAnswer | null {
  if (!reason) return null
  if (reason === 'moved' && (!movedOn || movedOn > dialerToday())) return null
  return { reason, movedOn }
}

/** Why an ID is changing, which decides who keeps the calls made on the old one. */
export function ReasonFields({
  value,
  onChange,
}: {
  value: DraftAnswer
  onChange: (next: DraftAnswer) => void
}) {
  return (
    <RadioGroup
      aria-label="Why is it changing?"
      value={value.reason ?? ''}
      onChange={(event) => onChange({ ...value, reason: event.target.value as LinkAnswer['reason'] })}
      sx={{ gap: 1.5 }}
    >
      <FormControlLabel
        value="moved"
        sx={RADIO_ROW_SX}
        control={<Radio sx={RADIO_CONTROL_SX} />}
        label="They moved. Calls before the move stay on the old ID, in their name."
      />
      {value.reason === 'moved' && (
        <div className="w-[220px] pl-7 pt-1">
          <Input
            label="First day on the new one"
            type="date"
            size="small"
            max={dialerToday()}
            value={value.movedOn}
            onChange={(event) => onChange({ ...value, movedOn: event.target.value })}
          />
        </div>
      )}
      <FormControlLabel
        value="correction"
        sx={RADIO_ROW_SX}
        control={<Radio sx={RADIO_CONTROL_SX} />}
        label="The old ID was wrong. Its calls were never theirs."
      />
    </RadioGroup>
  )
}
