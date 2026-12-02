import { AuthError, refreshTokens, revokeRefreshToken, type TokenResponse } from '@/lib/auth'
import { readApiError } from '@/lib/apiError'
import { apiUrl } from '@/lib/apiUrl'
import { waitForMocking } from '@/lib/mockReady'

/**
 * The security desk's own session and fetch.
 *
 * - A desk account signs in on the normal login page. Its access token carries
 *   `typ: "ops"`, which is how the login page tells it apart (`isDeskToken`).
 * - Its tokens live in sessionStorage, never in the CRM's localStorage or
 *   IndexedDB session: closing the browser signs the desk out, and a CRM
 *   session in the same browser is never touched.
 * - Renewal and sign-out go through the normal `/auth/refresh` and
 *   `/auth/logout`. sessionStorage belongs to one tab, so there is no other tab
 *   to race and no lock is needed.
 * - The desk's API answers every refusal as a plain 404. So a 404 asks
 *   `/ops/me` whether the session still stands before it is read as "not found".
 */

export const DESK_TOKEN_TYPE = 'ops'

const ACCESS_KEY = 'tgs_ops_access_token'
const REFRESH_KEY = 'tgs_ops_refresh_token'
const EXPIRES_KEY = 'tgs_ops_expires_at'
/** Fired on `window` whenever the desk session is stored or cleared. */
export const DESK_SESSION_CHANGED = 'tgs-ops:session-changed'

const RENEW_BEFORE_MS = 60_000

export class DeskSessionEnded extends Error {
  constructor() {
    super('The desk session has ended.')
  }
}

export class DeskNotFound extends Error {
  constructor() {
    super('Not found.')
  }
}

/** Whether an access token is a desk token. Reads the claims only; the API checks them. */
export function isDeskToken(accessToken: string): boolean {
  const part = accessToken.split('.')[1]
  if (!part) return false
  try {
    const padded = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')
    const claims = JSON.parse(atob(padded)) as { typ?: unknown }
    return claims.typ === DESK_TOKEN_TYPE
  } catch {
    return false
  }
}

function storage(): Storage | null {
  return typeof window === 'undefined' ? null : window.sessionStorage
}

function changed() {
  window.dispatchEvent(new Event(DESK_SESSION_CHANGED))
}

export function storeDeskSession(tokens: TokenResponse) {
  const store = storage()
  if (!store) return
  store.setItem(ACCESS_KEY, tokens.access_token)
  store.setItem(REFRESH_KEY, tokens.refresh_token)
  store.setItem(EXPIRES_KEY, String(Date.now() + tokens.expires_in_min * 60_000))
  changed()
}

export function readDeskToken(): string | null {
  return storage()?.getItem(ACCESS_KEY) ?? null
}

export function hasDeskSession(): boolean {
  const store = storage()
  return Boolean(store?.getItem(ACCESS_KEY) && store.getItem(REFRESH_KEY))
}

/** When the desk's access token expires, in epoch milliseconds, or null. */
export function deskExpiresAt(): number | null {
  const value = Number(storage()?.getItem(EXPIRES_KEY))
  return value > 0 ? value : null
}

export function clearDeskSession() {
  const store = storage()
  if (!store) return
  store.removeItem(ACCESS_KEY)
  store.removeItem(REFRESH_KEY)
  store.removeItem(EXPIRES_KEY)
  changed()
}

let renewing: Promise<boolean> | null = null

/**
 * Renew the desk's tokens, once however many callers ask. True when renewed.
 * A refused renewal ends the session; a network failure leaves it to try again.
 */
export function renewDeskSession(): Promise<boolean> {
  if (!renewing) {
    renewing = (async () => {
      const refresh = storage()?.getItem(REFRESH_KEY)
      if (!refresh) return false
      try {
        storeDeskSession(await refreshTokens(refresh))
        return true
      } catch (err) {
        if (err instanceof AuthError) clearDeskSession()
        return false
      }
    })().finally(() => {
      renewing = null
    })
  }
  return renewing
}

/** Renew when the access token is about to expire. Used by the keeper and every call. */
export async function keepDeskSessionFresh(): Promise<void> {
  const expiresAt = deskExpiresAt()
  if (expiresAt !== null && expiresAt - RENEW_BEFORE_MS <= Date.now()) await renewDeskSession()
}

/** Sign out at once here, then end the session on the server without waiting. */
export function signOutDesk() {
  const refresh = storage()?.getItem(REFRESH_KEY)
  clearDeskSession()
  if (refresh) void revokeRefreshToken(refresh).catch(() => undefined)
}

function send(path: string, init?: { method?: string; body?: unknown }): Promise<Response> {
  const token = readDeskToken()
  return fetch(apiUrl(path), {
    method: init?.method ?? 'GET',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
}

async function sessionStands(path: string): Promise<boolean> {
  if (path === '/ops/me') return false
  return (await send('/ops/me')).ok
}

/**
 * Call the desk's API. Throws `DeskSessionEnded` when the session is over (the
 * caller sends the tab to /login), `DeskNotFound` for a real 404, and an Error
 * with the API's message for anything else.
 */
export async function deskFetch<T>(
  path: string,
  init?: { method?: string; body?: unknown }
): Promise<T> {
  await waitForMocking()
  if (!hasDeskSession()) throw new DeskSessionEnded()
  await keepDeskSessionFresh()

  let res = await send(path, init)
  if (res.status === 404 && !(await sessionStands(path))) {
    // The token may only have expired: renew once and ask again.
    if (!(await renewDeskSession())) {
      clearDeskSession()
      throw new DeskSessionEnded()
    }
    res = await send(path, init)
    if (res.status === 404 && !(await sessionStands(path))) {
      clearDeskSession()
      throw new DeskSessionEnded()
    }
  }
  if (res.status === 404) throw new DeskNotFound()
  if (!res.ok) throw new Error((await readApiError(res)).message)
  return (await res.json()) as T
}
