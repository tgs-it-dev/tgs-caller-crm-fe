'use client'

import { Notice } from '@/components/admin/vicidial/parts'
import { formatDayRange } from '@/lib/format'
import type { DateRange } from '@/lib/reporting'
import { stillSyncing, timeLeft, type DialersProgress, type SyncProgress as Progress } from '@/lib/vicidialStats'

type Outcome = 'done' | 'partial' | 'failed' | 'lost' | 'mixed'

const OUTCOMES: Record<Outcome, { tone: 'info' | 'warning' | 'error'; title: string; body: string }> = {
  done: { tone: 'info', title: 'Sync finished.', body: 'The figures below are up to date.' },
  partial: {
    tone: 'warning',
    title: 'Sync finished, but not for every day.',
    body: 'Some figures may be incomplete. The server tries those days again by itself.',
  },
  failed: {
    tone: 'error',
    title: 'The sync failed.',
    body: 'Any figures below are from the last sync that worked.',
  },
  lost: {
    tone: 'warning',
    title: 'We lost track of this sync.',
    body: 'It may not have run. Try Sync now again.',
  },
  mixed: {
    tone: 'warning',
    title: 'Sync finished, but not on every dialer.',
    body: 'Some figures may be incomplete.',
  },
}

const STATE: Record<Progress['state'], string> = {
  starting: 'Starting',
  running: 'Syncing',
  waiting: 'Waiting for another sync to finish',
  done: 'Finished',
  partial: 'Finished, but not for every day',
  failed: 'Failed',
  lost: 'Lost track of it',
}

/** How a sync ended across its dialers, or null while any of them is still going. */
export function syncOutcome(progress: DialersProgress): Outcome | null {
  const states = new Set(Object.values(progress).map(({ state }) => state))
  if (stillSyncing(progress)) return null
  return states.size === 1 ? ([...states][0] as Outcome) : 'mixed'
}

function Bar({ label, done, total }: { label: string; done: number; total: number }) {
  return (
    <div className="flex flex-1 items-center gap-3">
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
        aria-valuetext={`${done} of ${total} days`}
        className="h-2 flex-1 overflow-hidden rounded-full bg-light-grey"
      >
        <div
          className="h-full rounded-full bg-navy transition-[width] duration-500"
          style={{ width: `${(done / total) * 100}%` }}
        />
      </div>
      <span className="whitespace-nowrap text-sm tabular-nums text-body-text">
        {done} of {total} days
      </span>
    </div>
  )
}

/** How far a sync has got on each dialer, and how it ended. */
export function SyncProgress({
  range,
  progress,
  names,
  onDismiss,
}: {
  range: DateRange
  progress: DialersProgress
  /** Each dialer's name, by its id. */
  names: Record<string, string>
  onDismiss: () => void
}) {
  const dates = formatDayRange(range.start, range.end)
  const outcome = syncOutcome(progress)
  const lines = Object.entries(progress)
    .map(([id, now]) => ({ id, name: names[id] ?? 'Dialer', now }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const several = lines.length > 1

  if (!outcome) {
    // They run side by side, so the last one to finish is what there is to wait for.
    const going = lines.filter(({ now }) => ['starting', 'waiting', 'running'].includes(now.state))
    const times = going.map(({ now }) => (now.state === 'running' ? now.secondsLeft : null))
    const longest = times.includes(null) ? null : Math.max(...(times as number[]))
    return (
      <section className="space-y-3 rounded-xl border-hairline border-slate bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold text-ink">
            {going.every(({ now }) => now.state === 'waiting')
              ? 'Waiting for another sync to finish'
              : `Syncing ${dates}`}
          </h2>
          {longest !== null && <p className="text-sm text-body-text">{timeLeft(longest)}</p>}
        </div>
        {lines.map(({ id, name, now }) => {
          // One day has nothing to count up to, so it gets no bar.
          const bar = now.state === 'running' && now.total > 1 && (
            <Bar label={several ? `Syncing ${name}` : `Syncing ${dates}`} done={now.done} total={now.total} />
          )
          if (!several) return bar ? <div key={id}>{bar}</div> : null
          return (
            <div key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="w-32 truncate text-sm font-medium text-ink">{name}</span>
              {bar || <span className="text-sm text-body-text">{STATE[now.state]}</span>}
            </div>
          )
        })}
        <p className="text-sm leading-[150%] text-body-text">
          The figures below update by themselves. You can leave this page and come back.
        </p>
      </section>
    )
  }

  const { tone, title, body } = OUTCOMES[outcome]
  return (
    <Notice tone={tone} title={title}>
      <p>
        {dates}. {body}
      </p>
      {outcome === 'mixed' && (
        <ul>
          {lines.map(({ id, name, now }) => (
            <li key={id}>
              {name}: {STATE[now.state].toLowerCase()}
            </li>
          ))}
        </ul>
      )}
      {outcome !== 'done' && (
        <button type="button" onClick={onDismiss} className="mt-1 font-semibold text-ink underline">
          Dismiss
        </button>
      )}
    </Notice>
  )
}
