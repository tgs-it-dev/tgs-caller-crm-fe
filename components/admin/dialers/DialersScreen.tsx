'use client'

import { useCallback, useEffect, useState } from 'react'
import { AgentsPanel } from '@/components/admin/dialers/AgentsPanel'
import { DialerDialog } from '@/components/admin/dialers/DialerDialog'
import { TroubleText } from '@/components/admin/dialers/parts'
import { UnlinkedPanel } from '@/components/admin/dialers/UnlinkedPanel'
import { Notice } from '@/components/admin/vicidial/parts'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { PageShell } from '@/components/ui/PageShell'
import { isReadOnly } from '@/lib/auth'
import {
  dialerRefusal,
  listDialers,
  listUnlinked,
  testDialer,
  type AgentFilters,
  type DialerItem,
  type DialerList,
  type UnlinkedId,
} from '@/lib/dialers'
import { formatInstant } from '@/lib/format'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'
import { listTeams, type Team } from '@/lib/teams'
import { listUsers, type User } from '@/lib/users'

const CONNECTION: Record<DialerItem['connection'], { tone: 'teal' | 'red' | 'amber' | 'neutral'; label: string }> = {
  ok: { tone: 'teal', label: 'Connected' },
  failing: { tone: 'red', label: 'Not connected' },
  pending: { tone: 'amber', label: 'Waiting for its first sync' },
  off: { tone: 'neutral', label: 'Off' },
}

// While a dialer is not connected yet, how often the page looks again. It asks
// our own server, never the dialer.
const LOOK_AGAIN_MS = 15 * 1000
const isWaiting = ({ connection }: DialerItem) => connection === 'failing' || connection === 'pending'

const EVERYONE: AgentFilters = { dialerId: '', teamId: '', linked: '', search: '', offset: 0 }

/** The client's dialers, and whose dialer user ID is whose. Set up by a Super Admin; View Only reads it. */
export function DialersScreen() {
  const { user } = useCurrentUser()
  const readOnly = Boolean(user && isReadOnly(user.roles))
  const [dialers, setDialers] = useState<DialerList | null>(null)
  const [unlinked, setUnlinked] = useState<UnlinkedId[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [failed, setFailed] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [filters, setFilters] = useState<AgentFilters>(EVERYONE)
  // The dialer being edited, null to add one, or undefined with no dialog open.
  const [editing, setEditing] = useState<DialerItem | null | undefined>(undefined)
  const refresh = useCallback(() => setReload((n) => n + 1), [])

  useEffect(() => {
    let cancelled = false
    waitForMocking()
      .then(() =>
        withSession((token) =>
          Promise.all([listDialers(token), listUnlinked(token), listUsers(token), listTeams(token)])
        )
      )
      .then(([dialerList, ids, userList, teamList]) => {
        if (cancelled) return
        setDialers(dialerList)
        setUnlinked(ids)
        setUsers([...userList.items].sort((a, b) => a.name.localeCompare(b.name)))
        setTeams([...teamList.items].sort((a, b) => a.name.localeCompare(b.name)))
        setFailed(null)
      })
      .catch((err) => {
        if (!cancelled) setFailed(dialerRefusal(err))
      })
    return () => {
      cancelled = true
    }
  }, [reload])

  const waiting = dialers?.items.some(isWaiting) ?? false
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => {
      if (document.hidden) return
      withSession(listDialers)
        .then((list) => {
          setDialers(list)
          // What it brought in changes the rest of the page too.
          if (!list.items.some(isWaiting)) refresh()
        })
        .catch(() => {})
    }, LOOK_AGAIN_MS)
    return () => clearInterval(timer)
  }, [refresh, waiting])

  const showAgentsOf = (dialer: DialerItem) => {
    setFilters({ ...EVERYONE, dialerId: dialer.id })
    document.getElementById('dialer-agents')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <PageShell
      title="Dialers"
      actions={
        readOnly ? undefined : (
          <div className="w-[130px]">
            <Button size="small" onClick={() => setEditing(null)} disabled={!dialers}>
              Add dialer
            </Button>
          </div>
        )
      }
    >
      <div className="space-y-5">
        {failed && (
          <Notice tone="error" title="Could not load the dialers.">
            {failed}
          </Notice>
        )}
        {!dialers && !failed && (
          <p className="rounded-xl border-hairline border-slate bg-white px-4 py-10 text-center text-sm text-slate">
            Loading dialers…
          </p>
        )}
        {dialers && (
          <>
            <DataTable
              title="Dialers"
              ariaLabel="The dialers"
              rows={dialers.items}
              getRowId={(dialer) => dialer.id}
              emptyMessage={
                readOnly ? 'No dialers yet.' : 'No dialers yet. Add the first one to bring its calls in.'
              }
              paginate={false}
              minWidth="max-content"
              columns={[
                {
                  id: 'name',
                  header: 'Dialer',
                  render: (dialer) => (
                    <span className="inline-flex flex-col">
                      <span>{dialer.name}</span>
                      <span className="text-xs text-slate">{dialer.base_url}</span>
                    </span>
                  ),
                },
                {
                  id: 'connection',
                  header: 'Connection',
                  render: ({ connection }) => (
                    <Badge tone={CONNECTION[connection].tone}>{CONNECTION[connection].label}</Badge>
                  ),
                },
                {
                  id: 'synced',
                  header: 'Last sync',
                  render: ({ last_synced_at }) => (last_synced_at ? formatInstant(last_synced_at) : '-'),
                },
                {
                  id: 'agents',
                  header: 'Agents linked',
                  render: (dialer) => (
                    <button
                      type="button"
                      onClick={() => showAgentsOf(dialer)}
                      className="font-semibold tabular-nums text-ink underline"
                    >
                      {dialer.agents_linked} of {dialer.agents_seen}
                    </button>
                  ),
                },
                ...(readOnly
                  ? []
                  : [
                      {
                        id: 'edit',
                        header: '',
                        align: 'right' as const,
                        render: (dialer: DialerItem) => (
                          <button
                            type="button"
                            aria-label={`Edit ${dialer.name}`}
                            onClick={() => setEditing(dialer)}
                            className="font-semibold text-ink underline"
                          >
                            Edit
                          </button>
                        ),
                      },
                    ]),
              ]}
            />

            {dialers.items
              .filter(({ connection }) => connection === 'failing')
              .map((dialer) => (
                <FailingDialer
                  key={dialer.id}
                  dialer={dialer}
                  serverIp={dialers.server_ip}
                  readOnly={readOnly}
                />
              ))}

            {dialers.items
              .filter(({ connection }) => connection === 'pending')
              .map((dialer) => (
                <Notice key={dialer.id} tone="info" title={`${dialer.name} is waiting for its first sync.`}>
                  Its calls from today come in within 20 minutes. To bring in earlier days, use Sync now on
                  VICIdial stats.
                </Notice>
              ))}

            {unlinked.length > 0 && (
              <UnlinkedPanel ids={unlinked} users={users} onChanged={refresh} readOnly={readOnly} />
            )}

            <AgentsPanel
              dialers={dialers.items}
              teams={teams}
              users={users}
              filters={filters}
              reload={reload}
              onFilters={setFilters}
              onSaved={refresh}
              readOnly={readOnly}
            />
          </>
        )}
      </div>

      {!readOnly && editing !== undefined && dialers && (
        <DialerDialog
          dialer={editing}
          serverIp={dialers.server_ip}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined)
            refresh()
          }}
        />
      )}
    </PageShell>
  )
}

