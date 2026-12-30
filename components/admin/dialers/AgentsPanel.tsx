'use client'

import { useEffect, useMemo, useState } from 'react'
import { DialerIdBox } from '@/components/admin/dialers/DialerIdBox'
import { ReasonFields, answered, linkProblem, noAnswer } from '@/components/admin/dialers/parts'
import { UploadListDialog } from '@/components/admin/dialers/UploadListDialog'
import { Alert } from '@/components/ui/Alert'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { DataTable } from '@/components/ui/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import {
  AGENTS_PAGE,
  answerFields,
  dialerRefusal,
  downloadLinkFile,
  listAgents,
  listKnownIds,
  saveLinks,
  type AgentFilters,
  type DialerItem,
  type KnownId,
  type LinkedAgent,
} from '@/lib/dialers'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'
import type { Team } from '@/lib/teams'
import type { User } from '@/lib/users'

const SEARCH_WAITS_MS = 300
const LEAVING = 'You have changes that are not saved. Leave without saving them?'

/** Somebody's link as it will be saved, held until Save whatever page or filter is showing. */
type Draft = { agent: LinkedAgent; dialerId: string; vicidialUserId: string }

const saved = (agent: LinkedAgent): Draft => ({
  agent,
  dialerId: agent.link?.dialer_id ?? '',
  vicidialUserId: agent.link?.vicidial_user_id ?? '',
})

const differs = ({ agent, dialerId, vicidialUserId }: Draft) =>
  dialerId !== (agent.link?.dialer_id ?? '') || vicidialUserId.trim() !== (agent.link?.vicidial_user_id ?? '')

