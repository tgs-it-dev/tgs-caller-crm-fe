'use client'

import { ReactNode, useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter'
import { ThemeProvider } from '@mui/material/styles'
import { CopyGuard } from '@/components/auth/CopyGuard'
import { CurrentUserProvider } from '@/components/auth/CurrentUserProvider'
import { LocationReporter } from '@/components/auth/LocationReporter'
import { ScreenGuard } from '@/components/auth/ScreenGuard'
import { SessionKeeper } from '@/components/auth/SessionKeeper'
import { startClientContext } from '@/lib/clientContext'
import { theme } from '@/lib/theme'
import MockProvider from './MockProvider'

export default function AppProviders({ children }: { children: ReactNode }) {
  const pathname = usePathname() ?? ''
  // Collected once per page load, ahead of any sign-in, so login never waits
  // long. Keyed on the path too, since a page loaded on /ops collects nothing
  // until the tab moves off it (to /login, say).
  useEffect(() => startClientContext(), [pathname])
  // The security desk has its own session and shell (components/ops/OpsShell),
  // so none of the CRM's providers run there: no CRM user is loaded, no CRM
  // session is renewed or ended, and copying works and the screen never blurs.
  const desk = pathname === '/ops' || pathname.startsWith('/ops/')

  return (
    // `prepend` puts Emotion's styles above Tailwind's stylesheet, so Tailwind
    // utilities passed via `className` still win over MUI's own styles.
    // Do NOT use `enableCssLayer` here: that's the Tailwind v4 integration, and
    // on v3 (unlayered output) it makes every MUI style lose to preflight.
    <AppRouterCacheProvider options={{ prepend: true }}>
      <ThemeProvider theme={theme}>
        <MockProvider>
          {desk ? (
            children
          ) : (
            <CurrentUserProvider>
              <SessionKeeper />
              <CopyGuard />
              <ScreenGuard />
              <LocationReporter />
              {children}
            </CurrentUserProvider>
          )}
        </MockProvider>
      </ThemeProvider>
    </AppRouterCacheProvider>
  )
}
