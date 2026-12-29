import type { components } from '@/lib/generated/schema'
import { apiUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { followSocket, isFinalError } from '@/lib/realtimeSocket'
import { withSession } from '@/lib/session'

export type LiveStatus = components['schemas']['LiveStatusResponse']
export type AgentLiveStatus = components['schemas']['AgentLiveStatus']
export type AgentStatus = AgentLiveStatus['status']

/** How often the server pushes a fresh snapshot. */
export const PUSH_INTERVAL_MS = 15_000

async function fetchLiveStatus(token: string): Promise<LiveStatus> {
  const res = await fetch(apiUrl('/reporting/live'), {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<LiveStatus>
}

/**
 * Follow the live dashboard: the snapshot as it stands, then every one the
 * server pushes. Returns a function that stops watching.
 *
 * The socket (`followSocket`) doesn't replay what was sent before it opened, so
 * every connection is followed by a fresh read.
 */
export function watchLiveStatus({
  onSnapshot,
  onError,
}: {
  onSnapshot: (snapshot: LiveStatus) => void
  /** Watching has stopped for good: the session ended, or the role was taken away. */
  onError: (err: AuthError) => void
}): () => void {
  let stopped = false
  let newest = 0

  const deliver = (snapshot: LiveStatus) => {
    // A reconnect's read and the first push can arrive in either order.
    const generatedAt = Date.parse(snapshot.generated_at)
    if (stopped || generatedAt <= newest) return
    newest = generatedAt
    onSnapshot(snapshot)
  }

  const end = (err: AuthError) => {
    stop()
    onError(err)
  }

  // A read that fails for any other reason is left to the next push to make up.
  const read = () =>
    withSession(fetchLiveStatus).then(deliver, (err: unknown) => {
      if (isFinalError(err)) end(err)
    })

  const stopSocket = followSocket({
    pollMs: PUSH_INTERVAL_MS,
    onRead: read,
    onFinal: (err) => {
      stopped = true
      onError(err)
    },
    onFrame: (frame) => {
      if (frame.type === 'live_status') deliver(frame.data as LiveStatus)
    },
  })

  function stop() {
    stopped = true
    stopSocket()
  }

  return stop
}
