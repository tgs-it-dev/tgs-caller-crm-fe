import type { BrowserInfo, Finding, IpInfo, Lookup, PersonInfo, PossibleMatch } from '@/lib/ops/types'

/**
 * Words and times for the security desk.
 *
 * The desk sits outside the CRM's providers, so it has no CRM user and no saved
 * zone: times are drawn in the viewer's own zone, which the header names once.
 */

export function viewerZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

/** "EDT", "PKT" or "GMT+5" for the viewer's zone right now. */
export function viewerZoneName(at: Date = new Date()): string {
  const zone = viewerZone()
  if (zone === 'Asia/Karachi') return 'PKT'
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'short' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')
  return part?.value ?? zone
}

/** "Dec 2, 2026, 2:14 PM" in the viewer's zone, or a dash. */
export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return '-'
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

/** "Karachi, Pakistan", or what part of it is known, or null. */
export function placeName(ip: Pick<IpInfo, 'city' | 'country_name' | 'country'> | null): string | null {
  if (!ip) return null
  const parts = [ip.city, ip.country_name ?? ip.country].filter(Boolean)
  return parts.length ? parts.join(', ') : null
}

/** An OpenStreetMap link at an IP's approximate point, opened only when clicked. */
export function mapLink(ip: Pick<IpInfo, 'latitude' | 'longitude'>): string | null {
  if (ip.latitude == null || ip.longitude == null) return null
  const lat = ip.latitude.toFixed(4)
  const lon = ip.longitude.toFixed(4)
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=11/${lat}/${lon}`
}

/** "Chrome 131 on Windows 11", "Safari on iOS 18.1", or "Unknown browser". */
export function browserName(browser: Partial<BrowserInfo> | null | undefined): string {
  if (!browser) return 'Unknown browser'
  const os = [browser.os, browser.os_version].filter(Boolean).join(' ')
  const name = browser.browser ?? 'Unknown browser'
  return os ? `${name} on ${os}` : name
}

export const KIND_LABEL: Record<string, string> = {
  desktop: 'Computer',
  phone: 'Phone',
  tablet: 'Tablet',
}

export const EVENT_LABEL: Record<string, string> = {
  login_succeeded: 'Signed in',
  login_failed: 'Failed sign-in',
  signed_in_by_invite: 'Signed in from an invite',
  signed_in_by_reset_link: 'Signed in from a reset link',
  session_refreshed: 'Session renewed',
  refresh_failed: 'Renewal refused',
  password_changed: 'Changed password',
  logout: 'Signed out',
  reset_requested: 'Asked for a reset link',
  reuse_detected: 'Old token used again',
}

export const END_REASON_LABEL: Record<string, string> = {
  logout: 'Signed out',
  replaced: 'Signed in again in this browser',
  password_reset: 'Password reset',
  password_changed: 'Password changed',
  password_set_by_admin: 'Password set by a Super Admin',
  deactivated: 'Account deactivated',
  reuse_detected: 'Old token used again, every session ended',
  revoked: 'Ended',
  timed_out: 'Timed out',
}

export const STARTED_VIA_LABEL: Record<string, string> = {
  login: 'Login page',
  invite: 'Invite link',
  reset_link: 'Reset link',
}

/** The traits a possible match compares, in words. */
export const TRAIT_LABEL: Record<string, string> = {
  platform: 'platform',
  gpu: 'graphics card',
  screen: 'screen',
  cores: 'processor cores',
  memory: 'memory',
  timezone: 'time zone',
  languages: 'languages',
  fonts: 'fonts',
  canvas_hash: 'drawing test',
  webgl_hash: '3D drawing test',
  audio_hash: 'audio test',
}

export function traitList(names: string[]): string {
  const words = names.map((n) => TRAIT_LABEL[n] ?? n)
  if (words.length <= 1) return words.join('')
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** "Possible match: same graphics card and screen. Different device ID..." */
export function matchSentence(match: PossibleMatch): string {
  const lead =
    match.kind === 'possible_match'
      ? 'Possible match, maybe this browser before its data was cleared.'
      : 'Possibly the same computer, in another browser.'
  const same = match.matched.length ? ` Same ${traitList(match.matched)}.` : ''
  const differ = match.differed.length ? ` Different ${traitList(match.differed)}.` : ''
  return `${lead}${same}${differ} Different device ID, so this is never treated as the same browser.`
}

function person(lookup: Lookup, id: string | undefined): string {
  const found = id ? lookup.people[id] : null
  return found ? found.name : 'an account'
}

function personList(lookup: Lookup, ids: string[]): string {
  const names = ids.map((id) => person(lookup, id))
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** One line saying what a finding is. Hints are worded as possibilities. */
export function findingTitle(finding: Finding, lookup: Lookup): string {
  const e = finding.evidence
  const first = finding.user_ids[0]
  switch (finding.type) {
    case 'concurrent_sessions': {
      const where = e.different_browsers
        ? 'in two different browsers'
        : e.unknown_browser
          ? 'one of them in an unknown browser'
          : 'in the same browser'
      const ips = e.different_ips ? ', from different IPs' : ''
      return `${person(lookup, first)} had two sessions at once, ${where}${ips}`
    }
    case 'shared_browser':
      return `One browser was used by ${e.accounts ?? finding.user_ids.length} accounts: ${personList(lookup, finding.user_ids)}`
    case 'failed_burst_ip':
      return `${e.count} failed sign-ins from ${e.key} within 10 minutes`
    case 'failed_burst_username':
      return `${e.count} failed sign-ins for "${e.key}" within 10 minutes`
    case 'tried_other_account': {
      const target = typeof e.target_user_id === 'string' ? e.target_user_id : undefined
      const owners = Array.isArray(e.browser_user_ids) ? (e.browser_user_ids as string[]) : []
      return `A browser used by ${personList(lookup, owners)} tried to sign in as ${person(lookup, target)}`
    }
    case 'new_browser': {
      const matches = Array.isArray(e.possible_matches) ? e.possible_matches.length : 0
      return `${person(lookup, first)} used a new browser${matches ? ', with a possible match to an earlier one' : ''}`
    }
    case 'possibly_same_computer':
      return `Possibly the same computer: ${finding.device_ids.length} browsers share the same hardware`
    case 'possibly_vpn': {
      const ip = finding.ips[0]
      const provider = ip ? lookup.ips[ip]?.provider : null
      return `${person(lookup, first)} signed in from a hosting provider${provider ? ` (${provider})` : ''}, possibly a VPN`
    }
    case 'new_place':
      return `${person(lookup, first)} signed in from a new place: ${[e.city, e.country].filter(Boolean).join(', ')} (approximate)`
    case 'timezone_mismatch':
      return `${person(lookup, first)}'s browser is set to ${e.timezone}, but the IP is in ${e.ip_country}`
    default:
      return finding.type.replace(/_/g, ' ')
  }
}

/** The plain-words meaning of a hint, shown with its evidence. */
export const HINT_MEANING: Record<string, string> = {
  new_browser:
    'A device ID this account had not used before. It may be a new browser, a private window, or this browser after its data was cleared.',
  possibly_same_computer:
    'Two browsers report the same hardware. They may be two browsers on one computer, or two identical computers.',
  possibly_vpn:
    'The IP belongs to a hosting company rather than a home or mobile network. Offices and carriers sometimes route through these too.',
  new_place:
    'A city or country this account had not signed in from before. Locations from an IP are approximate, often the provider\'s nearest hub.',
  timezone_mismatch:
    'The browser\'s time zone and the IP\'s country disagree. It can mean a VPN, travel, or a computer set to another zone.',
}

export function personLabel(p: PersonInfo | null | undefined): string {
  return p ? p.name : 'Unknown account'
}
