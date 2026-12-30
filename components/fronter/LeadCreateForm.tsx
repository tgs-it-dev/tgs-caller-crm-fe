'use client'

import { type FormEvent, type ReactNode } from 'react'
import FormControlLabel from '@mui/material/FormControlLabel'
import Radio from '@mui/material/Radio'
import RadioGroup from '@mui/material/RadioGroup'
import { ClosersTable } from '@/components/workspace/ClosersTable'
import { Alert } from '@/components/ui/Alert'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import type { DispositionResponse } from '@/lib/dispositions'
import {
  LEAD_ADDRESS_MAX,
  LEAD_COMPANY_MAX,
  LEAD_EMAIL_MAX,
  LEAD_FIELD_MAX,
  LEAD_NAME_MAX,
  LEAD_PHONE_MAX,
  LEAD_PHONE_MIN,
  MILEAGE_MAX,
  MILEAGE_MIN,
  VEHICLE_YEAR_MAX,
  VEHICLE_YEAR_MIN,
  isLeadEmail,
  mileageOf,
  type LeadResponse,
  type LeadUpdate,
  type NewLead,
} from '@/lib/leads'
import type { AvailableCloserItem } from '@/lib/transfers'

/** Figma Signal red — required marker matching Active Call checklist. */
function RequiredMark() {
  return (
    <span aria-hidden className="text-signal-red">
      {' *'}
    </span>
  )
}

/** Matches UserFormDialog / Checkbox row sizing for MUI radios. */
const RADIO_ROW_SX = {
  m: 0,
  gap: 1.25,
  alignItems: 'center',
  '& .MuiFormControlLabel-label': { fontSize: '0.875rem', lineHeight: '20px' },
} as const

const RADIO_CONTROL_SX = {
  p: 0,
  color: 'slate.main',
  '&.Mui-checked': { color: 'navy.main' },
  '& .MuiSvgIcon-root': { fontSize: 18 },
} as const

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-5">
      <h3 className="border-b-hairline border-light-grey pb-3 text-base font-semibold leading-[120%] text-ink">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** Agent picks one identity field; BE requires at least one of VIN / plate. */
export type LeadIdentityKind = 'vin' | 'license_plate'

export type LeadCreateFormValues = {
  first_name: string
  last_name: string
  phone_no: string
  /** Optional, like address, company and mileage: blank is sent as null. */
  email: string
  address: string
  company: string
  vehicle_make: string
  vehicle_year: string
  vehicle_model: string
  /** As typed, commas allowed; sent as a whole number. */
  mileage: string
  /** Which identity field the agent is filling — the other is sent as null. */
  identity_kind: LeadIdentityKind
  vin: string
  license_plate: string
  /** Empty until the fronter picks one; saving needs one. */
  disposition_id: string
}

export const EMPTY_LEAD_CREATE_FORM: LeadCreateFormValues = {
  first_name: '',
  last_name: '',
  phone_no: '',
  email: '',
  address: '',
  company: '',
  vehicle_make: '',
  vehicle_year: '',
  vehicle_model: '',
  mileage: '',
  identity_kind: 'vin',
  vin: '',
  license_plate: '',
  disposition_id: '',
}

