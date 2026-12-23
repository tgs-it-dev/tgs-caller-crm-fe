'use client'

import { Suspense, useEffect, useMemo, useState, type ComponentType, type SVGProps } from 'react'
import Image from 'next/image'
import { useRouter, usePathname, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import MuiMenu from '@mui/material/Menu'
import MenuItem from '@mui/material/MenuItem'
import {
  Bell,
  Cable,
  Camera,
  ChartColumn,
  ChartLine,
  Check,
  ChevronDown,
  ClipboardCheck,
  Contact,
  CreditCard,
  FileSearch,
  Headset,
  LifeBuoy,
  ListOrdered,
  LogOut,
  Menu,
  Phone,
  PhoneCall,
  PhoneIncoming,
  Settings,
  Shield,
  Upload,
} from 'lucide-react'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import {
  deskAccent,
  deskLabelForRole,
  deskRoleFromPath,
  formatRolesLabel,
  heldDesks,
  initialsFromName,
  landingRouteForRoles,
  primaryRole,
  type Role,
} from '@/lib/auth'
import { closerWorkspaceHref } from '@/lib/closer'
import { can, type Permission } from '@/lib/permissions'
import { roleLabel } from '@/lib/users'
import { VICIDIAL_STATS_ENABLED } from '@/lib/vicidialStats'
import { OutlineIcon } from '../icons/OutlineIcon'

/** Nav Lucide icons — size via className so flex can't fight an inline lock. */
const NAV_ICON = {
  strokeWidth: 2,
  'aria-hidden': true,
  className: 'h-6 w-6 shrink-0',
} as const satisfies SVGProps<SVGSVGElement> & { strokeWidth: number }

function PhoneIcon() {
  return <Phone {...NAV_ICON} />
}

function QueueIcon() {
  return <ListOrdered {...NAV_ICON} />
}

function StatsIcon() {
  return <ChartLine {...NAV_ICON} />
}

function AgentStatsIcon() {
  return <ChartColumn {...NAV_ICON} />
}

function DialerStatsIcon() {
  return <PhoneCall {...NAV_ICON} />
}

function DialersIcon() {
  return <Cable {...NAV_ICON} />
}

function PolicyIcon() {
  return <FileSearch {...NAV_ICON} />
}

function UploadIcon() {
  return <Upload {...NAV_ICON} />
}

function ScreenshotsIcon() {
  return <Camera {...NAV_ICON} />
}

function CardEditIcon() {
  return <CreditCard {...NAV_ICON} />
}

function BellIcon() {
  return <Bell {...NAV_ICON} />
}

function SignOutIcon() {
  return <LogOut {...NAV_ICON} />
}

function SettingsIcon() {
  return <Settings {...NAV_ICON} />
}

function MenuIcon() {
  return <Menu {...NAV_ICON} />
}

/**
 * Desk-menu icons, which are not nav icons.
 *
 * NAV_ICON's 24px belongs to a nav row; these sit in a menu line beside a 16px
 * tick and 14px text, so they carry their own size.
 */
const DESK_ICON_PROPS = {
  strokeWidth: 2,
  'aria-hidden': true,
  className: 'h-[18px] w-[18px] shrink-0',
} as const satisfies SVGProps<SVGSVGElement> & { strokeWidth: number }

function FronterDeskIcon() {
  return <Headset {...DESK_ICON_PROPS} />
}

function CloserDeskIcon() {
  return <PhoneIncoming {...DESK_ICON_PROPS} />
}

function AdminDeskIcon() {
  return <Shield {...DESK_ICON_PROPS} />
}

function QaDeskIcon() {
  return <ClipboardCheck {...DESK_ICON_PROPS} />
}

function RetentionDeskIcon() {
  return <LifeBuoy {...DESK_ICON_PROPS} />
}

function DashboardIcon() {
  return (
    <OutlineIcon>
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </OutlineIcon>
  )
}

function ReportsIcon() {
  return (
    <OutlineIcon>
      <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z" />
      <path d="M14 3v5h5M9 17v-1M12 17v-5M15 17v-3" />
    </OutlineIcon>
  )
}

function ExceptionsIcon() {
  return (
    <OutlineIcon>
      <path d="M10.3 4.2L2.6 17.5a2 2 0 001.7 3h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" />
      <path d="M12 9.5v4M12 17h.01" />
    </OutlineIcon>
  )
}

function UsersIcon() {
  return (
    <OutlineIcon>
      <path d="M16 21v-2a4 4 0 00-4-4H6a4 4 0 00-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
    </OutlineIcon>
  )
}

function TeamsIcon() {
  return (
    <OutlineIcon>
      <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" />
    </OutlineIcon>
  )
}

function CampaignsIcon() {
  return (
    <OutlineIcon>
      <path d="M3 11l18-5v12L3 13v-2z" />
      <path d="M11.6 16.8a3 3 0 11-5.2-3" />
    </OutlineIcon>
  )
}

function LeadsIcon() {
  return <Contact {...NAV_ICON} />
}

type NavItem = {
  href: string
  label: string
  icon: ComponentType
  isActive: (pathname: string) => boolean
  /** Shown only to someone holding it (`lib/permissions.ts`), never by role name. */
  permission?: Permission
}

/** The dialer's own figures; off until the build turns them on. */
const VICIDIAL_STATS_ITEMS: NavItem[] = VICIDIAL_STATS_ENABLED
  ? [
      {
        href: '/admin/vicidial-stats',
        label: 'VICIdial stats',
        icon: DialerStatsIcon,
        isActive: (p) => p.startsWith('/admin/vicidial-stats'),
        permission: 'stats.vicidial.view',
      },
    ]
  : []

/** The dialers those figures come from, on with them. */
const DIALERS_ITEMS: NavItem[] = VICIDIAL_STATS_ENABLED
  ? [
      {
        href: '/admin/dialers',
        label: 'Dialers',
        icon: DialersIcon,
        isActive: (p) => p.startsWith('/admin/dialers'),
        permission: 'stats.vicidial.config',
      },
    ]
  : []

const BASE_PATH: Record<Role, string> = {
  fronter: '/fronter',
  closer: '/closer',
  administrator: '/admin',
  qa_manager: '/admin',
  qa_agent: '/qa',
  retention: '/retention',
  super_admin: '/admin',
  viewer: '/admin',
}

/** One icon per desk, for the menu's rows. */
const DESK_ICON: Record<Role, ComponentType> = {
  fronter: FronterDeskIcon,
  closer: CloserDeskIcon,
  administrator: AdminDeskIcon,
  qa_manager: AdminDeskIcon,
  qa_agent: QaDeskIcon,
  retention: RetentionDeskIcon,
  super_admin: AdminDeskIcon,
  viewer: AdminDeskIcon,
}

/**
 * Team Admin desk: Dashboard, Reports, Agent stats, VICIdial stats (when on), Policy lookup,
 * Card edit requests, Users.
 */
const TEAM_ADMIN_NAV: NavItem[] = [
  { href: '/admin', label: 'Dashboard', icon: DashboardIcon, isActive: (p) => p === '/admin' },
  {
    href: '/admin/reports',
    label: 'Reports',
    icon: ReportsIcon,
    isActive: (p) => p.startsWith('/admin/reports'),
  },
  {
    href: '/admin/agent-stats',
    label: 'Agent stats',
    icon: AgentStatsIcon,
    isActive: (p) => p.startsWith('/admin/agent-stats'),
  },
  ...VICIDIAL_STATS_ITEMS,
  {
    href: '/admin/policies',
    label: 'Policy lookup',
    icon: PolicyIcon,
    isActive: (p) => p.startsWith('/admin/policies'),
  },
  {
    href: '/admin/card-edits',
    label: 'Card edit requests',
    icon: CardEditIcon,
    isActive: (p) => p.startsWith('/admin/card-edits'),
  },
  // {
  //   href: '/admin/exceptions',
  //   label: 'Exceptions',
  //   icon: ExceptionsIcon,
  //   // Not /admin/interactions: that screen is reached from here and from the
  //   // reports funnel, so lighting either one is wrong half the time. It lights
  //   // nothing, and its back link says which way the reader came in.
  //   isActive: (p) => p.startsWith('/admin/exceptions'),
  // },
  {
    href: '/admin/users',
    label: 'Users',
    icon: UsersIcon,
    isActive: (p) => p.startsWith('/admin/users'),
  },
  // {
  //   href: '/admin/leads',
  //   label: 'Leads',
  //   icon: LeadsIcon,
  //   isActive: (p) => p.startsWith('/admin/leads'),
  // },
]

/** Every team's QA, and what each agent reviewed, for a Super Admin or QA Manager. */
const ADMIN_QA_NAV_ITEMS: NavItem[] = [
  {
    href: '/admin/qa',
    label: 'QA',
    icon: QaDeskIcon,
    isActive: (p) => p.startsWith('/admin/qa') && !p.startsWith('/admin/qa/stats'),
  },
  {
    href: '/admin/qa/stats',
    label: 'QA stats',
    icon: StatsIcon,
    isActive: (p) => p.startsWith('/admin/qa/stats'),
  },
]

/**
 * Super Admin modules: Users, Teams, Campaigns, Reports, Team stats, Agent stats, VICIdial stats (when on),
 * Retention, Card edit requests, Data upload, Screenshots, QA and QA stats.
 * Reports is how they reach a lead's full view, through its drill-down.
 */
const SUPER_ADMIN_NAV: NavItem[] = [
  {
    href: '/admin/users',
    label: 'Users',
    icon: UsersIcon,
    isActive: (p) => p.startsWith('/admin/users'),
  },
  {
    href: '/admin/teams',
    label: 'Teams',
    icon: TeamsIcon,
    isActive: (p) => p.startsWith('/admin/teams'),
  },
  {
    href: '/admin/campaigns',
    label: 'Campaigns',
    icon: CampaignsIcon,
    isActive: (p) => p.startsWith('/admin/campaigns'),
  },
  {
    href: '/admin/reports',
    label: 'Reports',
    icon: ReportsIcon,
    isActive: (p) => p.startsWith('/admin/reports'),
  },
  {
    href: '/admin/policies',
    label: 'Policy lookup',
    icon: PolicyIcon,
    isActive: (p) => p.startsWith('/admin/policies'),
  },
  {
    href: '/admin/team-stats',
    label: 'Team stats',
    icon: StatsIcon,
    isActive: (p) => p.startsWith('/admin/team-stats'),
  },
  {
    href: '/admin/agent-stats',
    label: 'Agent stats',
    icon: AgentStatsIcon,
    isActive: (p) => p.startsWith('/admin/agent-stats'),
  },
  ...VICIDIAL_STATS_ITEMS,
  ...DIALERS_ITEMS,
  {
    href: '/admin/retention',
    label: 'Retention',
    icon: RetentionDeskIcon,
    isActive: (p) => p.startsWith('/admin/retention'),
  },
  {
    href: '/admin/card-edits',
    label: 'Card edit requests',
    icon: CardEditIcon,
    isActive: (p) => p.startsWith('/admin/card-edits'),
  },
  {
    href: '/admin/data-upload',
    label: 'Data upload',
    icon: UploadIcon,
    isActive: (p) => p.startsWith('/admin/data-upload'),
  },
  {
    href: '/admin/screenshots',
    label: 'Screenshots',
    icon: ScreenshotsIcon,
    isActive: (p) => p.startsWith('/admin/screenshots'),
  },
  ...ADMIN_QA_NAV_ITEMS,
]

/** Screens that set something up or hold sign-in material: not for someone who only reads. */
const NOT_FOR_VIEWERS = ['/admin/dialers', '/admin/data-upload', '/admin/screenshots']

/**
 * View Only: the dashboard, then everything a Super Admin reads, over every
 * team. Dialers, Data upload and Screenshots are left out; each is setup or a
 * security record rather than something to look at.
 */
const VIEWER_NAV: NavItem[] = [
  TEAM_ADMIN_NAV[0],
  ...SUPER_ADMIN_NAV.filter((item) => !NOT_FOR_VIEWERS.includes(item.href)),
]

/** QA Manager: QA, QA stats and Users, with no Teams, Campaigns or company reporting. */
const QA_MANAGER_NAV: NavItem[] = [
  ...ADMIN_QA_NAV_ITEMS,
  {
    href: '/admin/users',
    label: 'Users',
    icon: UsersIcon,
    isActive: (p) => p.startsWith('/admin/users'),
  },
]

function adminNavFor(role: Role): NavItem[] {
  if (role === 'super_admin') return SUPER_ADMIN_NAV
  if (role === 'viewer') return VIEWER_NAV
  if (role === 'qa_manager') return QA_MANAGER_NAV
  return TEAM_ADMIN_NAV
}

/** The QA Agent's own open sales, and what they have reviewed. */
function qaDeskNav(): NavItem[] {
  return [
    {
      href: '/qa',
      label: 'QA',
      icon: QaDeskIcon,
      isActive: (p) => p === '/qa' || p.startsWith('/qa/item'),
    },
    {
      href: '/qa/stats',
      label: 'QA stats',
      icon: StatsIcon,
      isActive: (p) => p.startsWith('/qa/stats'),
    },
  ]
}

/** The Pending list, where a sale opens, and the upload. */
function retentionDeskNav(): NavItem[] {
  return [
    {
      href: '/retention',
      label: 'Pending',
      icon: RetentionDeskIcon,
      isActive: (p) => p === '/retention' || p.startsWith('/retention/sale'),
    },
    {
      href: '/retention/upload',
      label: 'Upload',
      icon: UploadIcon,
      isActive: (p) => p.startsWith('/retention/upload'),
    },
  ]
}

/** `trailingSlash: true` makes usePathname() return `/fronter/`; nav hrefs stay `/fronter`. */
function normalizePath(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
}

/**
 * The path the menu lights up for. A lead's full view lives under Reports, but
 * opened from Policy lookup or Card edit requests (`?from=`) it belongs to that page.
 */
const OPENED_FROM: Record<string, string> = {
  policies: '/admin/policies',
  'card-edits': '/admin/card-edits',
  agents: '/admin/agent-stats',
}

function menuPath(pathname: string, from: string | null): string {
  const path = normalizePath(pathname)
  return path === '/admin/reports/lead' ? (OPENED_FROM[from ?? ''] ?? path) : path
}

function deskNav(role: 'fronter' | 'closer', activeCallHref: string): NavItem[] {
  const base = BASE_PATH[role]
  const workspace = `${base}/workspace`
  // Fronter home is lead create + callbacks (no dialer queue). Closer keeps /closer/queue.
  const listHref = role === 'closer' ? `${base}/queue` : base
  const listLabel = role === 'closer' ? 'Queue' : 'Leads'
  // Kept for when Active Call returns to the nav (see commented item below).
  void activeCallHref
  void workspace
  return [
    // Active Call — not shown while fronters work from Leads / create form only.
    // {
    //   href: activeCallHref,
    //   label: 'Active Call',
    //   icon: PhoneIcon,
    //   // A closer's Active Call is the desk itself; a fronter's is always a workspace.
    //   isActive: (p) => p.startsWith(workspace) || (role === 'closer' && p === base),
    // },
    { href: listHref, label: listLabel, icon: QueueIcon, isActive: (p) => p === listHref },
    {
      href: `${base}/stats`,
      label: 'My Stats',
      icon: StatsIcon,
      isActive: (p) => p.startsWith(`${base}/stats`),
    },
  ]
}

function UserIdentitySkeleton({ lines = 2 }: { lines?: 2 | 3 }) {
  return (
    <div className="min-w-0 flex-1 space-y-1.5" aria-hidden>
      <div className="h-4 w-24 animate-pulse rounded bg-slate/20" />
      <div className="h-3 w-32 animate-pulse rounded bg-slate/15" />
      {lines === 3 && <div className="h-3 w-28 animate-pulse rounded bg-slate/10" />}
    </div>
  )
}

function Avatar({ name }: { name?: string }) {
  return (
    <div
      className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-slate/20 text-xs font-semibold text-ink"
      aria-hidden
    >
      {name ? initialsFromName(name) : null}
    </div>
  )
}

function SidebarInner() {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user, status: userStatus, signOut } = useCurrentUser()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [deskMenuAnchor, setDeskMenuAnchor] = useState<HTMLElement | null>(null)
  const [prevPathname, setPrevPathname] = useState(pathname)
  const userReady = userStatus === 'ready' && user != null

  // Reset the mobile nav on route change without an effect — an effect would
  // fire one render late; deriving during render (React's documented pattern
  // for "adjusting state when a prop changes") closes it in the same render.
  if (pathname !== prevPathname) {
    setPrevPathname(pathname)
    setMobileOpen(false)
  }

  // Desk from the URL when under a role segment; otherwise primary role from `/auth/me`.
  // On `/admin/*`, roles resolve Super Admin vs Team Admin (path alone cannot).
  const role: Role =
    deskRoleFromPath(pathname, userReady ? user.roles : undefined) ??
    (userReady ? primaryRole(user.roles) : null) ??
    'fronter'

  // Until /auth/me answers, `/admin` reads as Team Admin, which would flash a
  // Super Admin's desk green.
  const accent = userReady || role !== 'administrator' ? deskAccent(role) : null

  // On <html>, because dialogs and menus render under <body>.
  useEffect(() => {
    if (!accent) return
    document.documentElement.dataset.accent = accent
    return () => {
      delete document.documentElement.dataset.accent
    }
  }, [accent])

  const basePath = BASE_PATH[role]
  const workspacePathPrefix = `${basePath}/workspace`
  const settingsHref = `${basePath}/settings`
  const settingsActive = normalizePath(pathname) === settingsHref

  // Prefer ?id= (static-export safe). Path segments still resolve for CDN deep
  // links that rewrite /workspace/<id>/ onto the prebuilt shell.
  const workspaceIdFromUrl = useMemo(() => {
    const fromQuery = searchParams.get('id') ?? searchParams.get('interactionId')
    if (fromQuery) return fromQuery
    const match = pathname.match(new RegExp(`^${workspacePathPrefix}/([^/]+)`))
    return match?.[1] ?? null
  }, [pathname, workspacePathPrefix, searchParams])

  function handleSignOut() {
    signOut()
    router.push('/login')
  }

  // Active Call only deep-links once a queue row (or workspace URL) named an
  // interaction. Fronters are not auto-sent to queue[0] — that used path
  // segments and skipped the Queue pick, which breaks output: 'export'.
  const activeTransferId = searchParams.get('transferId')
  const activeCallHref = workspaceIdFromUrl
    ? role === 'closer'
      ? closerWorkspaceHref(workspaceIdFromUrl, activeTransferId)
      : `${workspacePathPrefix}/?id=${encodeURIComponent(workspaceIdFromUrl)}`
    : basePath

  // Team Admin / Super Admin / QA Manager share /admin with different modules;
  // QA Agents work from /qa, and Retention from /retention.
  const deskItems =
    role === 'administrator' ||
    role === 'super_admin' ||
    role === 'qa_manager' ||
    role === 'viewer'
      ? adminNavFor(role)
      : role === 'qa_agent'
        ? qaDeskNav()
        : role === 'retention'
          ? retentionDeskNav()
          : deskNav(role, activeCallHref)
  // An item that asks for a permission waits for the user's roles, then needs it.
  const navItems = deskItems.filter(
    (item) => !item.permission || (userReady && can(user.roles, item.permission))
  )

  // Somebody may hold more than one role, and the nav only ever shows the desk
  // they are on — so without a way across, the others are unreachable. One role
  // leaves the identity exactly as it was: nothing to choose, nothing to click.
  const desks = userReady ? heldDesks(user.roles) : []
  const canSwitch = desks.length > 1

  return (
    <>
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        className="fixed left-4 top-4 z-30 flex h-9 w-9 items-center justify-center rounded-lg border border-slate/15 bg-white text-slate shadow-sm lg:hidden"
      >
        <MenuIcon />
      </button>

      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-ink/30 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-full min-h-0 flex-shrink-0 flex-col overflow-hidden overscroll-none border-r border-slate/15 bg-white shadow-[inset_0_3px_0_var(--accent-rule)] transition-transform duration-200 ease-in-out lg:static lg:z-auto lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'lg:w-16' : 'w-72 lg:w-72'}`}
      >
        <div
          className={`flex shrink-0 py-4 ${
            collapsed ? 'lg:flex-col lg:items-center lg:gap-2 lg:py-3 lg:px-2 px-4' : 'items-center gap-3 px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              // Closing here rather than in an effect on `collapsed`: the menu is
              // anchored to a node whose size changes under it.
              setDeskMenuAnchor(null)
              setCollapsed((prev) => !prev)
            }}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`hidden flex-shrink-0 items-center justify-center rounded-md p-1 text-slate hover:bg-slate/10 hover:text-ink lg:flex ${
              collapsed ? '' : 'order-last'
            }`}
          >
            <Image
              src="/elements/collapse.png"
              alt=""
              aria-hidden
              width={16}
              height={16}
              className={`h-4 w-4 transition-transform ${collapsed ? 'rotate-180' : ''}`}
            />
          </button>

          {userReady && canSwitch ? (
            <button
              type="button"
              onClick={(event) => setDeskMenuAnchor(event.currentTarget)}
              aria-haspopup="menu"
              aria-expanded={Boolean(deskMenuAnchor)}
              // Collapsed there is no text at all, so these are the only things
              // saying what this opens — as on the nav rows beneath it.
              aria-label={collapsed ? `Switch desk, currently ${roleLabel(role)}` : undefined}
              title={collapsed ? `Switch desk, currently ${roleLabel(role)}` : undefined}
              className={`flex min-w-0 items-center gap-3 rounded-lg text-left transition hover:bg-slate/10 ${
                collapsed ? 'lg:p-1' : 'flex-1 p-1'
              }`}
            >
              <Avatar name={user.name} />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">
                      {user.name}
                    </span>
                    <span className="block truncate text-xs text-slate">
                      {deskLabelForRole(role)}
                    </span>
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-slate" strokeWidth={2} aria-hidden />
                </>
              )}
            </button>
          ) : (
            <>
              <Avatar name={userReady ? user.name : undefined} />
              {!collapsed &&
                (userReady ? (
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                    <p className="truncate text-xs text-slate">{deskLabelForRole(role)}</p>
                  </div>
                ) : (
                  <UserIdentitySkeleton lines={2} />
                ))}
            </>
          )}
        </div>

        {/* Every desk they hold, not just the others — a list that leaves out
            where you are reads as somewhere to go rather than where you are. */}
        <MuiMenu
          anchorEl={deskMenuAnchor}
          open={Boolean(deskMenuAnchor)}
          onClose={() => setDeskMenuAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          transformOrigin={{ vertical: 'top', horizontal: 'left' }}
          slotProps={{
            paper: {
              sx: {
                minWidth: 208,
                borderRadius: '10px',
                border: '1px solid rgba(138,148,163,0.25)',
                boxShadow: '0 8px 24px rgba(28,36,48,0.12)',
              },
            },
          }}
        >
          {desks.map((desk) => {
            const Icon = DESK_ICON[desk]
            const current = desk === role
            return (
              <MenuItem
                key={desk}
                component={Link}
                href={landingRouteForRoles([desk])}
                selected={current}
                onClick={() => setDeskMenuAnchor(null)}
                sx={{ gap: 1.25, fontSize: '0.875rem', py: 1 }}
              >
                <span className="flex shrink-0 text-slate">
                  <Icon />
                </span>
                <span className={`flex-1 ${current ? 'font-semibold text-accent-text' : 'text-black'}`}>
                  {roleLabel(desk)}
                </span>
                {current && (
                  <Check className="h-4 w-4 shrink-0 text-accent-text" strokeWidth={2.5} aria-hidden />
                )}
              </MenuItem>
            )
          })}
        </MuiMenu>

        {/* min-h-0 + overscroll-none: wheel over the sidebar must not chain into
            the document (white band under the desk shell). */}
        <nav
          className={`min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-none py-4 ${
            collapsed ? 'lg:py-3 lg:px-2 px-3' : 'px-3'
          }`}
        >
          {navItems.map(({ href, label, icon: Icon, isActive }) => {
            const active = isActive(menuPath(pathname, searchParams.get('from')))
            return (
              <Link
                key={label}
                href={href}
                title={collapsed ? label : undefined}
                className={`flex items-center gap-3 rounded-lg text-sm font-medium leading-[150%] transition ${
                  collapsed ? 'lg:justify-center lg:px-2 lg:py-2 px-3 py-2.5' : 'px-3 py-2.5'
                } ${active ? 'bg-accent-soft text-accent-text' : 'text-slate hover:bg-slate/10 hover:text-ink'}`}
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center">
                  <Icon />
                </span>
                <span className={collapsed ? 'lg:hidden' : ''}>{label}</span>
              </Link>
            )
          })}
        </nav>

        <div
          className={`shrink-0 border-t border-slate/15 py-4 ${
            collapsed ? 'lg:py-3 lg:px-2 px-3' : 'px-3'
          }`}
        >
          <div
            className={`flex items-center gap-3 rounded-lg py-2.5 text-sm font-medium text-ink ${
              collapsed ? 'lg:justify-center lg:px-2 px-3' : 'justify-between px-3'
            }`}
          >
            <span className="flex items-center gap-3">
              <span className="flex-shrink-0 p-1">
                <BellIcon />
              </span>
              <span className={collapsed ? 'lg:hidden' : ''}>Notification</span>
            </span>
            <span
              className={`flex min-w-[32px] flex-shrink-0 items-center justify-center rounded-xl bg-signal-red px-3 py-1.5 text-xs font-semibold leading-none text-white ${
                collapsed ? 'lg:hidden' : ''
              }`}
            >
              2
            </span>
          </div>

          {/* Every desk has one, so it sits with the account rather than in a desk's nav. */}
          <Link
            href={settingsHref}
            title={collapsed ? 'Settings' : undefined}
            aria-label={collapsed ? 'Settings' : undefined}
            className={`mt-1 flex items-center gap-3 rounded-lg py-2.5 text-sm font-medium transition ${
              collapsed ? 'lg:justify-center lg:px-2 px-3' : 'px-3'
            } ${settingsActive ? 'bg-accent-soft text-accent-text' : 'text-ink hover:bg-slate/10'}`}
          >
            <span className="flex-shrink-0 p-1">
              <SettingsIcon />
            </span>
            <span className={collapsed ? 'lg:hidden' : ''}>Settings</span>
          </Link>

          <div
            className={`mt-2 flex items-center gap-3 rounded-lg py-2.5 ${
              collapsed ? 'lg:justify-center lg:px-2 px-3' : 'px-3'
            }`}
          >
            <Avatar name={userReady ? user.name : undefined} />
            {!collapsed &&
              (userReady ? (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                  {/* <p className="truncate text-xs text-slate">{formatRolesLabel(user.roles)}</p> */}
                  <p className="truncate text-xs text-slate">{user.username}</p>
                </div>
              ) : (
                <UserIdentitySkeleton lines={3} />
              ))}
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="Sign out"
              className={`flex-shrink-0 text-slate hover:text-ink ${collapsed ? 'lg:hidden' : ''}`}
            >
              <SignOutIcon />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}

export function Sidebar() {
  const { user } = useCurrentUser()
  // Until a password somebody else chose is changed, the page shows only that
  // form: no menu, and none of the counts it would ask the API for.
  if (user?.must_change_password) return null
  return (
    <Suspense fallback={null}>
      <SidebarInner />
    </Suspense>
  )
}
