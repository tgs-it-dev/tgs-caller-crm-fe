import { rest } from 'msw'
import type {
  BrowserInfo,
  EventRow,
  Finding,
  IpInfo,
  Lookup,
  PersonInfo,
  PossibleMatch,
  SessionRow,
} from '../lib/ops/types'

/**
 * The security desk in mock mode: a desk account on the normal login, and the
 * `/ops` routes over seeded data built relative to now, so the overview always
 * has today's sessions, alerts and hints. Kept out of handlers.ts, which only
 * calls the three sign-in helpers below and spreads `opsHandlers`.
 *
 * Signs in as `sec.desk` / `password1`. Like the API, every `/ops` call without
 * a desk token is a plain 404.
 */

const DESK_ACCOUNT = { id: 'desk-1', username: 'sec.desk', name: 'Security One', password: 'password1' }
const NOT_FOUND = { detail: 'Not Found', code: 'not_found' }

const DESK_ACCESS = new Set<string>()
const DESK_REFRESH = new Set<string>()
let deskSerial = 0

function base64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function issueDeskTokens() {
  deskSerial += 1
  // Shaped like a JWT so the login page can read `typ`, as it does for the API's.
  const access = [
    base64Url(JSON.stringify({ alg: 'none', typ: 'JWT' })),
    base64Url(JSON.stringify({ sub: DESK_ACCOUNT.id, typ: 'ops', n: deskSerial })),
    'mock',
  ].join('.')
  const refresh = `mock-desk-refresh-${deskSerial}`
  DESK_ACCESS.add(access)
  DESK_REFRESH.add(refresh)
  return { access_token: access, refresh_token: refresh, token_type: 'bearer' as const, expires_in_min: 15 }
}

/** Tried by the mock login only after the CRM check fails, as the API does. */
export function deskLogin(username: unknown, password: unknown) {
  const name = String(username ?? '').trim().toLowerCase()
  return name === DESK_ACCOUNT.username && password === DESK_ACCOUNT.password ? issueDeskTokens() : null
}

export function deskRefresh(refreshToken: string) {
  if (!DESK_REFRESH.has(refreshToken)) return null
  DESK_REFRESH.delete(refreshToken)
  return issueDeskTokens()
}

export function deskLogout(refreshToken: string) {
  DESK_REFRESH.delete(refreshToken)
}

function isDesk(authorization: string | null): boolean {
  return DESK_ACCESS.has((authorization || '').replace(/^Bearer\s+/i, ''))
}

// --- seed ---

const NOW = Date.now()
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString()

type MockBrowser = BrowserInfo & {
  fingerprint: string
  hardware_hash: string
  details: Record<string, unknown>
}