/** Client checks that mirror BE LeadCreateRequest / LeadFormFields. */
export function validateLeadCreateForm(
  values: LeadCreateFormValues,
  { phoneRequired = true, bothIds = false }: { phoneRequired?: boolean; bothIds?: boolean } = {}
): Record<string, string> {
  const found: Record<string, string> = {}
  if (!values.first_name.trim()) found.first_name = 'Enter a first name.'
  if (!values.last_name.trim()) found.last_name = 'Enter a last name.'

  if (phoneRequired) {
    const phone = values.phone_no.trim()
    if (!phone) found.phone_no = 'Enter a phone number.'
    else if (phone.length < LEAD_PHONE_MIN || phone.length > LEAD_PHONE_MAX) {
      found.phone_no = `Enter a phone number between ${LEAD_PHONE_MIN} and ${LEAD_PHONE_MAX} characters.`
    }
  }

  const email = values.email.trim()
  if (email && (email.length > LEAD_EMAIL_MAX || !isLeadEmail(email))) {
    found.email = 'Enter an email such as name@example.com.'
  }
  if (values.address.trim().length > LEAD_ADDRESS_MAX) {
    found.address = `Keep the address to ${LEAD_ADDRESS_MAX} characters.`
  }
  if (values.company.trim().length > LEAD_COMPANY_MAX) {
    found.company = `Keep the company to ${LEAD_COMPANY_MAX} characters.`
  }
  if (values.mileage.trim() && mileageOf(values.mileage) === null) {
    found.mileage = `Enter a whole number from ${MILEAGE_MIN} to ${MILEAGE_MAX.toLocaleString('en-US')}.`
  }

  if (!values.vehicle_make.trim()) found.vehicle_make = 'Enter the vehicle make.'
  if (!values.vehicle_model.trim()) found.vehicle_model = 'Enter the vehicle model.'

  const yearRaw = values.vehicle_year.trim()
  if (!yearRaw) found.vehicle_year = 'Enter the vehicle year.'
  else {
    const year = Number(yearRaw)
    if (!Number.isInteger(year) || year < VEHICLE_YEAR_MIN || year > VEHICLE_YEAR_MAX) {
      found.vehicle_year = `Enter a year between ${VEHICLE_YEAR_MIN} and ${VEHICLE_YEAR_MAX}.`
    }
  }

  if (bothIds) {
    if (!values.vin.trim() && !values.license_plate.trim()) {
      found.vin = 'Enter the VIN or the license plate.'
    }
  } else if (values.identity_kind === 'vin') {
    if (!values.vin.trim()) found.vin = 'Enter the VIN.'
  } else if (!values.license_plate.trim()) {
    found.license_plate = 'Enter the license plate.'
  }

  return found
}

function identityPayload(values: LeadCreateFormValues): Pick<NewLead, 'vin' | 'license_plate'> {
  if (values.identity_kind === 'vin') {
    return { vin: values.vin.trim(), license_plate: null }
  }
  return { vin: null, license_plate: values.license_plate.trim() }
}

/**
 * The optional lead fields, always sent: the form opens filled from the lead, so
 * an untouched one goes back as it was and a cleared one, as null, clears it.
 */
function extrasPayload(
  values: LeadCreateFormValues
): Pick<NewLead, 'email' | 'address' | 'company' | 'mileage'> {
  return {
    email: values.email.trim().toLowerCase() || null,
    address: values.address.trim() || null,
    company: values.company.trim() || null,
    mileage: mileageOf(values.mileage),
  }
}

export function leadCreatePayload(values: LeadCreateFormValues): NewLead {
  return {
    first_name: values.first_name.trim(),
    last_name: values.last_name.trim(),
    phone_no: values.phone_no.trim(),
    ...extrasPayload(values),
    vehicle_make: values.vehicle_make.trim(),
    vehicle_year: Number(values.vehicle_year.trim()),
    vehicle_model: values.vehicle_model.trim(),
    ...identityPayload(values),
  }
}

/** PATCH body — phone is not on LeadUpdateRequest. */
export function leadUpdatePayload(values: LeadCreateFormValues): LeadUpdate {
  return {
    first_name: values.first_name.trim(),
    last_name: values.last_name.trim(),
    ...extrasPayload(values),
    vehicle_make: values.vehicle_make.trim(),
    vehicle_year: Number(values.vehicle_year.trim()),
    vehicle_model: values.vehicle_model.trim(),
    ...identityPayload(values),
  }
}

/** The form filled from a lead, or from anything carrying its fields, such as an Own Sale lookup. */
export function leadFormValuesFromLead(
  lead: Pick<
    LeadResponse,
    | 'first_name'
    | 'last_name'
    | 'phone_no'
    | 'email'
    | 'address'
    | 'company'
    | 'vehicle_make'
    | 'vehicle_year'
    | 'vehicle_model'
    | 'mileage'
    | 'vin'
    | 'license_plate'
  >
): LeadCreateFormValues {
  const vin = lead.vin ?? ''
  const plate = lead.license_plate ?? ''
  return {
    first_name: lead.first_name ?? '',
    last_name: lead.last_name ?? '',
    phone_no: lead.phone_no,
    email: lead.email ?? '',
    address: lead.address ?? '',
    company: lead.company ?? '',
    vehicle_make: lead.vehicle_make ?? '',
    vehicle_year: lead.vehicle_year != null ? String(lead.vehicle_year) : '',
    vehicle_model: lead.vehicle_model ?? '',
    mileage: lead.mileage != null ? String(lead.mileage) : '',
    // Prefer VIN when both exist; plate-only rows open on plate.
    identity_kind: vin.trim() ? 'vin' : plate.trim() ? 'license_plate' : 'vin',
    vin,
    license_plate: plate,
    disposition_id: '',
  }
}

