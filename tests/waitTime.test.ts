import { expect, it } from 'vitest'
import { formatWaitTime, formatWaitTimeLabel } from '@/lib/format'

it('shows a wait in hours from an hour, and in days from a day', () => {
  const now = Date.parse('2026-12-18T15:00:00Z')
  const said = (seconds: number) => {
    const since = new Date(now - seconds * 1000).toISOString()
    return [formatWaitTime(since, now), formatWaitTimeLabel(since, now)]
  }
  const MIN = 60
  const HOUR = 60 * MIN
  expect(said(3 * MIN + 12)).toEqual(['03:12', '3 minutes 12 seconds'])
  expect(said(HOUR - 1)).toEqual(['59:59', '59 minutes 59 seconds'])
  expect(said(HOUR)).toEqual(['1h 0m', '1 hour 0 minutes'])
  expect(said(24 * HOUR - 1)).toEqual(['23h 59m', '23 hours 59 minutes'])
  expect(said(24 * HOUR)).toEqual(['1d 0h', '1 day 0 hours'])
  expect(said(3048 * MIN + 59)).toEqual(['2d 2h', '2 days 2 hours'])
})