const FONTS = ['Arial', 'Calibri', 'Cambria', 'Consolas', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana']

function windowsDetails(extra: Record<string, unknown>): Record<string, unknown> {
  return {
    screen: { w: 1920, h: 1080, avail_w: 1920, avail_h: 1040, dpr: 1, depth: 24 },
    window: { w: 1903, h: 937 },
    cores: 8,
    memory: 8,
    gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    gpu_vendor: 'Google Inc. (Intel)',
    touch_points: 0,
    timezone: 'Asia/Karachi',
    utc_offset: 300,
    languages: ['en-US', 'en'],
    keyboard: 'qwertyazm',
    connection: { effective_type: '4g', downlink: 10, rtt: 50 },
    display: { gamut: 'srgb', hdr: false, dark: false, reduced_motion: false, orientation: 'landscape-primary' },
    cookies: true,
    dnt: false,
    pdf: true,
    storage_quota: 120_000,
    webdriver: false,
    fonts: FONTS,
    canvas_hash: 'a3f1c2d4e5b6a7980112233445566778',
    webgl_hash: 'b4e2d3c5f6a7b8091223344556677889',
    audio_hash: 'c5f3e4d6a7b8c90a2334455667788990',
    page: '/login',
    ...extra,
  }
}

const BROWSERS: MockBrowser[] = [
  {
    id: 'b-1', kind: 'desktop', os: 'Windows', os_version: '11', browser: 'Chrome 131', model: null,
    first_seen_at: ago(60 * 24 * 20), last_seen_at: ago(4), fingerprint: 'f1a1', hardware_hash: 'h1h1',
    details: windowsDetails({ ua_ch: { platform: 'Windows', platform_version: '15.0.0', mobile: false, architecture: 'x86', bitness: '64', browser_version: 'Google Chrome 131.0.6778.86' } }),
  },
  {
    id: 'b-2', kind: 'desktop', os: 'Windows', os_version: '11', browser: 'Edge 131', model: null,
    first_seen_at: ago(60 * 24 * 12), last_seen_at: ago(60 * 24 * 3), fingerprint: 'f2b2', hardware_hash: 'h1h1',
    details: windowsDetails({
      canvas_hash: 'd6a4f5e7b8c9d0a1b2c3d4e5f6a7b8c9',
      audio_hash: 'e7b5a6f8c9d0e1b2c3d4e5f6a7b8c9d0',
      ua_ch: { platform: 'Windows', platform_version: '15.0.0', mobile: false, browser_version: 'Microsoft Edge 131.0.2903.70' },
    }),
  },
  {
    id: 'b-3', kind: 'phone', os: 'Android', os_version: '14.0', browser: 'Chrome Mobile 130', model: 'SM-A546E',
    first_seen_at: ago(60 * 24 * 9), last_seen_at: ago(30), fingerprint: 'f3c3', hardware_hash: 'h2h2',
    details: {
      screen: { w: 412, h: 915, dpr: 2.625, depth: 24 }, window: { w: 412, h: 815 }, cores: 8, memory: 8,
      gpu: 'Mali-G68', touch_points: 5, timezone: 'Asia/Karachi', utc_offset: 300, languages: ['en-GB', 'ur-PK'],
      connection: { type: 'cellular', effective_type: '4g', downlink: 6.5, rtt: 100 },
      display: { gamut: 'p3', dark: true, orientation: 'portrait-primary' },
      ua_ch: { platform: 'Android', platform_version: '14.0.0', model: 'SM-A546E', mobile: true },
      cookies: true, pdf: false, webdriver: false, page: '/login',
    },
  },
  {
    id: 'b-4', kind: 'phone', os: 'iOS', os_version: null, browser: 'Mobile Safari 18', model: null,
    first_seen_at: ago(60 * 24 * 6), last_seen_at: ago(40), fingerprint: 'f4d4', hardware_hash: 'h3h3',
    details: {
      screen: { w: 390, h: 844, dpr: 3, depth: 24 }, window: { w: 390, h: 664 }, cores: 6, touch_points: 5,
      timezone: 'Asia/Karachi', utc_offset: 300, languages: ['en-US'], cookies: true, pdf: true, webdriver: false,
      gpu: 'Apple GPU', page: '/login',
    },
  },
  {
    id: 'b-5', kind: 'desktop', os: 'Windows', os_version: '10', browser: 'Chrome 131', model: null,
    first_seen_at: ago(50), last_seen_at: ago(6), fingerprint: 'f1a1', hardware_hash: 'h5h5',
    details: windowsDetails({
      screen: { w: 1366, h: 768, avail_w: 1366, avail_h: 728, dpr: 1, depth: 24 },
      ua_ch: { platform: 'Windows', platform_version: '10.0.0', mobile: false, browser_version: 'Google Chrome 131.0.6778.86' },
    }),
  },
  {
    id: 'b-6', kind: 'desktop', os: 'Windows', os_version: '11', browser: 'Chrome 131', model: null,
    first_seen_at: ago(60 * 24 * 15), last_seen_at: ago(60 * 3.5), fingerprint: 'f6e6', hardware_hash: 'h6h6',
    details: windowsDetails({ gpu: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650)', canvas_hash: 'f8c6b7a9d0e1f2a3b4c5d6e7f8a9b0c1' }),
  },
]

const IPS: Omit<IpInfo, 'label'>[] = [
  { ip: '39.40.12.7', city: 'Karachi', region: 'Sindh', country: 'PK', country_name: 'Pakistan', provider: 'Pakistan Telecommunication Company', asn: 17557, possibly_vpn: false, latitude: 24.8608, longitude: 67.0104, label_key: '39.40.12.7' },
  { ip: '111.88.20.4', city: 'Lahore', region: 'Punjab', country: 'PK', country_name: 'Pakistan', provider: 'Nayatel', asn: 23674, possibly_vpn: false, latitude: 31.5497, longitude: 74.3436, label_key: '111.88.20.4' },
  { ip: '203.0.113.50', city: 'Frankfurt am Main', region: 'Hesse', country: 'DE', country_name: 'Germany', provider: 'DigitalOcean, LLC', asn: 14061, possibly_vpn: true, latitude: 50.1109, longitude: 8.6821, label_key: '203.0.113.50' },
  { ip: '2400:adc1:1a2b:3c00::17', city: 'Karachi', region: 'Sindh', country: 'PK', country_name: 'Pakistan', provider: 'Jazz', asn: 59257, possibly_vpn: false, latitude: 24.8608, longitude: 67.0104, label_key: '2400:adc1:1a2b:3c00::/64' },
  { ip: '98.32.10.4', city: 'Dallas', region: 'Texas', country: 'US', country_name: 'United States', provider: 'Charter Communications', asn: 11427, possibly_vpn: false, latitude: 32.7767, longitude: -96.797, label_key: '98.32.10.4' },
]

const LABELS = new Map<string, { label: string; set_by: string; updated_at: string }>([
  ['39.40.12.7', { label: 'Office main line', set_by: DESK_ACCOUNT.name, updated_at: ago(60 * 24 * 4) }],
])

type MockSession = {
  id: string
  user: string
  device: string | null
  first_ip: string
  last_ip: string
  started_via: SessionRow['started_via']
  started_at: string
  last_seen_at: string
  ended_at: string | null
  end_reason: string | null
  began_before_tracking: boolean
  /** A refresh token still live: idle rather than timed out when quiet. */
  live: boolean
}

const SESSIONS: MockSession[] = [
  { id: 's-1', user: '1', device: 'b-1', first_ip: '39.40.12.7', last_ip: '39.40.12.7', started_via: 'login', started_at: ago(180), last_seen_at: ago(4), ended_at: null, end_reason: null, began_before_tracking: false, live: true },
  { id: 's-2', user: '1', device: 'b-5', first_ip: '111.88.20.4', last_ip: '111.88.20.4', started_via: 'login', started_at: ago(50), last_seen_at: ago(6), ended_at: null, end_reason: null, began_before_tracking: false, live: true },
  { id: 's-3', user: '2', device: 'b-3', first_ip: '2400:adc1:1a2b:3c00::17', last_ip: '2400:adc1:1a2b:3c00::17', started_via: 'login', started_at: ago(120), last_seen_at: ago(30), ended_at: null, end_reason: null, began_before_tracking: false, live: true },
  { id: 's-4', user: '3', device: 'b-4', first_ip: '203.0.113.50', last_ip: '203.0.113.50', started_via: 'login', started_at: ago(90), last_seen_at: ago(40), ended_at: ago(40), end_reason: 'logout', began_before_tracking: false, live: false },
  { id: 's-5', user: '7', device: 'b-6', first_ip: '39.40.12.7', last_ip: '39.40.12.7', started_via: 'login', started_at: ago(300), last_seen_at: ago(240), ended_at: null, end_reason: null, began_before_tracking: false, live: false },
  { id: 's-6', user: '2', device: 'b-6', first_ip: '39.40.12.7', last_ip: '39.40.12.7', started_via: 'login', started_at: ago(235), last_seen_at: ago(210), ended_at: ago(210), end_reason: 'logout', began_before_tracking: false, live: false },
  { id: 's-7', user: '8', device: null, first_ip: '98.32.10.4', last_ip: '98.32.10.4', started_via: 'login', started_at: ago(60 * 20), last_seen_at: ago(10), ended_at: null, end_reason: null, began_before_tracking: true, live: true },
  { id: 's-8', user: '1', device: 'b-1', first_ip: '39.40.12.7', last_ip: '39.40.12.7', started_via: 'login', started_at: ago(60 * 26), last_seen_at: ago(60 * 18), ended_at: ago(60 * 18), end_reason: 'logout', began_before_tracking: false, live: false },
  { id: 's-9', user: '5', device: 'b-2', first_ip: '39.40.12.7', last_ip: '39.40.12.7', started_via: 'reset_link', started_at: ago(60 * 24 * 3 + 60), last_seen_at: ago(60 * 24 * 3), ended_at: ago(60 * 24 * 3), end_reason: 'deactivated', began_before_tracking: false, live: false },
]

type MockEvent = {
  id: string
  at: string
  kind: string
  user: string | null
  attempted: string | null
  session: string | null
  device: string | null
  ip: string
  from_audit: boolean
}

const EVENTS: MockEvent[] = []
let eventSerial = 0
function addEvent(event: Omit<MockEvent, 'id'>) {
  eventSerial += 1
  EVENTS.push({ id: `e-${eventSerial}`, ...event })
}

for (const s of SESSIONS) {
  const kind = s.started_via === 'reset_link' ? 'signed_in_by_reset_link' : s.started_via === 'invite' ? 'signed_in_by_invite' : 'login_succeeded'
  if (!s.began_before_tracking) {
    addEvent({ at: s.started_at, kind, user: s.user, attempted: null, session: s.id, device: s.device, ip: s.first_ip, from_audit: false })
  }
  // A renewal every 15 minutes or so, at most six per session.
  const start = new Date(s.started_at).getTime()
  const last = new Date(s.last_seen_at).getTime()
  const step = Math.max(15 * 60_000, (last - start) / 6)
  for (let t = start + step; t <= last; t += step) {
    addEvent({ at: new Date(t).toISOString(), kind: 'session_refreshed', user: s.user, attempted: null, session: s.id, device: s.device, ip: s.last_ip, from_audit: false })
  }
  if (s.end_reason === 'logout' && s.ended_at) {
    addEvent({ at: s.ended_at, kind: 'logout', user: s.user, attempted: null, session: s.id, device: s.device, ip: s.last_ip, from_audit: false })
  }
}
// Six failed sign-ins for "admin" from a hosting address, no device ID: a script.
for (let i = 0; i < 6; i += 1) {
  addEvent({ at: ago(70 - i), kind: 'login_failed', user: null, attempted: 'admin', session: null, device: null, ip: '203.0.113.50', from_audit: false })
}
// Bea's browser trying Ana's username.
addEvent({ at: ago(250), kind: 'login_failed', user: null, attempted: 'admin', session: null, device: 'b-6', ip: '39.40.12.7', from_audit: false })
addEvent({ at: ago(95), kind: 'reset_requested', user: '1', attempted: null, session: null, device: 'b-1', ip: '39.40.12.7', from_audit: false })
addEvent({ at: ago(60 * 24 * 10), kind: 'login_succeeded', user: '8', attempted: null, session: null, device: null, ip: '98.32.10.4', from_audit: true })
EVENTS.sort((a, b) => (a.at < b.at ? 1 : -1))

function compare(a: MockBrowser, b: MockBrowser): Pick<PossibleMatch, 'matched' | 'differed'> {
  const traits: [string, (x: MockBrowser) => unknown][] = [
    ['platform', (x) => (x.details.ua_ch as { platform?: string } | undefined)?.platform],
    ['gpu', (x) => x.details.gpu],
    ['screen', (x) => JSON.stringify(x.details.screen)],
    ['cores', (x) => x.details.cores],
    ['memory', (x) => x.details.memory],
    ['timezone', (x) => x.details.timezone],
    ['languages', (x) => JSON.stringify(x.details.languages)],
    ['fonts', (x) => JSON.stringify(x.details.fonts)],
    ['canvas_hash', (x) => x.details.canvas_hash],
    ['webgl_hash', (x) => x.details.webgl_hash],
    ['audio_hash', (x) => x.details.audio_hash],
  ]
  const matched: string[] = []
  const differed: string[] = []
  for (const [name, read] of traits) {
    const left = read(a)
    const right = read(b)
    if (left === undefined || right === undefined) continue
    ;(left === right ? matched : differed).push(name)
  }
  return { matched, differed }
}

function possibleMatches(device: MockBrowser): PossibleMatch[] {
  return BROWSERS.filter(
    (o) => o.id !== device.id && (o.fingerprint === device.fingerprint || o.hardware_hash === device.hardware_hash)
  ).map((o) => ({
    browser: browserInfo(o),
    kind: o.fingerprint === device.fingerprint ? 'possible_match' : 'possibly_same_computer',
    ...compare(device, o),
  }))
}

function finding(level: Finding['level'], type: string, at: string, parts: Partial<Finding>): Finding {
  return { level, type, at, user_ids: [], device_ids: [], ips: [], session_ids: [], evidence: {}, ...parts }
}

function findings(): Finding[] {
  const b = (id: string) => BROWSERS.find((x) => x.id === id) as MockBrowser
  return [
    finding('alert', 'concurrent_sessions', ago(50), {
      user_ids: ['1'], device_ids: ['b-1', 'b-5'], ips: ['39.40.12.7', '111.88.20.4'], session_ids: ['s-1', 's-2'],
      evidence: { different_browsers: true, unknown_browser: false, different_ips: true, overlap_from: ago(50), overlap_to: ago(6) },
    }),
    finding('alert', 'failed_burst_ip', ago(65), {
      ips: ['203.0.113.50'],
      evidence: { key: '203.0.113.50', count: 6, from: ago(70), to: ago(65), no_device_id: true },
    }),
    finding('alert', 'failed_burst_username', ago(65), {
      ips: ['203.0.113.50'],
      evidence: { key: 'admin', count: 6, from: ago(70), to: ago(65), no_device_id: true },
    }),
    finding('alert', 'shared_browser', ago(235), { user_ids: ['2', '7'], device_ids: ['b-6'], evidence: { accounts: 2 } }),
    finding('alert', 'tried_other_account', ago(250), {
      user_ids: ['2', '3', '7'], device_ids: ['b-6'], ips: ['39.40.12.7'],
      evidence: { target_user_id: '3', browser_user_ids: ['2', '7'] },
    }),
    finding('hint', 'new_browser', ago(50), {
      user_ids: ['1'], device_ids: ['b-5'], evidence: { possible_matches: possibleMatches(b('b-5')) },
    }),
    finding('hint', 'possibly_same_computer', ago(60 * 24 * 3), {
      device_ids: ['b-1', 'b-2'], evidence: { comparison: compare(b('b-1'), b('b-2')) },
    }),
    finding('hint', 'possibly_vpn', ago(90), { user_ids: ['3'], ips: ['203.0.113.50'] }),
    finding('hint', 'new_place', ago(90), {
      user_ids: ['3'], ips: ['203.0.113.50'], evidence: { country: 'DE', city: 'Frankfurt am Main', approximate: true },
    }),
    finding('hint', 'timezone_mismatch', ago(90), {
      user_ids: ['3'], device_ids: ['b-4'], ips: ['203.0.113.50'],
      evidence: { timezone: 'Asia/Karachi', timezone_countries: ['PK'], ip_country: 'DE' },
    }),
  ]
}

// --- reading the seed as the API answers ---

type People = () => PersonInfo[]

function browserInfo(b: MockBrowser): BrowserInfo {
  const { fingerprint: _f, hardware_hash: _h, details: _d, ...info } = b
  return info
}

function ipInfo(ip: string | null): IpInfo | null {
  if (!ip) return null
  const known = IPS.find((x) => x.ip === ip)
  const base = known ?? {
    ip, city: null, region: null, country: null, country_name: null, provider: null, asn: null,
    possibly_vpn: false, latitude: null, longitude: null, label_key: ip,
  }
  return { ...base, label: LABELS.get(base.label_key)?.label ?? null }
}

function status(s: MockSession): Pick<SessionRow, 'status' | 'reason' | 'ended_at'> {
  if (s.ended_at) return { status: 'ended', reason: s.end_reason, ended_at: s.ended_at }
  if (NOW - new Date(s.last_seen_at).getTime() <= 20 * 60_000) return { status: 'active', reason: null, ended_at: null }
  if (s.live) return { status: 'idle', reason: null, ended_at: null }
  return { status: 'ended', reason: 'timed_out', ended_at: s.last_seen_at }
}

function sessionRow(s: MockSession, people: People): SessionRow {
  const device = BROWSERS.find((b) => b.id === s.device)
  return {
    id: s.id,
    person: people().find((p) => p.id === s.user) ?? null,
    browser: device ? browserInfo(device) : null,
    first_ip: ipInfo(s.first_ip),
    last_ip: ipInfo(s.last_ip),
    started_via: s.started_via,
    started_at: s.started_at,
    last_seen_at: s.last_seen_at,
    began_before_tracking: s.began_before_tracking,
    ...status(s),
  }
}

function eventRow(e: MockEvent, people: People): EventRow {
  const device = BROWSERS.find((b) => b.id === e.device)
  return {
    id: e.id,
    at: e.at,
    kind: e.kind,
    person: e.user ? people().find((p) => p.id === e.user) ?? null : null,
    attempted_username: e.attempted,
    session_id: e.session,
    browser: device ? browserInfo(device) : null,
    ip: ipInfo(e.ip),
    forwarded_chain: e.ip,
    user_agent: device
      ? `Mozilla/5.0 (${device.os ?? 'Unknown'}) ${device.browser ?? ''}`
      : 'python-requests/2.32',
    os: device?.os ?? null,
    user_agent_browser: device?.browser ?? (e.kind === 'login_failed' ? 'Python Requests 2' : null),
    from_audit_trail: e.from_audit,
  }
}

function lookup(found: Finding[], people: People): Lookup {
  const ids = new Set(found.flatMap((f) => f.user_ids))
  const devices = new Set(found.flatMap((f) => f.device_ids))
  const ips = new Set(found.flatMap((f) => f.ips))
  return {
    people: Object.fromEntries(people().filter((p) => ids.has(p.id)).map((p) => [p.id, p])),
    browsers: Object.fromEntries(BROWSERS.filter((b) => devices.has(b.id)).map((b) => [b.id, browserInfo(b)])),
    ips: Object.fromEntries([...ips].map((ip) => [ip, ipInfo(ip) as IpInfo])),
  }
}

function range(url: URL): [string, string] {
  const to = url.searchParams.get('to') ?? new Date().toISOString()
  const from = url.searchParams.get('from') ?? new Date(new Date(to).getTime() - 86_400_000).toISOString()
  return [new Date(from).toISOString(), new Date(to).toISOString()]
}

function page<T>(items: T[], url: URL, fallback = 50) {
  const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit') ?? fallback), 200))
  const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0))
  return { total: items.length, items: items.slice(offset, offset + limit) }
}

