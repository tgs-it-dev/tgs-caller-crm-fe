'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import {
  LeadCreateForm,
  leadFormValuesFromLead,
  leadUpdatePayload,
  validateLeadCreateForm,
  type LeadCreateFormValues,
} from '@/components/fronter/LeadCreateForm'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { AuthError } from '@/lib/auth'
import { policyNumberOf, updatePolicyNumber } from '@/lib/cart'
import { formatDateTime } from '@/lib/format'
import { getLead, updateLead, type LeadHistory } from '@/lib/leads'
import { withSession } from '@/lib/session'
import { tokens } from '@/lib/theme'

// What a Super Admin can correct from a lead's full view.

const POLICY_NUMBER_MAX = 64

/** The API's problems under the fields on screen, anything else as one line at the top. */
function failure(
  err: unknown,
  shown: string[]
): { fields: Record<string, string>; banner: string | null } {
  if (!(err instanceof AuthError)) {
    return { fields: {}, banner: 'Something went wrong. Please try again.' }
  }
  const named = err.fields.filter((field) => shown.includes(field.field as string))
  if (named.length > 0) {
    return {
      fields: Object.fromEntries(named.map((field) => [field.field as string, field.message])),
      banner: null,
    }
  }
  if (err.status === 401) {
    return { fields: {}, banner: 'Your session has ended. Please sign in again.' }
  }
  if (err.status === 403) return { fields: {}, banner: 'You no longer have access to edit this.' }
  return { fields: {}, banner: err.message }
}

function OnACall() {
  return (
    <p
      role="status"
      className="rounded-lg px-3 py-2 text-sm leading-[150%] text-ink"
      style={{ backgroundColor: tokens.badge.waiting }}
    >
      A closer is on a call with this lead. Your change may be overwritten if they save too.
    </p>
  )
}

function Actions({
  formId,
  saving,
  disabled,
  onClose,
}: {
  formId: string
  saving: boolean
  disabled: boolean
  onClose: () => void
}) {
  return (
    <div className="flex w-full gap-3">
      <Button variant="secondary" onClick={onClose} disabled={saving}>
        Cancel
      </Button>
      <Button type="submit" form={formId} isLoading={saving} loadingText="Saving…" disabled={disabled}>
        Save
      </Button>
    </div>
  )
}

/** Name, vehicle, VIN and license plate. The phone is shown but can't change. */
export function LeadDetailsDialog({
  history,
  onClose,
  onSaved,
}: {
  history: LeadHistory
  onClose: () => void
  onSaved: () => void
}) {
  const formId = useId()
  const leadId = history.lead.id
  const [values, setValues] = useState<LeadCreateFormValues | null>(null)
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [banner, setBanner] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // The history carries one display name, so first and last come from the lead itself.
  useEffect(() => {
    let cancelled = false
    withSession((token) => getLead(leadId, token))
      .then((lead) => {
        if (!cancelled) setValues(leadFormValuesFromLead(lead))
      })
      .catch(() => {
        if (!cancelled) setBanner('Could not load this lead. Close this and try again.')
      })
    return () => {
      cancelled = true
    }
  }, [leadId])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!values || saving) return
    const found = validateLeadCreateForm(values, { phoneRequired: false, bothIds: true })
    setProblems(found)
    setBanner(null)
    if (Object.keys(found).length > 0) return

    setSaving(true)
    try {
      await withSession((token) =>
        updateLead(
          leadId,
          {
            ...leadUpdatePayload(values),
            // Saving replaces both, so one left out would be erased.
            vin: values.vin.trim() || null,
            license_plate: values.license_plate.trim() || null,
          },
          token
        )
      )
      onSaved()
    } catch (err) {
      const { fields, banner: message } = failure(err, Object.keys(values))
      setProblems(fields)
      setBanner(message)
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      title="Edit lead"
      onClose={onClose}
      busy={saving}
      maxWidth="sm"
      actions={<Actions formId={formId} saving={saving} disabled={!values} onClose={onClose} />}
    >
      <div className="space-y-4">
        {history.status.with_closer && <OnACall />}
        {history.carts.length > 1 && (
          <p className="text-sm leading-[150%] text-slate">
            The vehicle is shared by all of this lead&apos;s sales.
          </p>
        )}
        {values ? (
          <LeadCreateForm
            formId={formId}
            values={values}
            onChange={(next) => setValues({ ...values, ...next })}
            problems={problems}
            banner={banner}
            onSubmit={(event) => void submit(event)}
            phoneLocked
            bothIds
          />
        ) : banner ? (
          <Alert>{banner}</Alert>
        ) : (
          <p className="text-sm text-slate">Loading…</p>
        )}
      </div>
    </Dialog>
  )
}

/** One sale's policy number. A lead's other sales keep theirs. */
export function PolicyNumberDialog({
  cart,
  onACall,
  onClose,
  onSaved,
}: {
  cart: LeadHistory['carts'][number]
  onACall: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const formId = useId()
  const [value, setValue] = useState(cart.policy_number ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [banner, setBanner] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const number = policyNumberOf(value)
  const unchanged = !number || number === cart.policy_number

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (unchanged || saving) return
    setProblem(null)
    setBanner(null)
    setSaving(true)
    try {
      await withSession((token) => updatePolicyNumber(cart.interaction_id, number, token))
      onSaved()
    } catch (err) {
      const { fields, banner: message } = failure(err, ['policy_number'])
      setProblem(fields.policy_number ?? null)
      setBanner(message)
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      title={cart.policy_number ? 'Edit policy number' : 'Add policy number'}
      onClose={onClose}
      busy={saving}
      actions={<Actions formId={formId} saving={saving} disabled={unchanged} onClose={onClose} />}
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="space-y-4 pt-1">
        {banner && <Alert>{banner}</Alert>}
        {onACall && <OnACall />}
        <p className="text-sm leading-[150%] text-slate">
          For the sale saved {formatDateTime(cart.saved_at)}.
        </p>
        <Input
          label="Policy number"
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setProblem(null)
          }}
          error={Boolean(problem)}
          helperText={problem ?? undefined}
          maxLength={POLICY_NUMBER_MAX}
          autoFocus
        />
      </form>
    </Dialog>
  )
}
