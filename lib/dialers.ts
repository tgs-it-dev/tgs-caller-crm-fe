import { apiUrl } from '@/lib/apiUrl'
import { AuthError, authError } from '@/lib/auth'
import { saveBlob } from '@/lib/dataImports'
import type { components } from '@/lib/generated/schema'
import { dialerToday, triggerSync } from '@/lib/vicidialStats'

// The client's dialers, and whose dialer user ID is whose: `/admin/dialers/*`,
// a Super Admin's (`stats.vicidial.config`). One agent has one dialer and one
// ID on it. A dialer's password goes to the API and never comes back.

type Schemas = components['schemas']

export type DialerItem = Schemas['DialerItem']
export type DialerList = Schemas['DialerListResponse']
export type NewDialer = Schemas['CreateDialerRequest']
export type DialerPatch = Schemas['UpdateDialerRequest']
export type DialerTest = Schemas['TestDialerResponse']
export type DialerLink = Schemas['DialerLink']
export type LinkedAgent = Schemas['AgentItem']
export type LinkChange = Schemas['AgentLinkChange']
export type LinkReason = NonNullable<LinkChange['reason']>
export type KnownId = Schemas['KnownId']
export type UnlinkedId = Schemas['UnlinkedId']
export type LinkFileCheck = Schemas['LinkFileCheck']

export const AGENTS_PAGE = 20

export type AgentFilters = {
  dialerId: string
  teamId: string
  linked: '' | 'true' | 'false'
  search: string
  offset: number
}

async function call(path: string, token: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(apiUrl(`/admin/dialers${path}`), {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      // A file sets its own, boundary included.
      ...(typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}),
    },
  })
  if (!res.ok) throw await authError(res)
  return res
}

async function json<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  return (await call(path, token, init)).json() as Promise<T>
}

const send = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const listDialers = (token: string) => json<DialerList>('', token)

/** Signs in to the dialer and looks round it. Nothing is saved, and nothing on it changes. */
export const testDialer = (body: Schemas['TestDialerRequest'], token: string) =>
  json<DialerTest>('/test', token, send('POST', body))

export const addDialer = (body: NewDialer, token: string) => json<DialerItem>('', token, send('POST', body))

export const updateDialer = (id: string, body: DialerPatch, token: string) =>
  json<DialerItem>(`/${id}`, token, send('PATCH', body))

/** Brings a dialer's calls in now: all it should have if none ever came, or the last few days. */
export const syncDialer = (dialer: DialerItem, token: string) =>
  triggerSync(
    { start: dialer.last_synced_at ? daysBack(3) : dialer.history_from, end: dialerToday() },
    dialer.id,
    token
  )

export function listAgents(filters: AgentFilters, token: string, signal?: AbortSignal) {
  const query = new URLSearchParams({ limit: String(AGENTS_PAGE), offset: String(filters.offset) })
  if (filters.dialerId) query.set('dialer_id', filters.dialerId)
  if (filters.teamId) query.set('team_id', filters.teamId)
  if (filters.linked) query.set('linked', filters.linked)
  if (filters.search.trim()) query.set('search', filters.search.trim())
  return json<Schemas['AgentListResponse']>(`/agents?${query}`, token, { signal })
}

/** All of them or none. */
export const saveLinks = (changes: LinkChange[], token: string) =>
  json<Schemas['SaveLinksResponse']>('/agents', token, send('PUT', { changes }))

/** Dialer users taking calls that belong to nobody in the CRM. */
export const listUnlinked = async (token: string) =>
  (await json<Schemas['UnlinkedResponse']>('/unlinked', token)).items

/** Every ID seen on one dialer, for the search box. */
export const listKnownIds = async (dialerId: string, token: string) =>
  (await json<Schemas['KnownIdsResponse']>(`/${dialerId}/ids`, token)).items

