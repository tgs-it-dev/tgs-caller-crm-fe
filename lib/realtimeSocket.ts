import type { components } from '@/lib/generated/schema'
import { apiUrl, wsUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { waitForMocking } from '@/lib/mockReady'
import { withSession } from '@/lib/session'

type Ticket = components['schemas']['TicketResponse']

/** What the socket sends. Sockets aren't in the OpenAPI document, so this is written by hand. */
export type SocketFrame = { type: string; data?: unknown }

// The server pings after 20s with nothing to send, so a socket silent for longer
// than this has died without the browser noticing.
const SILENCE_LIMIT_MS = 45_000
const MAX_RETRY_DELAY_MS = 30_000

async function mintTicket(token: string): Promise<Ticket> {
  const res = await fetch(apiUrl('/realtime/ticket'), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<Ticket>
}

function parseFrame(data: unknown): SocketFrame | null {
  if (typeof data !== 'string') return null
  try {
    const frame: unknown = JSON.parse(data)
    if (typeof frame !== 'object' || frame === null) return null
    return typeof (frame as SocketFrame).type === 'string' ? (frame as SocketFrame) : null
  } catch {
    return null
  }
}

/** An error no retry can fix: the session ended, or the access was taken away. */
export function isFinalError(err: unknown): err is AuthError {
  return err instanceof AuthError && (err.status === 401 || err.status === 403)
}

type Listener = {
  onFrame: (frame: SocketFrame) => void
  onRead: () => Promise<unknown>
  onFinal: (err: AuthError) => void
}

// One socket per tab, whoever follows it: it carries every channel the user may
// hear, so the dashboard and the bell share it rather than holding two.
let shared: { listeners: Set<Listener>; stop: () => void } | null = null

/**
 * Follow the signed-in user's socket, `/realtime/ws`. Returns a function that stops.
 *
 * Every frame but a ping goes to `onFrame`. The socket doesn't replay what was sent
 * before it opened, so `onRead` runs after every connect, to read what it missed.
 * A dropped or silent socket reconnects by itself, backing off, with a new ticket
 * each time, since a ticket is spent the moment it's used. Callers in the same tab
 * share one socket, closed when the last one stops. Under MSW there is no socket,
 * so `onRead` runs every `pollMs` instead.
 */
export function followSocket({
  onFrame,
  onRead,
  onFinal,
  pollMs,
}: {
  onFrame: (frame: SocketFrame) => void
  onRead: () => Promise<unknown>
  /** The ticket was refused for good: the session ended, or the role was taken away. */
  onFinal: (err: AuthError) => void
  pollMs: number
}): () => void {
  const address = wsUrl('/realtime/ws')
  if (!address) return poll(onRead, pollMs)

  const listener: Listener = { onFrame, onRead, onFinal }
  if (shared) {
    shared.listeners.add(listener)
    // Joining an open socket: read now, since its connect has already been read.
    void onRead()
  } else {
    const listeners = new Set([listener])
    shared = { listeners, stop: connectShared(address, listeners) }
  }
  const mine = shared
  return () => {
    if (!mine.listeners.delete(listener) || mine.listeners.size > 0) return
    mine.stop()
    if (shared === mine) shared = null
  }
}

function poll(onRead: () => Promise<unknown>, pollMs: number): () => void {
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const next = () => {
    if (stopped) return
    void onRead().finally(() => {
      if (!stopped) timer = setTimeout(next, pollMs)
    })
  }
  void waitForMocking().then(next)
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}

function connectShared(address: string, listeners: Set<Listener>): () => void {
  let stopped = false
  let socket: WebSocket | null = null
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let silenceTimer: ReturnType<typeof setTimeout> | undefined
  let attempt = 0

  const drop = (ws: WebSocket) => {
    ws.onopen = null
    ws.onmessage = null
    ws.onclose = null
    ws.close()
    if (socket === ws) socket = null
  }

  const stop = () => {
    stopped = true
    clearTimeout(retryTimer)
    clearTimeout(silenceTimer)
    if (socket) drop(socket)
  }

  const retry = () => {
    if (stopped) return
    clearTimeout(retryTimer)
    const delay = Math.min(1000 * 2 ** attempt, MAX_RETRY_DELAY_MS)
    attempt += 1
    retryTimer = setTimeout(connect, delay)
  }

  const open = (url: string) => {
    const ws = new WebSocket(url)
    socket = ws

    const heardFrom = () => {
      clearTimeout(silenceTimer)
      silenceTimer = setTimeout(() => {
        drop(ws)
        retry()
      }, SILENCE_LIMIT_MS)
    }

    heardFrom()
    ws.onmessage = (event) => {
      attempt = 0
      heardFrom()
      const frame = parseFrame(event.data)
      if (frame && frame.type !== 'ping') for (const each of [...listeners]) each.onFrame(frame)
    }
    ws.onclose = () => {
      clearTimeout(silenceTimer)
      socket = null
      retry()
    }
  }

  const connect = async () => {
    let ticket: string
    try {
      ticket = (await withSession(mintTicket)).ticket
    } catch (err) {
      if (stopped) return
      if (isFinalError(err)) {
        stop()
        if (shared?.listeners === listeners) shared = null
        for (const each of [...listeners]) each.onFinal(err)
      } else {
        retry()
      }
      return
    }
    if (stopped) return

    open(`${address}?ticket=${encodeURIComponent(ticket)}`)
    for (const each of [...listeners]) void each.onRead()
  }

  void connect()
  return stop
}
