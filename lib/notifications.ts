import type { components } from '@/lib/generated/schema'
import { apiUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { followSocket, isFinalError } from '@/lib/realtimeSocket'
import { withSession } from '@/lib/session'

export type NotificationItem = components['schemas']['NotificationItem']
export type NotificationList = components['schemas']['NotificationListResponse']
type MarkAllRead = components['schemas']['MarkAllReadResponse']

export const NOTIFICATIONS_PAGE = 20
/** Under MSW there is no socket, so the bell reads itself this often. */
export const NOTIFICATIONS_POLL_MS = 15_000

/** Where a notification takes the closer. Only transfers so far: the Queue accepts them. */
export const NOTIFICATION_HREF: Record<string, string> = {
  'transfer.offered': '/closer/queue',
}

async function send<T>(path: string, token: string, method: 'GET' | 'POST' = 'GET'): Promise<T> {
  const res = await fetch(apiUrl(path), { method, headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<T>
}

/** The signed-in user's notifications, newest first, from `offset`; only unread ones if asked. */
export function fetchNotifications(
  offset: number,
  token: string,
  unreadOnly = false
): Promise<NotificationList> {
  const query = new URLSearchParams({ limit: String(NOTIFICATIONS_PAGE), offset: String(offset) })
  if (unreadOnly) query.set('unread_only', 'true')
  return send<NotificationList>(`/notifications?${query}`, token)
}

export function markNotificationRead(id: string, token: string): Promise<NotificationItem> {
  return send<NotificationItem>(`/notifications/${encodeURIComponent(id)}/read`, token, 'POST')
}

export function markAllNotificationsRead(token: string): Promise<MarkAllRead> {
  return send<MarkAllRead>('/notifications/read-all', token, 'POST')
}

/** What happened to the user's notifications, as the socket tells it. */
export type NotificationEvent =
  | { kind: 'created'; item: NotificationItem }
  | { kind: 'read'; id: string; readAt: string | null }
  | { kind: 'read_all'; unreadCount: number }

/**
 * Follow the signed-in user's notifications: the first page as it stands after
 * every connect (`onList`), then each change the socket sends (`onEvent`).
 * Returns a function that stops.
 */
export function watchNotifications({
  onList,
  onEvent,
  onError,
}: {
  onList: (list: NotificationList) => void
  onEvent: (event: NotificationEvent) => void
  /** Watching has stopped for good: the session ended. */
  onError: (err: AuthError) => void
}): () => void {
  let stopped = false

  // A read that fails for any other reason is left to the next connect or poll.
  const read = () =>
    withSession((token) => fetchNotifications(0, token)).then(
      (list) => {
        if (!stopped) onList(list)
      },
      (err: unknown) => {
        if (isFinalError(err)) {
          stop()
          onError(err)
        }
      }
    )

  const stopSocket = followSocket({
    pollMs: NOTIFICATIONS_POLL_MS,
    onRead: read,
    onFinal: (err) => {
      stopped = true
      onError(err)
    },
    onFrame: (frame) => {
      if (stopped) return
      const data = (frame.data ?? {}) as Record<string, unknown>
      if (frame.type === 'notification.created') {
        onEvent({ kind: 'created', item: frame.data as NotificationItem })
      } else if (frame.type === 'notification.read' && typeof data.id === 'string') {
        onEvent({ kind: 'read', id: data.id, readAt: (data.read_at as string | null) ?? null })
      } else if (frame.type === 'notifications.read_all') {
        onEvent({ kind: 'read_all', unreadCount: Number(data.unread_count ?? 0) })
      }
    },
  })

  function stop() {
    stopped = true
    stopSocket()
  }

  return stop
}
