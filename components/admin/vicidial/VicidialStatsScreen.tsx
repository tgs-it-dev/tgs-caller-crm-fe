'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { DateRangePicker } from '@/components/admin/DateRangePicker'
import { AgentsView } from '@/components/admin/vicidial/AgentsView'
import { ClosersView } from '@/components/admin/vicidial/ClosersView'
import { Notice } from '@/components/admin/vicidial/parts'
import { SyncProgress, syncOutcome } from '@/components/admin/vicidial/SyncProgress'
import { SyncChip, SyncDialog, type SyncState } from '@/components/admin/vicidial/SyncStatus'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import { Button } from '@/components/ui/Button'
import { PageShell } from '@/components/ui/PageShell'
import { Segmented } from '@/components/ui/Segmented'
import { Select } from '@/components/ui/Select'
import { seesEverything } from '@/lib/auth'
import { listDialers } from '@/lib/dialers'
import { formatInstant } from '@/lib/format'
import type { DateRange } from '@/lib/reporting'
import { waitForMocking } from '@/lib/mockReady'
import { can } from '@/lib/permissions'
import { withSession } from '@/lib/session'
import { listTeams, type Team } from '@/lib/teams'
import { listUsers, type User } from '@/lib/users'
import {
  GRANULARITIES,
  PAGE_SIZE,
  VIEWS,
  daysDone,
  dialerGaps,
  dialerToday,
  fetchAgentDispositions,
  fetchCloserPerformance,
  fetchSyncRuns,
  periodLabel,
  presetOf,
  presetRange,
  problemOf,
  rangeProblem,
  readFilters,
  runningSync,
  stillSyncing,
  syncProgress,
  type CloserReport,
  type DialersProgress,
  type DispositionsReport,
  type Preset,
  type StatsFilters,
  type StatsProblem,
  type SyncStatus,
  type SyncWatch,
} from '@/lib/vicidialStats'

type Loaded =
  | { view: 'agents'; report: DispositionsReport }
  | { view: 'closers'; report: CloserReport }

type LoadState =
  | { status: 'loading'; previous: Loaded | null }
  | { status: 'failed'; problem: StatsProblem }
  | { status: 'ready'; loaded: Loaded }

// How often the sync's state is read, only while the tab is showing. It comes
// from our own server's tables and never reaches the dialer.
const PERIODS: readonly { value: Preset | 'custom'; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'custom', label: 'Custom' },
]

const POLL_MS = 60 * 1000
const POLL_SYNCING_MS = 3 * 1000
// While a sync runs, the figures reload as days arrive, but no more often than this.
const RELOAD_EVERY_MS = 10 * 1000
const DONE_SHOWS_MS = 5 * 1000

/** Loading again, keeping what was shown so the table doesn't blink away. */
function reloading(load: LoadState): LoadState {
  if (load.status === 'ready') return { status: 'loading', previous: load.loaded }
  return { status: 'loading', previous: load.status === 'loading' ? load.previous : null }
}

function load(filters: StatsFilters, token: string, signal: AbortSignal): Promise<Loaded> {
  if (filters.view === 'closers') {
    return fetchCloserPerformance(filters, filters.page, token, signal).then((report) => ({
      view: 'closers' as const,
      report,
    }))
  }
  return fetchAgentDispositions(filters, filters.page, token, signal).then((report) => ({
    view: 'agents' as const,
    report,
  }))
}

/**
 * The dialer's own figures for each agent and closer, brought over by the
 * backend's sync and read from its tables. Nothing here calls the dialer, and
 * no rate is worked out in the browser: every figure is the API's.
 *
 * The filters live in the URL, so a refresh, Back or a shared link shows the
 * same view.
 */
