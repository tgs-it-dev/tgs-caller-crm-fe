import type { ReactNode } from 'react'
import type { CloserQualificationSnapshot } from '@/lib/closer'
import { formatMileage, formatPhone } from '@/lib/format'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="border-b-hairline border-light-grey pb-2 text-base font-semibold leading-[120%] text-ink">
        {title}
      </h3>
      <dl className="space-y-2">{children}</dl>
    </section>
  )
}

function Row({
  label,
  value,
  optional = false,
}: {
  label: string
  value: string
  /** A field most leads leave blank: left out when it is, rather than drawn as a dash. */
  optional?: boolean
}) {
  const text = value.trim()
  if (optional && !text) return null
  return (
    <div className="grid grid-cols-1 gap-1 [&>*]:min-w-0 sm:grid-cols-2 sm:gap-x-8">
      <dt className="text-sm font-normal leading-[150%] text-body-text">{label}</dt>
      <dd className="break-words text-base font-medium leading-[150%] text-ink">{text || '—'}</dd>
    </div>
  )
}

export function QualificationSnapshot({
  snapshot,
  transferredBy = null,
  isLoading = false,
  action = null,
}: {
  snapshot: CloserQualificationSnapshot | null
  /** The fronter who sent the call; null leaves the line out. */
  transferredBy?: string | null
  isLoading?: boolean
  /** Sits beside the title, such as the closer's Edit. */
  action?: ReactNode
}) {
  return (
    // Same dashed live-card border as Queue "Waiting / Ringing".
    <div className="h-full rounded-xl border-2 border-dashed border-relay-blue bg-white p-5">
      <div className="flex items-center justify-between gap-4 border-b-hairline border-light-grey pb-4">
        <h2 className="text-lg font-medium leading-[120%] text-ink">Lead Details</h2>
        {action}
      </div>
      {transferredBy && (
        <dl className="mt-4">
          <Row label="Transferred by:" value={transferredBy} />
        </dl>
      )}
      {snapshot ? (
        <div className="mt-4 space-y-6">
          <Section title="Personal">
            <Row label="First name:" value={snapshot.first_name} />
            <Row label="Last name:" value={snapshot.last_name} />
            <Row
              label="Phone:"
              value={snapshot.phone_no ? formatPhone(snapshot.phone_no) : ''}
            />
            <Row label="Email:" value={snapshot.email} optional />
            <Row label="Address:" value={snapshot.address} optional />
            <Row label="Company:" value={snapshot.company} optional />
          </Section>

          <Section title="Vehicle">
            <Row label="Make:" value={snapshot.vehicle_make} />
            <Row label="Model:" value={snapshot.vehicle_model} />
            <Row label="Year:" value={snapshot.vehicle_year} />
            <Row
              label="Mileage:"
              value={snapshot.mileage ? formatMileage(snapshot.mileage) : ''}
              optional
            />
          </Section>

          <Section title="Identity">
            <Row label="VIN:" value={snapshot.vin} />
            <Row label="License plate:" value={snapshot.license_plate} />
          </Section>
        </div>
      ) : (
        !isLoading && (
          <p className="mt-4 text-sm leading-[150%] text-slate">
            No lead details found for this call.
          </p>
        )
      )}
    </div>
  )
}
