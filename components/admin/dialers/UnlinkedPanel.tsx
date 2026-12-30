'use client'

import { useState } from 'react'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { Select } from '@/components/ui/Select'
import { dialerRefusal, ignoreId, saveLinks, type UnlinkedId } from '@/lib/dialers'
import { formatDay } from '@/lib/format'
import { withSession } from '@/lib/session'
import type { User } from '@/lib/users'

const keyOf = (id: UnlinkedId) => `${id.dialer_id}:${id.vicidial_user_id}`

/** Dialer users taking calls that nobody in the CRM is credited with. */
export function UnlinkedPanel({
  ids,
  users,
  onChanged,
  readOnly = false,
}: {
  ids: UnlinkedId[]
  users: User[]
  onChanged: () => void
  /** View Only sees them, with no way to link or ignore one. */
  readOnly?: boolean
}) {
  const [chosen, setChosen] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // Somebody who has an ID already is changed in the list below, which asks why.
  const free = users.filter((user) => user.active && !user.dialer_link)

  async function act(id: UnlinkedId, what: (token: string) => Promise<unknown>) {
    setBusy(keyOf(id))
    setProblem(null)
    try {
      await withSession(what)
      onChanged()
    } catch (err) {
      setProblem(dialerRefusal(err))
    } finally {
      setBusy(null)
    }
  }

  return (
    <DataTable
      title={
        ids.length === 1
          ? 'One dialer user is making calls but belongs to nobody'
          : `${ids.length} dialer users are making calls but belong to nobody`
      }
      ariaLabel="Dialer users who belong to nobody"
      toolbar={
        <div className="space-y-3">
          <p className="text-sm leading-[140%] text-slate">
            {readOnly
              ? 'Their calls count for nobody until a Super Admin links each one to a person.'
              : 'Choose whose each one is, and their calls count for that person. Ignore one that is nobody here.'}
          </p>
          {problem && <Alert>{problem}</Alert>}
        </div>
      }
      rows={ids}
      getRowId={keyOf}
      pageSize={5}
      minWidth="max-content"
      emptyMessage=""
      columns={[
        { id: 'id', header: 'Dialer user ID', render: (row) => row.vicidial_user_id },
        { id: 'dialer', header: 'Dialer', render: (row) => row.dialer_name },
        {
          id: 'calls',
          header: 'Calls',
          align: 'right',
          render: (row) => <span className="tabular-nums">{row.calls.toLocaleString()}</span>,
        },
        {
          id: 'last',
          header: 'Last call',
          render: (row) => (row.last_active ? formatDay(row.last_active) : '-'),
        },
        ...(readOnly ? [] : [whoseColumn()]),
      ]}
    />
  )

  function whoseColumn() {
    return {
      id: 'whose',
      header: 'Whose is it?',
      render: (row: UnlinkedId) => (
        <div className="flex items-center gap-3">
          <div className="w-[190px]">
            <Select
              size="small"
              aria-label={`Whose is ${row.vicidial_user_id} on ${row.dialer_name}?`}
              value={chosen[keyOf(row)] ?? ''}
              onChange={(event) => setChosen((held) => ({ ...held, [keyOf(row)]: event.target.value }))}
            >
              <option value="">Choose a person</option>
              {free.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="w-[80px]">
            <Button
              size="small"
              disabled={!chosen[keyOf(row)] || busy !== null}
              onClick={() =>
                void act(row, (token) =>
                  saveLinks(
                    [
                      {
                        user_id: chosen[keyOf(row)],
                        dialer_id: row.dialer_id,
                        vicidial_user_id: row.vicidial_user_id,
                      },
                    ],
                    token
                  )
                )
              }
            >
              Link
            </Button>
          </div>
          <button
            type="button"
            disabled={busy !== null}
            aria-label={`Ignore ${row.vicidial_user_id} on ${row.dialer_name}`}
            onClick={() => void act(row, (token) => ignoreId(row.dialer_id, row.vicidial_user_id, token))}
            className="text-sm font-semibold text-ink underline disabled:text-slate"
          >
            Ignore
          </button>
        </div>
      ),
    }
  }
}
