'use client'

import { useEffect, useState, type FormEvent } from 'react'
import FormControlLabel from '@mui/material/FormControlLabel'
import Switch from '@mui/material/Switch'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import { ChangePasswordForm } from '@/components/auth/ChangePasswordForm'
import { useCurrentUser } from '@/components/auth/CurrentUserProvider'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { PageShell } from '@/components/ui/PageShell'
import { RADIO_CONTROL_SX, RADIO_ROW_SX } from '@/components/ui/radio'
import { AuthError, isSuperAdmin, updateMyTimezone } from '@/lib/auth'
import { BUSINESS_TIMEZONE, TIME_ZONES, formatTime, type TimeZoneName } from '@/lib/format'
import { getLocationTracking, setLocationTracking } from '@/lib/locationTracking'
import { withSession } from '@/lib/session'

const CARD = 'rounded-xl border-hairline border-slate bg-white p-5'

function failureFor(err: unknown): string {
  if (err instanceof AuthError && err.status === 401) {
    return 'Your session has ended. Please sign in again.'
  }
  return 'Something went wrong. Please try again.'
}

/** Settings for whoever is signed in, whatever their desk: time zone and password. */
export function SettingsScreen() {
  const { user } = useCurrentUser()
  return (
    <PageShell title="Settings">
      <div className="max-w-xl space-y-5">
        <TimeZoneCard />
        <PasswordCard />
        {user && isSuperAdmin(user.roles) && <LocationTrackingCard />}
      </div>
    </PageShell>
  )
}

function TimeZoneCard() {
  const { user, hydrate } = useCurrentUser()
  const saved = user?.timezone ?? BUSINESS_TIMEZONE
  const [choice, setChoice] = useState<TimeZoneName>(saved)
  const [now] = useState(() => new Date().toISOString())
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  async function save(event: FormEvent) {
    event.preventDefault()
    setProblem(null)
    setSaving(true)
    try {
      // Redraws the whole app in the new zone, this card included.
      hydrate(await withSession((token) => updateMyTimezone(choice, token)))
    } catch (err) {
      setProblem(failureFor(err))
      setSaving(false)
    }
  }

  return (
    <section className={CARD}>
      <h2 id="time-zone-heading" className="text-lg font-medium leading-[120%] text-ink">
        Time zone
      </h2>
      <p className="mt-1 text-sm leading-[150%] text-slate">
        Every time in the CRM is shown in this zone, and &ldquo;today&rdquo; and report dates
        follow it.
      </p>
      <form onSubmit={save} noValidate className="mt-4 space-y-4">
        {problem && <Alert>{problem}</Alert>}
        <RadioGroup
          aria-labelledby="time-zone-heading"
          value={choice}
          onChange={(event) => setChoice(event.target.value as TimeZoneName)}
          className="flex flex-col items-start gap-2"
        >
          {TIME_ZONES.map(({ value, label, city }) => (
            <FormControlLabel
              key={value}
              value={value}
              sx={RADIO_ROW_SX}
              control={<Radio size="small" disableRipple sx={RADIO_CONTROL_SX} />}
              label={
                <span className="flex flex-col">
                  <span className="text-ink">{label}</span>
                  {/* The time there now, so the choice reads as a clock, not a code. */}
                  <span className="text-xs leading-[150%] text-slate">
                    {city} · {formatTime(now, value)}
                  </span>
                </span>
              }
            />
          ))}
        </RadioGroup>
        <div className="w-[140px]">
          <Button
            type="submit"
            size="small"
            disabled={choice === saved}
            isLoading={saving}
            loadingText="Saving…"
          >
            Save
          </Button>
        </div>
      </form>
    </section>
  )
}

function PasswordCard() {
  const [changed, setChanged] = useState(false)
  return (
    <section className={CARD}>
      <h2 className="text-lg font-medium leading-[120%] text-ink">Password</h2>
      <div className="mt-4 space-y-4">
        <ChangePasswordForm submitLabel="Change password" onChanged={() => setChanged(true)} />
        {changed && (
          <p role="status" className="text-sm leading-[150%] text-status-green">
            Password changed. Your other devices are signed out, and you may be asked to sign in
            again here with the new password.
          </p>
        )}
      </div>
    </section>
  )
}

/**
 * Whether every signed-in browser is asked for its location. Super Admin only:
 * the API refuses anyone else. Each person still sees the browser's own
 * permission prompt and an on-screen notice while it is on.
 */
function LocationTrackingCard() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    withSession((token) => getLocationTracking(token))
      .then((setting) => {
        if (!cancelled) setEnabled(setting.enabled)
      })
      .catch((err) => {
        if (!cancelled) setProblem(failureFor(err))
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function change(next: boolean) {
    setProblem(null)
    setSaving(true)
    try {
      const saved = await withSession((token) => setLocationTracking(next, token))
      setEnabled(saved.enabled)
    } catch (err) {
      setProblem(failureFor(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className={CARD}>
      <h2 className="text-lg font-medium leading-[120%] text-ink">Location tracking</h2>
      <p className="mt-1 text-sm leading-[150%] text-slate">
        When on, each signed-in browser asks its user to share their location, and sends it about
        every 15 minutes while the tab is open. Everyone sees the browser&rsquo;s permission prompt
        and a notice on screen, and a refusal is recorded as such. When off, nothing is asked or
        stored. Only a Super Admin changes this, and each change is recorded.
      </p>
      <div className="mt-4 space-y-3">
        {problem && <Alert>{problem}</Alert>}
        <FormControlLabel
          control={
            <Switch
              checked={enabled === true}
              disabled={enabled === null || saving}
              onChange={(event) => void change(event.target.checked)}
            />
          }
          label={enabled ? 'Location tracking is on' : 'Location tracking is off'}
        />
      </div>
    </section>
  )
}