export function VicidialStatsScreen() {
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const { user } = useCurrentUser()
  const roles = user?.roles ?? []
  const superAdmin = seesEverything(roles)
  const canSync = can(roles, 'stats.vicidial.sync')
  const canConfigure = can(roles, 'stats.vicidial.config')

  const query = params.toString()
  // A Team Admin's reach is their own team, so a link carrying a team is read
  // without it, as Agent stats does.
  const filters = useMemo(() => {
    const read = readFilters(new URLSearchParams(query))
    return superAdmin ? read : { ...read, teamId: null }
  }, [query, superAdmin])
  const range = useMemo(() => ({ start: filters.start, end: filters.end }), [filters.start, filters.end])
  const today = dialerToday()
  const rangeIssue = rangeProblem(range, today)

  // Custom was clicked: its dates show, whatever preset they happen to be.
  const [custom, setCustom] = useState(false)
  const preset = presetOf(range)
  const period = custom || !preset ? 'custom' : preset

  const [state, setState] = useState<LoadState>({ status: 'loading', previous: null })
  // A 422 from the API: said on the filter bar, with the last good view kept.
  const [serverIssue, setServerIssue] = useState<string | null>(null)
  const [sync, setSync] = useState<SyncState>({ status: 'loading' })
  const [syncing, setSyncing] = useState(false)
  // The sync being followed, and what to say about it; the last word outlives the sync.
  const [watch, setWatch] = useState<SyncWatch | null>(null)
  const [progress, setProgress] = useState<{ range: DateRange; now: DialersProgress } | null>(null)
  // Every dialer seen so far, by id: a reply narrowed to one names only that one.
  const [dialers, setDialers] = useState<Record<string, string>>({})
  const [teams, setTeams] = useState<Team[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [reload, setReload] = useState(0)
  const [syncReload, setSyncReload] = useState(0)
  // The last sync the figures on screen include; undefined until it is first read.
  const syncedAt = useRef<string | null | undefined>(undefined)
  const daysSeen = useRef(0)
  const reloadedAt = useRef(0)
  // Set when a read finds the dialer unconfigured, so the next good read refreshes the chip.
  const chipUnconfigured = useRef(false)

  // Adjusting state during render, not in an effect, when the filters change.
  const [shownFor, setShownFor] = useState(query)
  if (shownFor !== query) {
    setShownFor(query)
    setServerIssue(null)
    setState(reloading)
  }

  function update(next: Record<string, string | null>, keepPage = false) {
    const merged = new URLSearchParams(query)
    for (const [key, value] of Object.entries(next)) {
      if (value) merged.set(key, value)
      else merged.delete(key)
    }
    if (!keepPage) merged.delete('page')
    router.replace(`${pathname}?${merged}`, { scroll: false })
  }

  useEffect(() => {
    let cancelled = false
    waitForMocking()
      .then(() =>
        withSession((token) =>
          Promise.all([
            listUsers(token),
            superAdmin ? listTeams(token) : null,
            canConfigure ? listDialers(token).catch(() => null) : null,
          ])
        )
      )
      .then(([userList, teamList, dialerList]) => {
        if (cancelled) return
        if (dialerList) setDialers((known) => ({ ...known, ...namesOf(dialerList.items) }))
        setUsers([...userList.items].sort((a, b) => a.name.localeCompare(b.name)))
        if (teamList) setTeams([...teamList.items].sort((a, b) => a.name.localeCompare(b.name)))
      })
      // Without the lists the filters offer "All" only, and the page still works.
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [canConfigure, superAdmin])

  useEffect(() => {
    // The client already knows the API would refuse this range: no round trip.
    if (rangeIssue) return
    const controller = new AbortController()
    waitForMocking()
      .then(() => withSession((token) => load(filters, token, controller.signal)))
      .then((loaded) => {
        setState({ status: 'ready', loaded })
        setDialers((known) => ({ ...known, ...namesOf(loaded.report.meta.dialers) }))
        if (chipUnconfigured.current) {
          chipUnconfigured.current = false
          setSyncReload((n) => n + 1)
        }
      })
      .catch((err) => {
        // A newer request replaced this one: its answer must not land.
        if (controller.signal.aborted) return
        const problem = problemOf(err)
        if (problem.kind === 'invalid') {
          setServerIssue(problem.message)
          setState((current) =>
            current.status === 'loading' && current.previous
              ? { status: 'ready', loaded: current.previous }
              : current.status === 'loading'
                ? { status: 'failed', problem }
                : current
          )
          return
        }
        // A quiet reload that failed on its way leaves good figures where they are.
        setState((current) =>
          problem.kind === 'other' && current.status === 'ready' ? current : { status: 'failed', problem }
        )
        // The figures and the chip read the same switch: say it once, in both places.
        if (problem.kind === 'unconfigured') {
          chipUnconfigured.current = true
          setSync({ status: 'unconfigured' })
        }
      })
    return () => controller.abort()
  }, [filters, rangeIssue, reload])

  useEffect(() => {
    if (rangeIssue && !watch) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined

    function reloadFigures() {
      reloadedAt.current = Date.now()
      setReload((n) => n + 1)
    }

    function onStatus(status: SyncStatus) {
      setSync({ status: 'ready', sync: status })
      const now = Date.now()
      if (!watch) {
        const going = runningSync(status, range, now)
        if (going) {
          daysSeen.current = 0
          setWatch(going)
          return
        }
        // Undefined the first time, when the figures are being read anyway.
        const fresh = syncedAt.current !== undefined && syncedAt.current !== status.last_synced_at
        syncedAt.current = status.last_synced_at
        if (fresh) reloadFigures()
        return
      }
      const next = syncProgress(status, watch, now)
      setProgress({ range: watch.range, now: next })
      if (stillSyncing(next)) {
        const done = daysDone(next)
        if (done > daysSeen.current && now - reloadedAt.current >= RELOAD_EVERY_MS) {
          daysSeen.current = done
          reloadFigures()
        }
        return
      }
      syncedAt.current = status.last_synced_at
      reloadFigures()
      setWatch(null)
    }

    function poll() {
      clearTimeout(timer)
      if (document.hidden) return
      waitForMocking()
        .then(() => withSession((token) => fetchSyncRuns(watch?.range ?? range, token, controller.signal)))
        .then((status) => {
          if (!controller.signal.aborted) onStatus(status)
        })
        .catch((err) => {
          if (controller.signal.aborted) return
          if (problemOf(err).kind === 'unconfigured') setSync({ status: 'unconfigured' })
          // One missed read among many says nothing new, so what's shown stays.
          else setSync((current) => (current.status === 'ready' ? current : { status: 'error' }))
        })
        .finally(() => {
          if (controller.signal.aborted) return
          clearTimeout(timer)
          timer = setTimeout(poll, watch ? POLL_SYNCING_MS : POLL_MS)
        })
    }

    poll()
    // A hidden tab stops asking; showing it again asks at once.
    document.addEventListener('visibilitychange', poll)
    return () => {
      controller.abort()
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [range, rangeIssue, syncReload, watch])

  useEffect(() => {
    if (!progress || syncOutcome(progress.now) !== 'done') return
    const timer = setTimeout(() => setProgress(null), DONE_SHOWS_MS)
    return () => clearTimeout(timer)
  }, [progress])

  const shown =
    state.status === 'ready' ? state.loaded : state.status === 'loading' ? state.previous : null
  // A Team Admin's list is already their own team; a Super Admin narrows it with Team.
  const agents = users.filter(
    (person) =>
      (person.roles.includes('fronter') || person.roles.includes('closer')) &&
      (!filters.teamId || person.team_id === filters.teamId)
  )
  const lastSynced = sync.status === 'ready' ? sync.sync.last_synced_at : null
  const paging = (total: number) => ({
    total,
    limit: PAGE_SIZE,
    offset: filters.page * PAGE_SIZE,
    onOffsetChange: (offset: number) => update({ page: String(Math.floor(offset / PAGE_SIZE)) }, true),
  })
  // The sync's own note already says these dates are incomplete: once is enough.
  const saidPartial =
    progress !== null &&
    ['partial', 'mixed'].includes(syncOutcome(progress.now) ?? '') &&
    progress.range.start === range.start &&
    progress.range.end === range.end
  // Nothing is in flight while the range is refused, so nothing is dimmed for it.
  const busy = state.status === 'loading' && !rangeIssue
  const dialerNames = Object.entries(dialers).sort(([, a], [, b]) => a.localeCompare(b))
  const gaps = shown ? dialerGaps(shown.report.meta.dialers, range) : []
  const splitter = (
    <Segmented
      label="Show"
      options={GRANULARITIES}
      value={filters.granularity}
      onChange={(granularity) => update({ granularity })}
    />
  )

  return (
    <PageShell
      title="VICIdial stats"
      actions={
        <div className="flex flex-wrap items-center justify-end gap-3">
          <SyncChip state={sync} />
          {canSync && (
            <div className="w-[130px]">
              <Button
                size="small"
                onClick={() => {
                  setSyncing(true)
                  // Whether syncing is on can change on the server: ask again before offering it.
                  setSyncReload((n) => n + 1)
                }}
                disabled={Boolean(rangeIssue) || sync.status === 'unconfigured' || watch !== null}
              >
                {watch ? 'Syncing…' : 'Sync now'}
              </Button>
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        <section className="space-y-4 rounded-xl border-hairline border-slate bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Segmented
                label="View"
                options={VIEWS}
                value={filters.view}
                onChange={(view) => update({ view })}
              />
              <Segmented
                label="Dates"
                options={PERIODS}
                value={period}
                onChange={(next) => {
                  setCustom(next === 'custom')
                  if (next !== 'custom') update({ ...presetRange(next) })
                }}
              />
            </div>
            <p className="text-sm leading-[150%] text-body-text">{periodLabel(range)}</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {period === 'custom' && (
              <DateRangePicker
                // It keeps its own draft while typing, so a range from the URL (a link, Back) remounts it.
                key={`${range.start}:${range.end}`}
                range={range}
                max={today}
                onChange={(next) => update({ start: next.start, end: next.end })}
              />
            )}
            {(dialerNames.length > 1 || filters.dialerId) && (
              <div className="w-[170px]">
                <Select
                  size="small"
                  aria-label="Dialer"
                  value={filters.dialerId ?? ''}
                  onChange={(event) => update({ dialer: event.target.value })}
                >
                  <option value="">All dialers</option>
                  {dialerNames.map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {superAdmin && (
              <div className="w-[190px]">
                <Select
                  size="small"
                  aria-label="Team"
                  value={filters.teamId ?? ''}
                  onChange={(event) => update({ team_id: event.target.value, agent_id: null })}
                >
                  <option value="">All teams</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            <div className="w-[190px]">
              <Select
                size="small"
                aria-label="Agent"
                value={filters.agentId ?? ''}
                onChange={(event) => update({ agent_id: event.target.value })}
              >
                <option value="">All agents</option>
                {agents.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          {(rangeIssue || serverIssue) && (
            <p role="alert" className="text-sm leading-[150%] text-status-red">
              {rangeIssue ?? serverIssue}
            </p>
          )}
        </section>

        {progress && (
          <SyncProgress
            range={progress.range}
            progress={progress.now}
            names={dialers}
            onDismiss={() => setProgress(null)}
          />
        )}

        {state.status === 'failed' && (
          <ProblemNotice problem={state.problem} lastSynced={lastSynced} canConfigure={canConfigure} />
        )}

        {state.status === 'loading' && !shown && !rangeIssue && (
          <p className="rounded-xl border-hairline border-slate bg-white px-4 py-10 text-center text-sm text-slate">
            Loading VICIdial stats…
          </p>
        )}

        {shown && !shown.report.meta.data_complete && !saidPartial && (
          <Notice tone="warning" title="Data may be incomplete for part of this range.">
            {gaps.length > 0 ? (
              gaps.map((line) => <p key={line}>{line}</p>)
            ) : lastSynced ? (
              `Last successful sync: ${formatInstant(lastSynced)}.`
            ) : (
              'Some days have not been synced from the dialer yet.'
            )}
          </Notice>
        )}

        {shown?.report.meta.data_complete && gaps.length > 0 && (
          <Notice tone="info" title="Some of these dates have no figures.">
            {gaps.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </Notice>
        )}

        {shown?.view === 'agents' && (
          <AgentsView
            report={shown.report}
            paging={paging(shown.report.total)}
            splitter={splitter}
            canLink={canConfigure}
            busy={busy}
          />
        )}
        {shown?.view === 'closers' && (
          <ClosersView
            report={shown.report}
            paging={paging(shown.report.total)}
            splitter={splitter}
            canLink={canConfigure}
            busy={busy}
          />
        )}
      </div>

      {syncing && (
        <SyncDialog
          range={range}
          dialer={
            filters.dialerId ? { id: filters.dialerId, name: dialers[filters.dialerId] ?? 'that dialer' } : null
          }
          syncEnabled={sync.status !== 'ready' || sync.sync.sync_enabled}
          onClose={() => setSyncing(false)}
          onQueued={(queued) => {
            setSyncing(false)
            daysSeen.current = 0
            setProgress({ range: queued.range, now: starting(queued) })
            setWatch(queued)
          }}
        />
      )}
    </PageShell>
  )
}

const namesOf = (dialers: readonly { id: string; name: string }[]): Record<string, string> =>
  Object.fromEntries(dialers.map(({ id, name }) => [id, name]))

const starting = (watch: SyncWatch): DialersProgress =>
  Object.fromEntries(Object.keys(watch.dialers).map((id) => [id, { state: 'starting' as const }]))

/** Each failure said its own way, with no figures behind it. */
function ProblemNotice({
  problem,
  lastSynced,
  canConfigure,
}: {
  problem: StatsProblem
  lastSynced: string | null
  canConfigure: boolean
}) {
  switch (problem.kind) {
    case 'forbidden':
      return (
        <Notice tone="error" title="You don't have access to VICIdial stats.">
          Ask a Super Admin if you need it.
        </Notice>
      )
    case 'unconfigured':
      return (
        <Notice tone="info" title="VICIdial statistics are not configured yet.">
          {canConfigure ? (
            <Link href="/admin/dialers" className="font-semibold text-ink underline">
              Add a dialer
            </Link>
          ) : (
            'Ask a Super Admin to connect the dialer.'
          )}
        </Notice>
      )
    case 'sync_failed':
      return (
        <Notice tone="error" title="These figures could not be brought over from the dialer.">
          {problem.message}
          {lastSynced ? ` Last successful sync: ${formatInstant(lastSynced)}.` : ''}
        </Notice>
      )
    case 'session':
      return <Notice tone="error" title="Your session has ended. Please sign in again." />
    case 'invalid':
      return <Notice tone="error" title="That range can't be shown.">{problem.message}</Notice>
    default:
      return <Notice tone="error" title="Could not load VICIdial stats. Try again in a moment." />
  }
}
