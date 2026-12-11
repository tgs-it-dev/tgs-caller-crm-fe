'use client'

import { useEffect, useState } from 'react'
import { DialerIdBox } from '@/components/admin/dialers/DialerIdBox'
import { ReasonFields, answered, linkProblem, noAnswer } from '@/components/admin/dialers/parts'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { answerFields, listDialers, listKnownIds, type DialerLink, type KnownId } from '@/lib/dialers'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'
import type { UserPatch } from '@/lib/users'
import { dialerToday } from '@/lib/vicidialStats'

/** One person's dialer and their ID on it, as a form holds it until it is saved. */
export function useDialerLink(link: DialerLink | null, enabled: boolean) {
  const [dialers, setDialers] = useState<{ id: string; name: string }[]>(
    link ? [{ id: link.dialer_id, name: link.dialer_name }] : []
  )
  const [known, setKnown] = useState<{ dialerId: string; ids: KnownId[] } | null>(null)
  const [dialerId, setDialerId] = useState(link?.dialer_id ?? '')
  const [vicidialUserId, setVicidialUserId] = useState(link?.vicidial_user_id ?? '')
  const [startsOn, setStartsOn] = useState('')
  const [answer, setAnswer] = useState(noAnswer)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    waitForMocking()
      .then(() => withSession(listDialers))
      .then(({ items }) => {
        if (!cancelled) setDialers(items)
      })
      // Without the list, the one they are on still shows and the rest of the form works.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [enabled])

  useEffect(() => {
    if (!enabled || !dialerId) return
    let cancelled = false
    withSession((token) => listKnownIds(dialerId, token))
      .then((ids) => {
        if (!cancelled) setKnown({ dialerId, ids })
      })
      // Suggestions only: any ID can still be typed.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [dialerId, enabled])

  const changed =
    enabled &&
    (dialerId !== (link?.dialer_id ?? '') || vicidialUserId.trim() !== (link?.vicidial_user_id ?? ''))
  const replaced = changed && link !== null && dialerId !== ''

  function problem(): string | null {
    if (!changed) return null
    const wrong = linkProblem(dialerId, vicidialUserId)
    if (wrong) return wrong
    if (replaced && !answered(answer)) return 'Say why their dialer user ID is changing.'
    return !link && startsOn > dialerToday() ? "The date can't be after today." : null
  }

  return {
    dialers,
    ids: known?.dialerId === dialerId ? known.ids : [],
    /** Whether an ID is somebody else's: one with a user, unless it is the one they have now. */
    taken: (id: string) =>
      !(dialerId === link?.dialer_id && id === link.vicidial_user_id) &&
      Boolean(known?.ids.find((each) => each.vicidial_user_id === id)?.user_id),
    dialerId,
    vicidialUserId,
    startsOn,
    answer,
    replaced,
    first: changed && link === null && dialerId !== '',
    setDialerId: (id: string) => {
      setDialerId(id)
      if (!id) setVicidialUserId('')
    },
    setVicidialUserId,
    setStartsOn,
    setAnswer,
    problem,
    /** What to send, or undefined to leave it as it is. */
    change(): UserPatch['dialer_link'] {
      if (!changed) return undefined
      if (!dialerId) return { dialer_id: null, vicidial_user_id: null }
      return {
        dialer_id: dialerId,
        vicidial_user_id: vicidialUserId.trim(),
        ...(replaced ? answerFields(answered(answer)) : startsOn ? { starts_on: startsOn } : {}),
      }
    },
  }
}

export function DialerLinkFields({
  link,
  problem,
}: {
  link: ReturnType<typeof useDialerLink>
  problem?: string
}) {
  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-ink">Dialer (optional)</legend>
      <div className="grid grid-cols-2 gap-3">
        <Select
          label="Dialer"
          value={link.dialerId}
          onChange={(event) => link.setDialerId(event.target.value)}
        >
          <option value="">No dialer</option>
          {link.dialers.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </Select>
        <DialerIdBox
          label="Dialer user ID"
          ids={link.ids}
          takenBy={(id) => (link.taken(id) ? 'somebody else' : null)}
          value={link.vicidialUserId}
          onChange={link.setVicidialUserId}
          disabled={!link.dialerId}
          error={Boolean(problem)}
        />
      </div>
      <p
        role={problem ? 'alert' : undefined}
        className={`text-xs leading-[150%] ${problem ? 'text-status-red' : 'text-slate'}`}
      >
        {problem ?? 'Their user on VICIdial, such as 1001, so their calls count for them here.'}
      </p>
      {link.first && (
        <Input
          label="Count calls from (optional)"
          type="date"
          max={dialerToday()}
          value={link.startsOn}
          onChange={(event) => link.setStartsOn(event.target.value)}
          helperText="Leave it blank to count every call on this ID."
        />
      )}
      {link.replaced && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-ink">Why is it changing?</p>
          <ReasonFields value={link.answer} onChange={link.setAnswer} />
        </div>
      )}
    </fieldset>
  )
}
