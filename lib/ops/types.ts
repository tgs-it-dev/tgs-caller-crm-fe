/**
 * The security desk's API shapes, written by hand: the desk's routes are left
 * out of the OpenAPI document on purpose, so they are not in the generated
 * schema. The backend's `src/routers/ops.py` and `src/services/ops_desk.py`
 * are the source.
 */

export type IpInfo = {
  ip: string
  city: string | null
  region: string | null
  country: string | null
  country_name: string | null
  provider: string | null
  asn: number | null
  /** A hint, never a fact: the provider is on the hosting list. */
  possibly_vpn: boolean
  latitude: number | null
  longitude: number | null
  /** The desk's own nickname, keyed by the address or an IPv6 /64. */
  label: string | null
  label_key: string
}

export type BrowserInfo = {
  id: string
  kind: 'desktop' | 'phone' | 'tablet' | null
  os: string | null
  os_version: string | null
  browser: string | null
  model: string | null
  first_seen_at: string | null
  last_seen_at: string | null
}

export type PersonInfo = {
  id: string
  name: string
  username: string
  roles: string[]
  team: string | null
  active: boolean
}

export type SessionStatus = 'active' | 'idle' | 'ended'

export type SessionRow = {
  id: string
  person: PersonInfo | null
  browser: BrowserInfo | null
  first_ip: IpInfo | null
  last_ip: IpInfo | null
  started_via: 'login' | 'invite' | 'reset_link'
  started_at: string
  last_seen_at: string
  began_before_tracking: boolean
  status: SessionStatus
  /** Why it ended; `timed_out` when it simply stopped renewing. */
  reason: string | null
  ended_at: string | null
}

export type EventRow = {
  id: string
  at: string
  kind: string
  person: PersonInfo | null
  attempted_username: string | null
  session_id: string | null
  browser: BrowserInfo | null
  ip: IpInfo | null
  forwarded_chain: string | null
  user_agent: string | null
  os: string | null
  user_agent_browser: string | null
  from_audit_trail: boolean
}

export type Finding = {
  level: 'alert' | 'hint'
  type: string
  at: string
  user_ids: string[]
  device_ids: string[]
  ips: string[]
  session_ids: string[]
  evidence: Record<string, unknown>
}

/** Names for the ids findings carry. */
export type Lookup = {
  people: Record<string, PersonInfo | null>
  browsers: Record<string, BrowserInfo | null>
  ips: Record<string, IpInfo>
}

export type PossibleMatch = {
  browser: BrowserInfo
  kind: 'possible_match' | 'possibly_same_computer'
  matched: string[]
  differed: string[]
}

export type Overview = {
  from: string
  to: string
  active_now: number
  sign_ins: number
  failed_attempts: number
  new_browsers: number
  alerts: Finding[]
  hints: Finding[]
  active_sessions: SessionRow[]
  places: (IpInfo & { sessions: number })[]
  lookup: Lookup
}

export type PersonListItem = PersonInfo & {
  last_sign_in_at: string | null
  last_ip: IpInfo | null
  browsers: number
  active_sessions: number
  alerts_7d: number
  hints_7d: number
}

export type Page<T> = { total: number; items: T[] }

export type PersonDetail = {
  person: PersonInfo
  browsers: (Partial<BrowserInfo> & { id: string; first_used_at: string; last_used_at: string })[]
  networks: (IpInfo & { first_seen_at: string; last_seen_at: string; events: number })[]
  sessions: SessionRow[]
  events: EventRow[]
  findings_30d: Finding[]
  lookup: Lookup
}

export type SessionDetail = { session: SessionRow; events: EventRow[] }

export type BrowserListItem = BrowserInfo & {
  screen: Record<string, number> | null
  accounts: (PersonInfo | null)[]
  has_possible_matches: boolean
}

export type BrowserDetail = {
  browser: BrowserInfo
  details: Record<string, unknown>
  fingerprint: string | null
  hardware_hash: string | null
  accounts: (PersonInfo | null)[]
  sessions: SessionRow[]
  events: EventRow[]
  possible_matches: PossibleMatch[]
}

export type IpDetail = {
  ip: IpInfo
  label_set_by: string | null
  label_updated_at: string | null
  accounts: (PersonInfo | null)[]
  browsers: (BrowserInfo | null)[]
  sessions: SessionRow[]
  events: EventRow[]
}

export type DeskAccount = { id: string; username: string; name: string }
