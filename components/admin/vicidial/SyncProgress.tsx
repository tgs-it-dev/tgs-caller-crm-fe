'use client'

import { Notice } from '@/components/admin/vicidial/parts'
import { formatDayRange } from '@/lib/format'
import type { DateRange } from '@/lib/reporting'
import { timeLeft, type SyncProgress as Progress } from '@/lib/vicidialStats'

const OUTCOMES: Record<
  'done' | 'partial' | 'failed' | 'lost',
  { tone: 'info' | 'warning' | 'error'; title: string; body: string }
> = {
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
}

/** How far a sync has got, and how it ended. */
export function SyncProgress({
  range,
  progress,
  onDismiss,
}: {
  range: DateRange
  progress: Progress
  onDismiss: () => void
}) {
  const dates = formatDayRange(range.start, range.end)

  if (progress.state === 'running' || progress.state === 'starting' || progress.state === 'waiting') {
    const running = progress.state === 'running' ? progress : null
    // One day has nothing to count up to, so it gets no bar.
    const counted = running && running.total > 1 ? running : null
    return (
      <section className="space-y-3 rounded-xl border-hairline border-slate bg-white p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-base font-semibold text-ink">
            {progress.state === 'waiting' ? 'Waiting for another sync to finish' : `Syncing ${dates}`}
          </h2>
          {running?.secondsLeft != null && (
            <p className="text-sm text-body-text">{timeLeft(running.secondsLeft)}</p>
          )}
        </div>
        {counted && (
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label={`Syncing ${dates}`}
              aria-valuemin={0}
              aria-valuemax={counted.total}
              aria-valuenow={counted.done}
              aria-valuetext={`${counted.done} of ${counted.total} days`}
              className="h-2 flex-1 overflow-hidden rounded-full bg-light-grey"
            >
              <div
                className="h-full rounded-full bg-navy transition-[width] duration-500"
                style={{ width: `${(counted.done / counted.total) * 100}%` }}
              />
            </div>
            <span className="whitespace-nowrap text-sm tabular-nums text-body-text">
              {counted.done} of {counted.total} days
            </span>
          </div>
        )}
        <p className="text-sm leading-[150%] text-body-text">
          The figures below update by themselves. You can leave this page and come back.
        </p>
      </section>
    )
  }

  const outcome = OUTCOMES[progress.state]
  return (
    <Notice tone={outcome.tone} title={outcome.title}>
      <p>
        {dates}. {outcome.body}
      </p>
      {progress.state !== 'done' && (
        <button type="button" onClick={onDismiss} className="mt-1 font-semibold text-ink underline">
          Dismiss
        </button>
      )}
    </Notice>
  )
}