/**
 * A dialer whose last sync failed: what is wrong, what to do, and a way to see if it worked.
 * Testing sends the dialer's details to the API, so View Only only reads what is wrong.
 */
function FailingDialer({
  dialer,
  serverIp,
  readOnly,
}: {
  dialer: DialerItem
  serverIp: string | null
  readOnly: boolean
}) {
  const [busy, setBusy] = useState(false)
  // The last test here, and why it failed; until there is one, the last sync's reason stands.
  const [tested, setTested] = useState<{ ok: boolean; code: string | null } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function test() {
    setBusy(true)
    setProblem(null)
    try {
      const body = { base_url: dialer.base_url, api_user: dialer.api_user, dialer_id: dialer.id }
      const result = await withSession((token) => testDialer(body, token))
      setTested({ ok: result.ok, code: result.error_code })
    } catch (err) {
      setProblem(dialerRefusal(err))
    } finally {
      setBusy(false)
    }
  }

  if (tested?.ok && dialer.error_code?.startsWith('dialers.')) {
    // We could open the password just now, so the process that syncs has another key, or none.
    return (
      <Notice tone="error" title={`${dialer.name} answers, but the sync service can not open its password.`}>
        Whoever runs our server needs to restart the sync service, so that it has the same encryption key.
      </Notice>
    )
  }
  if (tested?.ok) {
    return (
      <Notice tone="info" title={`${dialer.name} answers again.`}>
        Its calls from today come in with the next sync, within 20 minutes, and this page updates by
        itself. Days it missed while down, other than the last two, need Sync now on VICIdial stats.
      </Notice>
    )
  }
  return (
    <Notice tone="error" title={`${dialer.name} is not connected.`}>
      <TroubleText code={tested?.code ?? dialer.error_code} serverIp={serverIp} />
      {!readOnly && (
        <p className="mt-2 flex items-center gap-3">
          <button
            type="button"
            onClick={() => void test()}
            disabled={busy}
            className="font-semibold text-ink underline disabled:text-slate"
          >
            {busy ? 'Testing…' : 'Test again'}
          </button>
          {tested && !busy && <span>Still not working.</span>}
        </p>
      )}
      {problem && <p className="mt-1">{problem}</p>}
    </Notice>
  )
}