export function LeadCreateForm({
  formId,
  values,
  onChange,
  problems,
  banner,
  onSubmit,
  dispositions = null,
  closers = null,
  selectedCloserUserId = null,
  onCloserSelect,
  phoneLocked = false,
  bothIds = false,
}: {
  formId: string
  values: LeadCreateFormValues
  onChange: (patch: Partial<LeadCreateFormValues>) => void
  problems: Record<string, string>
  banner: string | null
  onSubmit: (event: FormEvent) => void
  /**
   * Fronter catalogue for the Disposition section. Omit on the admin Add Lead
   * dialog — admins do not disposition from create.
   */
  dispositions?: DispositionResponse[] | null
  /** Available closers when the chosen disposition allows transfer. */
  closers?: AvailableCloserItem[] | null
  selectedCloserUserId?: string | null
  onCloserSelect?: (userId: string | null) => void
  /** Edit mode — phone cannot change after create. */
  phoneLocked?: boolean
  /** Show VIN and license plate together, for an edit that must keep both. */
  bothIds?: boolean
}) {
  const selectedDisposition =
    dispositions?.find((row) => row.id === values.disposition_id) ?? null
  const showTransfer = Boolean(selectedDisposition?.allows_transfer && closers)
  return (
    <form id={formId} onSubmit={onSubmit} noValidate className="space-y-8 pt-1">
      {banner && <Alert>{banner}</Alert>}

      <Section title="Personal">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label={
              <>
                First name
                <RequiredMark />
              </>
            }
            value={values.first_name}
            onChange={(e) => onChange({ first_name: e.target.value })}
            error={Boolean(problems.first_name)}
            helperText={problems.first_name}
            maxLength={LEAD_NAME_MAX}
            autoFocus
          />
          <Input
            label={
              <>
                Last name
                <RequiredMark />
              </>
            }
            value={values.last_name}
            onChange={(e) => onChange({ last_name: e.target.value })}
            error={Boolean(problems.last_name)}
            helperText={problems.last_name}
            maxLength={LEAD_NAME_MAX}
          />
        </div>
        <Input
          label={
            <>
              Phone
              {!phoneLocked && <RequiredMark />}
            </>
          }
          type="tel"
          value={values.phone_no}
          onChange={(e) => onChange({ phone_no: e.target.value })}
          error={Boolean(problems.phone_no)}
          helperText={problems.phone_no}
          placeholder="212 555 0100"
          maxLength={LEAD_PHONE_MAX}
          disabled={phoneLocked}
        />
        <Input
          label="Email (optional)"
          type="email"
          value={values.email}
          onChange={(e) => onChange({ email: e.target.value })}
          error={Boolean(problems.email)}
          helperText={problems.email}
          maxLength={LEAD_EMAIL_MAX}
        />
        <Input
          label="Address (optional)"
          value={values.address}
          onChange={(e) => onChange({ address: e.target.value })}
          error={Boolean(problems.address)}
          helperText={problems.address}
          maxLength={LEAD_ADDRESS_MAX}
        />
        <Input
          label="Company (optional)"
          value={values.company}
          onChange={(e) => onChange({ company: e.target.value })}
          error={Boolean(problems.company)}
          helperText={problems.company}
          maxLength={LEAD_COMPANY_MAX}
        />
      </Section>

      <Section title="Vehicle">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label={
              <>
                Make
                <RequiredMark />
              </>
            }
            value={values.vehicle_make}
            onChange={(e) => onChange({ vehicle_make: e.target.value })}
            error={Boolean(problems.vehicle_make)}
            helperText={problems.vehicle_make}
            maxLength={LEAD_FIELD_MAX}
          />
          <Input
            label={
              <>
                Model
                <RequiredMark />
              </>
            }
            value={values.vehicle_model}
            onChange={(e) => onChange({ vehicle_model: e.target.value })}
            error={Boolean(problems.vehicle_model)}
            helperText={problems.vehicle_model}
            maxLength={LEAD_FIELD_MAX}
          />
          <Input
            label={
              <>
                Year
                <RequiredMark />
              </>
            }
            type="number"
            value={values.vehicle_year}
            onChange={(e) => onChange({ vehicle_year: e.target.value })}
            error={Boolean(problems.vehicle_year)}
            helperText={problems.vehicle_year}
            min={VEHICLE_YEAR_MIN}
            max={VEHICLE_YEAR_MAX}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Mileage (optional)"
            inputMode="numeric"
            value={values.mileage}
            onChange={(e) => onChange({ mileage: e.target.value })}
            error={Boolean(problems.mileage)}
            helperText={problems.mileage}
            placeholder="45,000"
            maxLength={9}
          />
        </div>
      </Section>
      {bothIds ? (
        <Section title="Identity">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="VIN"
              value={values.vin}
              onChange={(e) => onChange({ vin: e.target.value })}
              error={Boolean(problems.vin)}
              helperText={problems.vin}
              maxLength={LEAD_FIELD_MAX}
            />
            <Input
              label="License plate"
              value={values.license_plate}
              onChange={(e) => onChange({ license_plate: e.target.value })}
              error={Boolean(problems.license_plate)}
              helperText={problems.license_plate}
              maxLength={LEAD_FIELD_MAX}
            />
          </div>
        </Section>
      ) : (
        <Section title="Identity">
          <fieldset className="space-y-4">
            <legend className="mb-1 text-sm font-medium leading-[150%] text-ink">
              Identify with
              <RequiredMark />
            </legend>
            <RadioGroup
              row
              value={values.identity_kind}
              onChange={(event) =>
                onChange({ identity_kind: event.target.value as LeadIdentityKind })
              }
              className="flex flex-wrap gap-x-6 gap-y-2"
            >
              <FormControlLabel
                value="vin"
                sx={RADIO_ROW_SX}
                control={<Radio size="small" disableRipple sx={RADIO_CONTROL_SX} />}
                label="VIN"
              />
              <FormControlLabel
                value="license_plate"
                sx={RADIO_ROW_SX}
                control={<Radio size="small" disableRipple sx={RADIO_CONTROL_SX} />}
                label="License plate"
              />
            </RadioGroup>
            {values.identity_kind === 'vin' ? (
              <Input
                label={
                  <>
                    VIN
                    <RequiredMark />
                  </>
                }
                value={values.vin}
                onChange={(e) => onChange({ vin: e.target.value })}
                error={Boolean(problems.vin)}
                helperText={problems.vin}
                maxLength={LEAD_FIELD_MAX}
              />
            ) : (
              <Input
                label={
                  <>
                    License plate
                    <RequiredMark />
                  </>
                }
                value={values.license_plate}
                onChange={(e) => onChange({ license_plate: e.target.value })}
                error={Boolean(problems.license_plate)}
                helperText={problems.license_plate}
                maxLength={LEAD_FIELD_MAX}
              />
            )}
          </fieldset>
        </Section>
      )}

      {dispositions && (
        <Section title="Disposition">
          <Select
            label={
              <>
                Call outcome
                <RequiredMark />
              </>
            }
            value={values.disposition_id}
            onChange={(e) => onChange({ disposition_id: e.target.value })}
          >
            <option value="">Choose an outcome</option>
            {dispositions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </Select>
          {problems.disposition_id && (
            <p className="text-sm leading-[150%] text-signal-red">{problems.disposition_id}</p>
          )}
        </Section>
      )}

      {showTransfer && closers && onCloserSelect && (
        <Section title="Transfer to closer">
          <ClosersTable
            closers={closers}
            selectedUserId={selectedCloserUserId}
            onSelect={onCloserSelect}
          />
          {problems.closer && (
            <p className="text-sm leading-[150%] text-signal-red">{problems.closer}</p>
          )}
        </Section>
      )}
    </form>
  )
}
