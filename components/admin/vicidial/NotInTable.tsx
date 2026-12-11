'use client'

import Link from 'next/link'
import type { UnlinkedCalls } from '@/lib/vicidialStats'

const NAMED = 3

const calls = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'call' : 'calls'}`

/**
 * What the tiles count and the table doesn't, so the two can be added up: calls
 * no agent took, and calls by dialer users who are nobody in the CRM.
 */
export function NotInTable({
  noAgent = 0,
  dropped = 0,
  unlinked,
  severalDialers,
  canLink,
}: {
  noAgent?: number
  /** Those of them where the customer answered. */
  dropped?: number
  unlinked: UnlinkedCalls | null
  severalDialers: boolean
  /** May link them, on the Dialers page. */
  canLink: boolean
}) {
  const all = noAgent + (unlinked?.calls ?? 0)
  if (all === 0) return null

  const ids = unlinked?.ids ?? []
  const byIds = ids.reduce((sum, id) => sum + id.calls, 0)
  const ignored = (unlinked?.calls ?? 0) - byIds
  const names = ids
    .slice(0, NAMED)
    .map((id) => {
      const where = severalDialers ? ` on ${id.dialer_name}` : ''
      return ids.length === 1
        ? `dialer user ${id.vicidial_user_id}${where}`
        : `${id.vicidial_user_id}${where} (${id.calls.toLocaleString()})`
    })
    .join(', ')

  return (
    <section className="rounded-xl border-hairline border-slate bg-white px-6 py-4">
      <h2 className="text-sm font-semibold text-ink">
        {calls(all)} {all === 1 ? 'is' : 'are'} not in this table
      </h2>
      <ul className="mt-1 space-y-1 text-sm leading-[150%] text-body-text">
        {noAgent > 0 && (
          <li>
            {calls(noAgent)} never reached an agent.
            {dropped > 0 && ` On ${dropped.toLocaleString()} of them the customer answered, but no agent was free.`}
          </li>
        )}
        {ids.length > 0 && (
          <li>
            {ids.length === 1
              ? `${calls(byIds)} by ${names}, who is linked to nobody. `
              : `${calls(byIds)} by ${ids.length} dialer users linked to nobody: ${names}${
                  ids.length > NAMED ? ` and ${ids.length - NAMED} more` : ''
                }. `}
            {canLink && (
              <Link href="/admin/dialers" className="font-semibold text-ink underline">
                Link {ids.length === 1 ? 'them' : 'these'}
              </Link>
            )}
          </li>
        )}
        {ignored > 0 && <li>{calls(ignored)} by dialer users who were set to be ignored.</li>}
      </ul>
    </section>
  )
}