/** Everyone who could be on a dialer, each with the one they are on and their ID there. */
export function AgentsPanel({
  dialers,
  teams,
  users,
  filters,
  reload,
  onFilters,
  onSaved,
  readOnly = false,
}: {
  dialers: DialerItem[]
  teams: Team[]
  /** Everyone, to name who has an ID. */
  users: User[]
  filters: AgentFilters
  /** Changes when something else on the page changed a link. */
  reload: number
  onFilters: (next: AgentFilters) => void
  onSaved: () => void
  /** View Only reads who has which ID, and downloads the list, but changes none. */
  readOnly?: boolean
}) {
  const [list, setList] = useState<{ items: LinkedAgent[]; total: number } | null>(null)
  const [loadFailed, setLoadFailed] = useState<string | null>(null)
  const [known, setKnown] = useState<Record<string, KnownId[]>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [search, setSearch] = useState(filters.search)
  // The search changed from outside, as the dialers' "8 of 10" clears it.
  const [searchedFor, setSearchedFor] = useState(filters.search)
  if (searchedFor !== filters.search) {
    setSearchedFor(filters.search)
    setSearch(filters.search)
  }
  const [asking, setAsking] = useState(false)
  const [answer, setAnswer] = useState(noAnswer)
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState<'save' | 'download' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    waitForMocking()
      .then(() => withSession((token) => listAgents(filters, token, controller.signal)))
      .then((page) => {
        setList(page)
        setLoadFailed(null)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setLoadFailed(dialerRefusal(err))
      })
    return () => controller.abort()
  }, [filters, reload])

  const dialerIds = useMemo(() => dialers.map(({ id }) => id).join(','), [dialers])
  useEffect(() => {
    let cancelled = false
    for (const id of dialerIds.split(',').filter(Boolean)) {
      withSession((token) => listKnownIds(id, token))
        .then((ids) => {
          if (!cancelled) setKnown((held) => ({ ...held, [id]: ids }))
        })
        // Suggestions only: any ID can still be typed.
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [dialerIds, reload])

  useEffect(() => {
    if (search === filters.search) return
    const timer = setTimeout(() => onFilters({ ...filters, search, offset: 0 }), SEARCH_WAITS_MS)
    return () => clearTimeout(timer)
  }, [filters, onFilters, search])

  const pending = Object.values(drafts)
  const count = pending.length
  useEffect(() => {
    if (count === 0) return
    const onUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    // The app's own links change the page without unloading it.
    const onClick = (event: MouseEvent) => {
      // Not a file being saved, which is a click on a link too.
      const link = (event.target as Element | null)?.closest?.('a[href]:not([download])')
      if (!link || window.confirm(LEAVING)) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [count])

  const draftOf = (agent: LinkedAgent) => drafts[agent.user_id] ?? saved(agent)

  function change(agent: LinkedAgent, next: Partial<Draft>) {
    setProblem(null)
    const draft = { ...draftOf(agent), ...next }
    setDrafts((held) => {
      const { [agent.user_id]: _, ...rest } = held
      return differs(draft) ? { ...rest, [agent.user_id]: draft } : rest
    })
  }

  /** Who else has an ID, as it will be once the changes here are saved. */
  function takenBy(self: string, dialerId: string, id: string): string | null {
    const chosen = pending.find(
      (draft) =>
        draft.agent.user_id !== self && draft.dialerId === dialerId && draft.vicidialUserId.trim() === id
    )
    if (chosen) return chosen.agent.name
    const holder = known[dialerId]?.find((each) => each.vicidial_user_id === id)?.user_id
    // Anybody with a change of their own here was looked at above.
    if (!holder || holder === self || drafts[holder]) return null
    return users.find((user) => user.id === holder)?.name ?? 'somebody else'
  }

  // An ID somebody already has, replaced by another: the figures depend on why.
  const replaced = pending.filter(({ agent, dialerId }) => agent.link && dialerId)
  const wrong = pending.filter(({ dialerId, vicidialUserId }) => linkProblem(dialerId, vicidialUserId))

  async function save() {
    setBusy('save')
    setProblem(null)
    const why = answerFields(answered(answer))
    try {
      await withSession((token) =>
        saveLinks(
          pending.map(({ agent, dialerId, vicidialUserId }) => ({
            user_id: agent.user_id,
            dialer_id: dialerId || null,
            vicidial_user_id: dialerId ? vicidialUserId.trim() : null,
            ...(agent.link && dialerId ? why : {}),
          })),
          token
        )
      )
      setDrafts({})
      onSaved()
    } catch (err) {
      setProblem(dialerRefusal(err))
    } finally {
      setAsking(false)
      setBusy(null)
    }
  }

  function startSave() {
    if (wrong.length > 0) {
      const [first] = wrong
      setProblem(`${first.agent.name}: ${linkProblem(first.dialerId, first.vicidialUserId)}`)
    } else if (replaced.length > 0) {
      setAnswer(noAnswer())
      setAsking(true)
    } else void save()
  }

  async function download() {
    setBusy('download')
    setProblem(null)
    try {
      await withSession(downloadLinkFile)
    } catch (err) {
      setProblem(dialerRefusal(err))
    } finally {
      setBusy(null)
    }
  }

  const narrow = (next: Partial<AgentFilters>) => onFilters({ ...filters, ...next, offset: 0 })

  return (
    <section id="dialer-agents" className="scroll-mt-5 space-y-3">
      <DataTable
        title="Agents"
        ariaLabel="Each person's dialer and dialer user ID"
        actions={
          <div className="flex gap-3">
            <div className="w-[130px]">
              <Button
                size="small"
                variant="secondary"
                onClick={() => void download()}
                isLoading={busy === 'download'}
                loadingText="Preparing…"
              >
                Download list
              </Button>
            </div>
            {!readOnly && (
              <div className="w-[130px]">
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => setUploading(true)}
                  disabled={count > 0}
                  title={count > 0 ? 'Save or discard your changes first.' : undefined}
                >
                  Upload list
                </Button>
              </div>
            )}
          </div>
        }
        toolbar={
          <div className="space-y-3">
            <p className="text-sm leading-[140%] text-slate">
              Each person&apos;s user on their dialer, so their calls count for them here. One person, one
              dialer.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-[220px]">
                <Input
                  size="small"
                  placeholder="Search name or ID"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <div className="w-[170px]">
                <Select
                  size="small"
                  aria-label="Dialer"
                  value={filters.dialerId}
                  onChange={(event) => narrow({ dialerId: event.target.value })}
                >
                  <option value="">All dialers</option>
                  {dialers.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="w-[170px]">
                <Select
                  size="small"
                  aria-label="Team"
                  value={filters.teamId}
                  onChange={(event) => narrow({ teamId: event.target.value })}
                >
                  <option value="">All teams</option>
                  {teams.map(({ id, name }) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="w-[190px]">
                <Select
                  size="small"
                  aria-label="Linked or not"
                  value={filters.linked}
                  onChange={(event) => narrow({ linked: event.target.value as AgentFilters['linked'] })}
                >
                  <option value="">Linked and not linked</option>
                  <option value="true">Linked</option>
                  <option value="false">Not linked</option>
                </Select>
              </div>
            </div>
            {loadFailed && <Alert>{loadFailed}</Alert>}
          </div>
        }
        rows={list?.items ?? []}
        getRowId={(agent) => agent.user_id}
        emptyMessage={list ? 'Nobody matches.' : loadFailed ? '' : 'Loading…'}
        minWidth="max-content"
        paging={{
          total: list?.total ?? 0,
          limit: AGENTS_PAGE,
          offset: filters.offset,
          onOffsetChange: (offset) => onFilters({ ...filters, offset }),
        }}
        columns={[
          {
            id: 'user',
            header: 'CRM user',
            render: (agent) => (
              <span className="inline-flex flex-col whitespace-nowrap">
                <span className="inline-flex items-center gap-2">
                  {agent.name}
                  {!agent.active && <Badge>Inactive</Badge>}
                </span>
                <span className="text-xs text-slate">
                  {[agent.username, agent.team_name].filter(Boolean).join(', ')}
                </span>
              </span>
            ),
          },
          {
            id: 'dialer',
            header: 'Dialer',
            render: (agent) =>
              readOnly ? (
                (agent.link?.dialer_name ?? '-')
              ) : (
                <div className="w-[180px]">
                  <Select
                    size="small"
                    aria-label={`${agent.name}'s dialer`}
                    value={draftOf(agent).dialerId}
                    onChange={(event) =>
                      change(
                        agent,
                        event.target.value
                          ? { dialerId: event.target.value }
                          : { dialerId: '', vicidialUserId: '' }
                      )
                    }
                  >
                    <option value="">No dialer</option>
                    {dialers.map(({ id, name }) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </Select>
                </div>
              ),
          },
          {
            id: 'id',
            header: 'Dialer user ID',
            render: (agent) => {
              const { dialerId, vicidialUserId } = draftOf(agent)
              if (readOnly) return agent.link?.vicidial_user_id ?? '-'
              return (
                <div className="w-[190px]">
                  <DialerIdBox
                    size="small"
                    aria-label={`${agent.name}'s dialer user ID`}
                    ids={known[dialerId] ?? []}
                    takenBy={(id) => takenBy(agent.user_id, dialerId, id)}
                    disabled={!dialerId}
                    value={vicidialUserId}
                    onChange={(next) => change(agent, { vicidialUserId: next })}
                  />
                </div>
              )
            },
          },
          {
            id: 'status',
            header: 'Status',
            render: (agent) =>
              drafts[agent.user_id] ? (
                <Badge tone="amber">Not saved</Badge>
              ) : agent.link ? (
                <Badge tone="teal">Linked</Badge>
              ) : (
                <Badge>Not linked</Badge>
              ),
          },
        ]}
      />

      {problem && <Alert>{problem}</Alert>}
      {count > 0 && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border-hairline border-slate bg-white p-4">
          <p className="text-sm font-semibold text-ink">
            {count === 1 ? '1 change' : `${count} changes`} not saved
          </p>
          <div className="flex gap-3">
            <div className="w-[110px]">
              <Button
                size="small"
                variant="secondary"
                onClick={() => {
                  setDrafts({})
                  setProblem(null)
                }}
                disabled={busy === 'save'}
              >
                Discard
              </Button>
            </div>
            <div className="w-[140px]">
              <Button
                size="small"
                onClick={startSave}
                isLoading={busy === 'save' && !asking}
                loadingText="Saving…"
              >
                Save changes
              </Button>
            </div>
          </div>
        </div>
      )}

      {asking && (
        <Dialog
          open
          title="Why is it changing?"
          onClose={() => setAsking(false)}
          busy={busy === 'save'}
          actions={
            <div className="flex w-full gap-3">
              <Button variant="secondary" onClick={() => setAsking(false)} disabled={busy === 'save'}>
                Cancel
              </Button>
              <Button
                onClick={() => void save()}
                disabled={!answered(answer)}
                isLoading={busy === 'save'}
                loadingText="Saving…"
              >
                Save
              </Button>
            </div>
          }
        >
          <div className="space-y-4 text-sm leading-[150%] text-body-text">
            <p>
              {replaced.map(({ agent }) => agent.name).join(', ')}{' '}
              {replaced.length === 1 ? 'already has' : 'already have'} a dialer user ID.
              {replaced.length > 1 && ' If the reason is not the same for all, save them one at a time.'}
            </p>
            <ReasonFields value={answer} onChange={setAnswer} />
          </div>
        </Dialog>
      )}
      {uploading && (
        <UploadListDialog
          onClose={() => setUploading(false)}
          onSaved={() => {
            setUploading(false)
            onSaved()
          }}
        />
      )}
    </section>
  )
}
