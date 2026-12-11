'use client'

import { useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { formatInstant, formatDayRange } from '@/lib/format'
import type { DateRange } from '@/lib/reporting'
import { withSession } from '@/lib/session'
import { startSync, syncRefusal, type SyncStatus, type SyncWatch } from '@/lib/vicidialStats'

export type SyncState =
  | { status: 'loading' }
  | { status: 'ready'; sync: SyncStatus }
  | { status: 'unconfigured' }
  | { status: 'error' }

/** When the figures were last brought over, and whether anything failed since. */
export function SyncChip({ state }: { state: SyncState }) {
  if (state.status === 'loading') return <span className="text-sm text-slate">Checking sync…</span>
  if (state.status === 'unconfigured') return <Badge tone="amber">Not configured</Badge>
  if (state.status === 'error') return <span className="text-sm text-slate">Sync status unavailable</span>
  const { sync } = state
  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-2 text-sm text-body-text">
      <span>
        {sync.last_synced_at ? `Last synced ${formatInstant(sync.last_synced_at)}` : 'Not synced yet'}
      </span>
      {sync.failed_runs_24h > 0 && (
        <Badge tone="red">
          {sync.failed_runs_24h} failed {sync.failed_runs_24h === 1 ? 'run' : 'runs'} in 24 hours
        </Badge>
      )}
      {!sync.sync_enabled && <Badge>Sync off</Badge>}
    </span>
  )
}

/**
 * Asks the server to fetch the range from the dialer again. One click is one
 * request: nothing here retries, and the button stays off while it is out.
 */
export function SyncDialog({
  range,
  dialer,
  syncEnabled,
  onClose,
  onQueued,
}: {
  range: DateRange
  /** The one the page is narrowed to; null fetches from every dialer. */
  dialer: { id: string; name: string } | null
  syncEnabled: boolean
  onClose: () => void
  onQueued: (watch: SyncWatch) => void
}) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function sync() {
    setBusy(true)
    setProblem(null)
    try {
      onQueued(await withSession((token) => startSync(range, dialer?.id ?? null, token)))
    } catch (err) {
      setProblem(syncRefusal(err))
      setBusy(false)
    }
  }

  return (
    <Dialog
      open
      title="Sync from the dialer"
      onClose={onClose}
      busy={busy}
      actions={
        <div className="flex w-full gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void sync()}
            isLoading={busy}
            loadingText="Queuing…"
            disabled={!syncEnabled}
          >
            Sync {formatDayRange(range.start, range.end)}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-[150%] text-body-text">
        <p>
          Fetch {formatDayRange(range.start, range.end)} from {dialer?.name ?? 'the dialer'} again. It runs in the
          background, and the figures here update by themselves.
        </p>
        {!syncEnabled && (
          <p role="alert" className="text-status-red">
            Syncing is switched off on the server, so nothing can be queued.
          </p>
        )}
        {problem && (
          <p role="alert" className="text-status-red">
            {problem}
          </p>
        )}
      </div>
    </Dialog>
  )
}