const SIGN_IN_KINDS = ['login_succeeded', 'signed_in_by_invite', 'signed_in_by_reset_link', 'session_refreshed', 'password_changed']

/**
 * In mock mode the desk's pages and its API share `/ops`, so `/ops/people/:id`
 * would also catch Next's own `/ops/people/index.txt`. Those go to the network.
 */
function isPageFile(url: URL): boolean {
  return url.searchParams.has('_rsc') || /\.(txt|html)$/.test(url.pathname)
}

/** The `/ops` routes. `people` reads the mock CRM users, so names match the rest of the app. */
export function opsHandlers(people: People) {
  const guard = (authorization: string | null) => !isDesk(authorization)

  return [
    rest.get('/ops/me', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const { password: _p, ...account } = DESK_ACCOUNT
      return res(ctx.status(200), ctx.json(account))
    }),

    rest.get('/ops/overview', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const [from, to] = range(req.url)
      const inRange = EVENTS.filter((e) => e.at >= from && e.at <= to)
      const found = findings().filter((f) => f.at >= from && f.at <= to)
      const active = SESSIONS.filter((s) => status(s).status === 'active')
      const places = new Map<string, Set<string>>()
      for (const e of inRange) {
        if (!SIGN_IN_KINDS.includes(e.kind) || !e.session) continue
        places.set(e.ip, (places.get(e.ip) ?? new Set()).add(e.session))
      }
      return res(
        ctx.status(200),
        ctx.json({
          from,
          to,
          active_now: active.length,
          sign_ins: inRange.filter((e) => ['login_succeeded', 'signed_in_by_invite', 'signed_in_by_reset_link'].includes(e.kind)).length,
          failed_attempts: inRange.filter((e) => e.kind === 'login_failed').length,
          new_browsers: BROWSERS.filter((b) => (b.first_seen_at ?? '') >= from).length,
          alerts: found.filter((f) => f.level === 'alert'),
          hints: found.filter((f) => f.level === 'hint'),
          active_sessions: active.map((s) => sessionRow(s, people)),
          places: [...places].map(([ip, sessions]) => ({ ...(ipInfo(ip) as IpInfo), sessions: sessions.size })),
          lookup: lookup(found, people),
        })
      )
    }),

    rest.get('/ops/alerts', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const [from, to] = range(req.url)
      const level = req.url.searchParams.get('level')
      const type = req.url.searchParams.get('type')
      const found = findings().filter(
        (f) => f.at >= from && f.at <= to && (!level || f.level === level) && (!type || f.type === type)
      )
      return res(ctx.status(200), ctx.json({ items: found, lookup: lookup(found, people) }))
    }),

    rest.get('/ops/people', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const search = (req.url.searchParams.get('search') ?? '').trim().toLowerCase()
      const active = req.url.searchParams.get('active')
      const sort = req.url.searchParams.get('sort')
      const lastSignIn = (id: string) =>
        EVENTS.find((e) => e.user === id && SIGN_IN_KINDS.includes(e.kind)) ?? null
      const recent = findings().filter((f) => f.at >= ago(60 * 24 * 7))
      let list = people().filter(
        (p) =>
          (!search || p.name.toLowerCase().includes(search) || p.username.includes(search)) &&
          (active === null || String(p.active) === active)
      )
      list = [...list].sort((a, b) => {
        if (sort === 'last_sign_in') {
          const x = lastSignIn(a.id)?.at ?? ''
          const y = lastSignIn(b.id)?.at ?? ''
          if (x !== y) return x < y ? 1 : -1
        }
        return a.name.localeCompare(b.name)
      })
      const items = list.map((p) => {
        const last = lastSignIn(p.id)
        return {
          ...p,
          last_sign_in_at: last?.at ?? null,
          last_ip: last ? ipInfo(last.ip) : null,
          browsers: new Set(EVENTS.filter((e) => e.user === p.id && e.device).map((e) => e.device)).size,
          active_sessions: SESSIONS.filter((s) => s.user === p.id && status(s).status === 'active').length,
          alerts_7d: recent.filter((f) => f.level === 'alert' && f.user_ids.includes(p.id)).length,
          hints_7d: recent.filter((f) => f.level === 'hint' && f.user_ids.includes(p.id)).length,
        }
      })
      return res(ctx.status(200), ctx.json(page(items, req.url)))
    }),

    rest.get('/ops/people/:id', (req, res, ctx) => {
      if (isPageFile(req.url)) return req.passthrough()
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const id = decodeURIComponent(String(req.params.id))
      const person = people().find((p) => p.id === id)
      if (!person) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const mine = EVENTS.filter((e) => e.user === id || e.attempted === person.username)
      const used = new Map<string, { first: string; last: string }>()
      const nets = new Map<string, { first: string; last: string; events: number }>()
      for (const e of EVENTS.filter((x) => x.user === id)) {
        if (e.device) {
          const u = used.get(e.device) ?? { first: e.at, last: e.at }
          used.set(e.device, { first: e.at < u.first ? e.at : u.first, last: e.at > u.last ? e.at : u.last })
        }
        if (SIGN_IN_KINDS.includes(e.kind)) {
          const n = nets.get(e.ip) ?? { first: e.at, last: e.at, events: 0 }
          nets.set(e.ip, { first: e.at < n.first ? e.at : n.first, last: e.at > n.last ? e.at : n.last, events: n.events + 1 })
        }
      }
      const found = findings().filter((f) => f.user_ids.includes(id) && f.at >= ago(60 * 24 * 30))
      return res(
        ctx.status(200),
        ctx.json({
          person,
          browsers: [...used].map(([device, u]) => {
            const b = BROWSERS.find((x) => x.id === device)
            return { ...(b ? browserInfo(b) : { id: device }), first_used_at: u.first, last_used_at: u.last }
          }),
          networks: [...nets].map(([ip, n]) => ({ ...(ipInfo(ip) as IpInfo), first_seen_at: n.first, last_seen_at: n.last, events: n.events })),
          sessions: SESSIONS.filter((s) => s.user === id).map((s) => sessionRow(s, people)),
          events: mine.slice(0, 100).map((e) => eventRow(e, people)),
          findings_30d: found,
          lookup: lookup(found, people),
        })
      )
    }),

    rest.get('/ops/sessions', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const [from, to] = range(req.url)
      const wanted = req.url.searchParams.get('status')
      const rows = SESSIONS.filter((s) => s.started_at <= to && s.last_seen_at >= from)
        .sort((a, b) => (a.started_at < b.started_at ? 1 : -1))
        .map((s) => sessionRow(s, people))
        .filter((s) => !wanted || s.status === wanted)
      return res(ctx.status(200), ctx.json(page(rows, req.url)))
    }),

    rest.get('/ops/sessions/:id', (req, res, ctx) => {
      if (isPageFile(req.url)) return req.passthrough()
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const s = SESSIONS.find((x) => x.id === decodeURIComponent(String(req.params.id)))
      if (!s) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const events = EVENTS.filter((e) => e.session === s.id).sort((a, b) => (a.at < b.at ? -1 : 1))
      return res(ctx.status(200), ctx.json({ session: sessionRow(s, people), events: events.map((e) => eventRow(e, people)) }))
    }),

    rest.get('/ops/devices', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const shared = req.url.searchParams.get('shared') === 'true'
      const rows = BROWSERS.map((b) => {
        const users = [...new Set(EVENTS.filter((e) => e.device === b.id && e.user).map((e) => e.user as string))]
        return {
          ...browserInfo(b),
          screen: (b.details.screen as Record<string, number>) ?? null,
          accounts: users.map((u) => people().find((p) => p.id === u) ?? null),
          has_possible_matches: possibleMatches(b).length > 0,
        }
      })
        .filter((b) => !shared || b.accounts.length >= 2)
        .sort((a, b) => ((a.last_seen_at ?? '') < (b.last_seen_at ?? '') ? 1 : -1))
      return res(ctx.status(200), ctx.json(page(rows, req.url)))
    }),

    rest.get('/ops/devices/:id', (req, res, ctx) => {
      if (isPageFile(req.url)) return req.passthrough()
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const b = BROWSERS.find((x) => x.id === decodeURIComponent(String(req.params.id)))
      if (!b) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const users = [...new Set(EVENTS.filter((e) => e.device === b.id && e.user).map((e) => e.user as string))]
      return res(
        ctx.status(200),
        ctx.json({
          browser: browserInfo(b),
          details: b.details,
          fingerprint: `${b.fingerprint}9c0e7d2b5a14f3c6e8d9`,
          hardware_hash: `${b.hardware_hash}4b7a1e9c3d5f8a2b6c0d`,
          accounts: users.map((u) => people().find((p) => p.id === u) ?? null),
          sessions: SESSIONS.filter((s) => s.device === b.id).map((s) => sessionRow(s, people)),
          events: EVENTS.filter((e) => e.device === b.id).slice(0, 100).map((e) => eventRow(e, people)),
          possible_matches: possibleMatches(b),
        })
      )
    }),

    rest.get('/ops/attempts', (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const [from, to] = range(req.url)
      const groups: Record<string, string[]> = {
        failed: ['login_failed'],
        succeeded: ['login_succeeded', 'signed_in_by_invite', 'signed_in_by_reset_link'],
        reset: ['reset_requested'],
      }
      const outcome = req.url.searchParams.get('outcome') ?? ''
      const kinds = groups[outcome] ?? Object.values(groups).flat()
      const ip = req.url.searchParams.get('ip')
      const username = (req.url.searchParams.get('username') ?? '').trim().toLowerCase()
      const owner = username ? people().find((p) => p.username === username)?.id : undefined
      const rows = EVENTS.filter(
        (e) =>
          e.at >= from &&
          e.at <= to &&
          kinds.includes(e.kind) &&
          (!ip || e.ip === ip) &&
          (!username || e.attempted === username || (owner !== undefined && e.user === owner))
      ).map((e) => eventRow(e, people))
      return res(ctx.status(200), ctx.json(page(rows, req.url, 100)))
    }),

    rest.get('/ops/ips/:ip', (req, res, ctx) => {
      if (isPageFile(req.url)) return req.passthrough()
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const ip = decodeURIComponent(String(req.params.ip))
      const info = ipInfo(ip) as IpInfo
      const events = EVENTS.filter((e) => e.ip === ip)
      const label = LABELS.get(info.label_key)
      const users = [...new Set(events.filter((e) => e.user).map((e) => e.user as string))]
      const devices = [...new Set(events.filter((e) => e.device).map((e) => e.device as string))]
      return res(
        ctx.status(200),
        ctx.json({
          ip: info,
          label_set_by: label?.set_by ?? null,
          label_updated_at: label?.updated_at ?? null,
          accounts: users.map((u) => people().find((p) => p.id === u) ?? null),
          browsers: devices.map((d) => {
            const b = BROWSERS.find((x) => x.id === d)
            return b ? browserInfo(b) : null
          }),
          sessions: SESSIONS.filter((s) => s.first_ip === ip || s.last_ip === ip).map((s) => sessionRow(s, people)),
          events: events.slice(0, 200).map((e) => eventRow(e, people)),
        })
      )
    }),

    rest.put('/ops/ips/:ip/label', async (req, res, ctx) => {
      if (guard(req.headers.get('authorization'))) return res(ctx.status(404), ctx.json(NOT_FOUND))
      const ip = decodeURIComponent(String(req.params.ip))
      const { label } = (await req.json()) as { label?: string }
      const text = String(label ?? '').trim()
      if (text.length > 60) {
        return res(
          ctx.status(422),
          ctx.json({ detail: 'Use 60 characters or fewer.', code: 'validation_error', fields: [{ field: 'label', message: 'Use 60 characters or fewer.' }] })
        )
      }
      const key = (ipInfo(ip) as IpInfo).label_key
      if (text) LABELS.set(key, { label: text, set_by: DESK_ACCOUNT.name, updated_at: new Date().toISOString() })
      else LABELS.delete(key)
      return res(ctx.status(200), ctx.json({ ip, label_key: key, label: text || null }))
    }),
  ]
}
