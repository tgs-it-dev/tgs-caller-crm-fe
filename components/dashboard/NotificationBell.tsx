'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import MuiButton from '@mui/material/Button'
import Drawer from '@mui/material/Drawer'
import Snackbar from '@mui/material/Snackbar'
import { formatDate, formatDateTime, formatPhone, formatTime } from '@/lib/format'
import {
  NOTIFICATION_HREF,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  watchNotifications,
  type NotificationEvent,
  type NotificationItem,
} from '@/lib/notifications'
import { withSession } from '@/lib/session'

/** How long the new-transfer toast stays up. */
const TOAST_MS = 8000
/** How close to the bottom of the list, in px, the next page starts loading. */
const LOAD_AHEAD_PX = 120

type Tab = 'unread' | 'all'
type Page = { items: NotificationItem[]; total: number }
type Bell = { all: Page; unread: Page; count: number }

const EMPTY: Page = { items: [], total: 0 }

/** Newest first, each once: a pushed item and a reread page can carry the same one. */
function merged(first: NotificationItem[], rest: NotificationItem[]): NotificationItem[] {
  const seen = new Set<string>()
  return [...first, ...rest]
    .filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

function onQueuePage(pathname: string): boolean {
  return pathname.startsWith('/closer/queue')
}

function countLabel(unread: number): string {
  return unread > 99 ? '99+' : String(unread)
}

/** "Just now", "3 min ago", "2 h ago", then the time of day: the day is the group's. */
export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  return formatTime(iso)
}