export async function ignoreId(dialerId: string, vicidialUserId: string, token: string): Promise<void> {
  await call(`/${dialerId}/ignored/${encodeURIComponent(vicidialUserId)}`, token, send('PUT', { ignored: true }))
}

/** Saves the list of everyone and their IDs, as an Excel file to fill in and upload. */
export async function downloadLinkFile(token: string): Promise<void> {
  saveBlob(await (await call('/agents/file', token)).blob(), 'dialer-user-ids.xlsx')
}

function withFile(file: File, answer: LinkAnswer | null = null): RequestInit {
  const form = new FormData()
  form.append('file', file)
  if (answer) {
    form.append('reason', answer.reason)
    if (answer.reason === 'moved') form.append('moved_on', answer.movedOn)
  }
  return { method: 'POST', body: form }
}

export const checkLinkFile = (file: File, token: string) =>
  json<LinkFileCheck>('/agents/file/check', token, withFile(file))

export const saveLinkFile = (file: File, answer: LinkAnswer | null, token: string) =>
  json<LinkFileCheck>('/agents/file', token, withFile(file, answer))

/** Why somebody's ID is changing: they moved on a day, or the old one was never theirs. */
export type LinkAnswer = { reason: LinkReason; movedOn: string }

export const answerFields = (answer: LinkAnswer | null): Pick<LinkChange, 'reason' | 'moved_on'> =>
  answer === null
    ? {}
    : answer.reason === 'moved'
      ? { reason: 'moved', moved_on: answer.movedOn }
      : { reason: 'correction' }

/** The first day to bring in, for the last `count` days with today counted. */
export function daysBack(count: number): string {
  const day = new Date(`${dialerToday()}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() - (count - 1))
  return day.toISOString().slice(0, 10)
}

/** What went wrong with a dialer, for a person: what it is, and what to do. */
export function dialerTrouble(code: string | null): { problem: string; fix: string; firewall?: boolean } {
  switch (code) {
    case 'stats.vicidial.transport_error':
    case 'stats.vicidial.circuit_open':
      return {
        problem: 'The dialer did not answer.',
        fix: 'Its firewall may not know our server. In VICIdial, open Admin, IP Lists, ViciWhite, and add this address on a new line:',
        firewall: true,
      }
    case 'stats.vicidial.auth_failed':
      return { problem: 'The dialer refused the sign-in.', fix: 'Check the username and password.' }
    case 'stats.vicidial.api_error':
      return {
        problem: 'The dialer refused to show its reports.',
        fix: 'In VICIdial, give this user "View Reports" and API access.',
      }
    case 'stats.vicidial.http_error':
    case 'stats.vicidial.parse_error':
      return {
        problem: 'Something answered, but not as a dialer does.',
        fix: "Check the address. It is the dialer's web address, such as https://dialer.example.com.",
      }
    case 'dialers.unconfigured':
      return {
        problem: 'The sync service has no encryption key, so it can not open the saved password.',
        fix: 'Whoever runs our server needs to set DIALER_ENCRYPTION_KEY and restart the sync service.',
      }
    case 'dialers.password_unreadable':
      return { problem: 'The saved password can no longer be read.', fix: 'Edit the dialer and enter it again.' }
    case 'dialer.address_not_allowed':
      return { problem: 'That address can not be used.', fix: "Use the dialer's public https address." }
    default:
      return { problem: 'The last sync did not work.', fix: 'It tries again every 15 minutes.' }
  }
}

/** A failed save or read, in words. */
export function dialerRefusal(err: unknown): string {
  if (!(err instanceof AuthError)) return 'Something went wrong. Try again in a moment.'
  if (err.status === 401) return 'Your session has ended. Please sign in again.'
  if (err.status === 403) return 'You no longer have access to the dialers.'
  if (err.code === 'dialer.not_found') return 'That dialer is not here any more. Reload the page.'
  if (err.code === 'user.not_found') return 'Somebody in these changes is not here any more. Reload the page.'
  return err.message
}
