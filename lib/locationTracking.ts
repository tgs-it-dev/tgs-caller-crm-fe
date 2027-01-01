import { authError } from '@/lib/auth'
import { apiUrl } from '@/lib/apiUrl'

/**
 * Location tracking: whether the browser is asked where its user is, and what
 * it answered. A Super Admin turns it on or off; while it is off nothing is
 * asked and nothing is sent.
 */

export type LocationReport =
  | {
      status: 'granted'
      latitude: number
      longitude: number
      accuracy_m: number | null
      captured_at: string
    }
  | { status: 'denied' }
  | { status: 'unavailable' }

export type LocationTracking = { enabled: boolean }

function headers(token: string): HeadersInit {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
}

/** Whether tracking is on. Any signed-in user may read it, because each browser needs to know. */
export async function getLocationTracking(token: string): Promise<LocationTracking> {
  const res = await fetch(apiUrl('/settings/location-tracking'), { headers: headers(token) })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<LocationTracking>
}

/** Turn tracking on or off. Super Admin only; the API records who did it. */
export async function setLocationTracking(
  enabled: boolean,
  token: string
): Promise<LocationTracking> {
  const res = await fetch(apiUrl('/admin/settings/location-tracking'), {
    method: 'PUT',
    headers: headers(token),
    body: JSON.stringify({ enabled }),
  })
  if (!res.ok) throw await authError(res)
  return res.json() as Promise<LocationTracking>
}

/** Send what this browser answered. The API stores nothing while tracking is off. */
export async function reportLocation(report: LocationReport, token: string): Promise<void> {
  const res = await fetch(apiUrl('/auth/me/location'), {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify(report),
  })
  if (!res.ok) throw await authError(res)
}

/** Ask the browser once. It never rejects: a refusal or a failure is a report too. */
export function readBrowserLocation(): Promise<LocationReport> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      resolve({ status: 'unavailable' })
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          status: 'granted',
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy_m: Number.isFinite(position.coords.accuracy) ? position.coords.accuracy : null,
          captured_at: new Date(position.timestamp).toISOString(),
        }),
      (error) => resolve({ status: error.code === error.PERMISSION_DENIED ? 'denied' : 'unavailable' }),
      // A fix up to five minutes old is enough: this is where they are, not a track.
      { enableHighAccuracy: false, timeout: 15_000, maximumAge: 5 * 60_000 }
    )
  })
}
