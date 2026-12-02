'use client'

import { Segmented } from '@/components/ui/Segmented'

export type RangePreset = 'today' | '7d' | '30d' | 'custom'
export type DeskRange = { preset: RangePreset; start: string; end: string }

const PRESETS: readonly { value: RangePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'custom', label: 'Custom' },
]

function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** A range in the viewer's own days: `start` and `end` are local dates, inclusive. */
export function presetRange(preset: Exclude<RangePreset, 'custom'>): DeskRange {
  const today = new Date()
  const start = new Date(today)
  if (preset === '7d') start.setDate(start.getDate() - 6)
  if (preset === '30d') start.setDate(start.getDate() - 29)
  return { preset, start: localDay(start), end: localDay(today) }
}

/** The API's `from` and `to`: the start of the first day to the end of the last, as instants. */
export function rangeQuery(range: DeskRange): string {
  const from = new Date(`${range.start}T00:00:00`)
  const to = new Date(`${range.end}T23:59:59.999`)
  return `from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`
}

export function RangePicker({ value, onChange }: { value: DeskRange; onChange: (next: DeskRange) => void }) {
  const today = localDay(new Date())
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Segmented
        label="Date range"
        options={PRESETS}
        value={value.preset}
        onChange={(preset) => onChange(preset === 'custom' ? { ...value, preset } : presetRange(preset))}
      />
      {value.preset === 'custom' ? (
        <span className="flex items-center gap-2 text-sm text-body-text">
          <input
            type="date"
            aria-label="From"
            value={value.start}
            max={value.end}
            onChange={(e) => e.target.value && onChange({ ...value, start: e.target.value })}
            className="rounded-md border-hairline border-slate bg-white px-2 py-1.5 text-sm text-ink"
          />
          to
          <input
            type="date"
            aria-label="To"
            value={value.end}
            min={value.start}
            max={today}
            onChange={(e) => e.target.value && onChange({ ...value, end: e.target.value })}
            className="rounded-md border-hairline border-slate bg-white px-2 py-1.5 text-sm text-ink"
          />
        </span>
      ) : null}
    </div>
  )
}