/** Today, Yesterday, then the date, in the user's zone; newest first, as the items are. */
function byDay(items: NotificationItem[], now: number): { label: string; items: NotificationItem[] }[] {
  const today = formatDate(new Date(now).toISOString())
  const yesterday = formatDate(new Date(now - 24 * 60 * 60_000).toISOString())
  const groups: { label: string; items: NotificationItem[] }[] = []
  for (const item of items) {
    const day = formatDate(item.created_at)
    const label = day === today ? 'Today' : day === yesterday ? 'Yesterday' : day
    const last = groups[groups.length - 1]
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

/** What a row says. A transfer names its fronter and lead; anything else uses its own title. */
function wording(item: NotificationItem): { who: string | null; text: string; detail: string | null } {
  const payload = (item.payload ?? {}) as Record<string, unknown>
  const fronter = typeof payload.fronter_name === 'string' ? payload.fronter_name : null
  if (item.type === 'transfer.offered' && fronter) {
    const raw = typeof payload.lead_phone === 'string' ? payload.lead_phone : null
    const phone = raw ? formatPhone(raw) : null
    const name = typeof payload.lead_name === 'string' && payload.lead_name !== raw ? payload.lead_name : null
    return { who: fronter, text: ' sent you a transfer', detail: name && phone ? `${name} · ${phone}` : (phone ?? name) }
  }
  return { who: null, text: item.title, detail: item.body ?? null }
}

function apply(bell: Bell, event: NotificationEvent): Bell {
  if (event.kind === 'created') {
    if (bell.all.items.some((item) => item.id === event.item.id)) return bell
    const unread = !event.item.read_at
    return {
      all: { items: merged([event.item], bell.all.items), total: bell.all.total + 1 },
      unread: unread
        ? { items: merged([event.item], bell.unread.items), total: bell.unread.total + 1 }
        : bell.unread,
      count: bell.count + (unread ? 1 : 0),
    }
  }
  if (event.kind === 'read') {
    const was = bell.all.items.find((item) => item.id === event.id)
    if (was?.read_at) return bell
    const inUnread = bell.unread.items.some((item) => item.id === event.id)
    return {
      all: {
        ...bell.all,
        items: bell.all.items.map((item) =>
          item.id === event.id ? { ...item, read_at: event.readAt, is_read: true } : item
        ),
      },
      unread: inUnread
        ? {
            items: bell.unread.items.filter((item) => item.id !== event.id),
            total: Math.max(0, bell.unread.total - 1),
          }
        : bell.unread,
      count: was || inUnread ? Math.max(0, bell.count - 1) : bell.count,
    }
  }
  const at = new Date().toISOString()
  return {
    all: {
      ...bell.all,
      items: bell.all.items.map((item) => (item.read_at ? item : { ...item, read_at: at, is_read: true })),
    },
    unread: EMPTY,
    count: event.unreadCount,
  }
}

/**
 * The bell, in the sidebar's bottom section, on every desk: the unread count, a
 * panel that slides out over the page, and a toast when a transfer comes in. Only
 * closers get notifications so far; everyone else finds the panel empty.
 */
export function NotificationBell({ collapsed, icon }: { collapsed: boolean; icon: ReactNode }) {
  const router = useRouter()
  const pathname = usePathname()
  const [bell, setBell] = useState<Bell>({ all: EMPTY, unread: EMPTY, count: 0 })
  // The page the panel was opened on: leaving it closes the panel, with no effect needed.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('unread')
  const [toast, setToast] = useState<NotificationItem | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [loading, setLoading] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  // Only the newest read is drawn, so a slow one can't replace it.
  const reads = useRef(0)
  const open = openOn !== null && openOn === pathname

  useEffect(
    () =>
      watchNotifications({
        // A reread keeps the older pages already shown, so scrolling isn't undone.
        onList: (list) =>
          setBell((was) => ({
            ...was,
            all: { items: merged(list.items, was.all.items), total: list.total },
            count: list.unread_count,
          })),
        onEvent: (event) => {
          setBell((was) => apply(was, event))
          // On the Queue the transfer is already in front of them.
          if (event.kind === 'created' && !onQueuePage(window.location.pathname)) setToast(event.item)
        },
        // The session has ended: SessionKeeper takes the tab to sign in.
        onError: () => {},
      }),
    []
  )

  /** Read a tab from `offset`: 0 replaces its list, more adds to it. */
  function read(which: Tab, offset: number) {
    const mine = ++reads.current
    setLoading(true)
    setProblem(null)
    withSession((token) => fetchNotifications(offset, token, which === 'unread'))
      .then((list) => {
        if (mine !== reads.current) return
        setBell((was) => ({
          ...was,
          [which]: {
            items: offset === 0 ? list.items : merged(was[which].items, list.items),
            total: list.total,
          },
          count: list.unread_count,
        }))
      })
      .catch(() => {
        if (mine === reads.current) setProblem('Could not load notifications. Try again.')
      })
      .finally(() => {
        if (mine === reads.current) setLoading(false)
      })
  }

  function toggle() {
    if (open) {
      setOpenOn(null)
      return
    }
    setNow(() => Date.now())
    setTab('unread')
    setOpenOn(pathname)
    read('unread', 0)
  }

  function pick(next: Tab) {
    if (next === tab) return
    setTab(next)
    read(next, 0)
  }

  function follow(item: NotificationItem) {
    setOpenOn(null)
    setToast(null)
    if (!item.read_at) {
      setBell((was) => apply(was, { kind: 'read', id: item.id, readAt: new Date().toISOString() }))
      void withSession((token) => markNotificationRead(item.id, token)).catch(() => {})
    }
    const href = NOTIFICATION_HREF[item.type]
    if (href) router.push(href)
  }

  function readAll() {
    setProblem(null)
    withSession(markAllNotificationsRead)
      .then((done) => setBell((was) => apply(was, { kind: 'read_all', unreadCount: done.unread_count })))
      .catch(() => setProblem('Could not mark them read. Try again.'))
  }

  const page = bell[tab]
  const more = page.items.length < page.total

  function scrolled(list: HTMLElement) {
    if (loading || !more) return
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - LOAD_AHEAD_PX) read(tab, page.items.length)
  }

  const label = bell.count ? `Notifications, ${bell.count} unread` : 'Notifications'
  // Beside the sidebar on a wide screen; over everything on a narrow one, where the sidebar is a drawer.
  const left = { xs: 0, lg: collapsed ? '64px' : '288px' }
  const toastHref = toast ? NOTIFICATION_HREF[toast.type] : undefined

  return (
    <>
      <button
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={collapsed ? label : undefined}
        className={`relative flex w-full items-center gap-3 rounded-lg py-2.5 text-sm font-medium text-ink transition hover:bg-slate/10 ${
          open ? 'bg-accent-soft' : ''
        } ${collapsed ? 'lg:justify-center lg:px-2 px-3' : 'justify-between px-3'}`}
      >
        <span className="flex items-center gap-3">
          <span className="flex-shrink-0 p-1">{icon}</span>
          <span className={collapsed ? 'lg:hidden' : ''}>Notifications</span>
        </span>
        {bell.count > 0 && (
          <>
            <span
              aria-hidden="true"
              className={`flex min-w-[32px] flex-shrink-0 items-center justify-center rounded-xl bg-signal-red px-3 py-1.5 text-xs font-semibold leading-none text-white ${
                collapsed ? 'lg:hidden' : ''
              }`}
            >
              {countLabel(bell.count)}
            </span>
            {collapsed && (
              <span
                aria-hidden="true"
                className="absolute right-2 top-2 hidden h-2.5 w-2.5 rounded-full bg-signal-red lg:block"
              />
            )}
          </>
        )}
      </button>

      <Drawer
        anchor="left"
        open={open}
        onClose={() => setOpenOn(null)}
        // The sidebar stays usable beside the panel, the bell included.
        disableEnforceFocus
        sx={{ left }}
        slotProps={{
          backdrop: { sx: { left, backgroundColor: 'rgba(28, 36, 48, 0.22)' } },
          paper: {
            role: 'dialog',
            'aria-label': 'Notifications',
            sx: {
              left,
              width: { xs: '100%', sm: 400 },
              maxWidth: '100vw',
              boxShadow: '12px 0 32px rgba(28, 36, 48, 0.16)',
            },
          },
        }}
      >
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-5">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-xl font-semibold text-ink">Notifications</h2>
              {bell.count > 0 && <span className="text-sm text-body-text">{bell.count} unread</span>}
            </div>
            <button
              type="button"
              onClick={() => setOpenOn(null)}
              aria-label="Close notifications"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-body-text transition hover:bg-slate/10"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 border-b-hairline border-light-grey px-5 pb-3">
            <div role="group" aria-label="Show" className="inline-flex gap-1 rounded-lg bg-shop-floor p-0.5">
              {(
                [
                  ['unread', bell.count ? `Unread (${countLabel(bell.count)})` : 'Unread'],
                  ['all', 'All'],
                ] as const
              ).map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={tab === value}
                  onClick={() => pick(value)}
                  className={`rounded-md px-3 py-1.5 text-sm font-medium ${
                    tab === value ? 'bg-white text-ink shadow-sm' : 'text-body-text hover:text-ink'
                  }`}
                >
                  {text}
                </button>
              ))}
            </div>
            {bell.count > 0 && (
              <MuiButton size="small" onClick={readAll}>
                Mark all read
              </MuiButton>
            )}
          </div>

          {problem && (
            <p role="alert" className="px-5 pt-3 text-sm text-signal-red">
              {problem}
            </p>
          )}

          <div
            className="min-h-0 flex-1 overflow-y-auto"
            onScroll={(event) => scrolled(event.currentTarget)}
            data-testid="notification-list"
          >
            {page.items.length === 0
              ? !loading && (
                  <p className="px-5 py-10 text-center text-sm text-body-text">
                    {tab === 'unread' ? 'Nothing unread.' : 'No notifications yet.'}
                  </p>
                )
              : byDay(page.items, now).map((group) => (
                  <section key={group.label} aria-label={group.label}>
                    <h3 className="px-5 pb-1.5 pt-3.5 text-xs font-semibold uppercase tracking-wide text-body-text">
                      {group.label}
                    </h3>
                    <ul>
                      {group.items.map((item) => {
                        const words = wording(item)
                        return (
                          <li key={item.id} className="border-b-hairline border-light-grey">
                            <button
                              type="button"
                              onClick={() => follow(item)}
                              className={`flex w-full items-start gap-3 px-5 py-3 text-left transition hover:bg-slate/10 ${
                                item.read_at ? '' : 'bg-accent-soft'
                              }`}
                            >
                              <span
                                aria-hidden="true"
                                className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${
                                  item.read_at ? 'bg-transparent' : 'bg-signal-red'
                                }`}
                              />
                              <span className="flex min-w-0 flex-col gap-0.5">
                                <span className="text-sm text-ink">
                                  {words.who && <strong className="font-semibold">{words.who}</strong>}
                                  {words.text}
                                  {!item.read_at && <span className="sr-only"> (unread)</span>}
                                </span>
                                {words.detail && (
                                  <span className="break-words text-sm text-body-text">{words.detail}</span>
                                )}
                                <span className="text-xs text-body-text" title={formatDateTime(item.created_at)}>
                                  {timeAgo(item.created_at, now)}
                                </span>
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
            {loading && <p className="px-5 py-4 text-center text-sm text-body-text">Loading…</p>}
            {!loading && tab === 'unread' && page.items.length > 0 && !more && (
              <p className="px-5 py-5 text-center text-sm text-body-text">
                That&apos;s everything unread. Older ones are under All.
              </p>
            )}
          </div>
        </div>
      </Drawer>

      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={TOAST_MS}
        onClose={(_event, reason) => {
          if (reason !== 'clickaway') setToast(null)
        }}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        message={
          toast ? (
            <span className="flex flex-col">
              <span className="font-medium">{toast.title}</span>
              {toast.body && <span className="text-sm opacity-90">{toast.body}</span>}
            </span>
          ) : undefined
        }
        action={
          toast && toastHref ? (
            <MuiButton size="small" color="inherit" onClick={() => follow(toast)}>
              Open queue
            </MuiButton>
          ) : undefined
        }
      />
    </>
  )
}
