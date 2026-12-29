import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { LeadCard } from '@/components/admin/LeadDetailScreen'
import { QualificationSnapshot } from '@/components/closer/QualificationSnapshot'
import { AgentWorkUploadTab } from '@/components/dataUpload/AgentWorkUploadTab'
import {
  EMPTY_LEAD_CREATE_FORM,
  leadCreatePayload,
  leadFormValuesFromLead,
  leadUpdatePayload,
  validateLeadCreateForm,
  type LeadCreateFormValues,
} from '@/components/fronter/LeadCreateForm'
import { EMPTY_CART_FORM, checkCart, formFromCart, toSaveRequest, type CartResponse } from '@/lib/cart'
import { snapshotFromQualification } from '@/lib/closer'
import type { LeadHistory } from '@/lib/leads'
import type { QualificationResponse } from '@/lib/qualification'

// The sales sheet's fields: Email, Address, Company and Mileage on the lead, and
// Plan (months) on the card, through the forms, the views and the upload help.

afterEach(cleanup)

const FORM: LeadCreateFormValues = {
  ...EMPTY_LEAD_CREATE_FORM,
  first_name: 'Jordan',
  last_name: 'Lee',
  phone_no: '3235550100',
  vehicle_make: 'Toyota',
  vehicle_year: '2019',
  vehicle_model: 'Camry',
  vin: 'VIN123',
}

describe('the lead form', () => {
  it('sends the optional fields cleaned, and blank ones as null so a cleared one clears', () => {
    const typed = {
      ...FORM,
      email: '  Jordan.Lee@Example.COM ',
      address: ' 1450 Sunset Blvd ',
      company: '',
      mileage: '45,000',
    }
    const extras = { email: 'jordan.lee@example.com', address: '1450 Sunset Blvd', company: null, mileage: 45000 }
    expect(leadCreatePayload(typed)).toMatchObject(extras)
    expect(leadUpdatePayload(typed)).toMatchObject(extras)
    expect(leadUpdatePayload(FORM)).toMatchObject({ email: null, address: null, company: null, mileage: null })
  })

  it('refuses a bad email, a long address or company, and a mileage that is not whole miles', () => {
    const problems = (patch: Partial<LeadCreateFormValues>) =>
      Object.keys(validateLeadCreateForm({ ...FORM, ...patch }))
    expect(problems({ email: 'name@example.com', mileage: '45,000', address: 'x'.repeat(500) })).toEqual([])
    expect(problems({ email: 'name@example' })).toEqual(['email'])
    expect(problems({ address: 'x'.repeat(501) })).toEqual(['address'])
    expect(problems({ company: 'x'.repeat(121) })).toEqual(['company'])
    for (const mileage of ['45000.5', '-1', '2000001', '4,50', 'lots']) {
      expect(problems({ mileage })).toEqual(['mileage'])
    }
  })

  it('opens filled from the lead, as Edit, Own Sale and the Super Admin edit read it', () => {
    const values = leadFormValuesFromLead({
      first_name: 'Jordan',
      last_name: 'Lee',
      phone_no: '+13235550100',
      email: 'jordan@example.com',
      address: null,
      company: 'Lee Landscaping',
      vehicle_make: 'Toyota',
      vehicle_year: 2019,
      vehicle_model: 'Camry',
      mileage: 45000,
      vin: 'VIN123',
      license_plate: null,
    })
    expect(values).toMatchObject({ email: 'jordan@example.com', address: '', company: 'Lee Landscaping', mileage: '45000' })
  })
})

describe("the closer's Lead Details", () => {
  it('reads the fields from the lead and leaves blank ones out', () => {
    const snapshot = snapshotFromQualification({
      snapshot_json: {},
      customer: {
        lead_id: 'lead-1',
        phone_no: '+13235550100',
        first_name: 'Jordan',
        last_name: 'Lee',
        email: 'jordan@example.com',
        address: null,
        company: null,
        mileage: 45000,
      },
    } as unknown as QualificationResponse)
    render(<QualificationSnapshot snapshot={snapshot} />)
    screen.getByText('jordan@example.com')
    screen.getByText('45,000')
    expect(screen.queryByText('Address:')).toBeNull()
    expect(screen.queryByText('Company:')).toBeNull()
  })
})

describe("the lead's full view", () => {
  it('shows the fields that are set and leaves the rest out', () => {
    const lead: LeadHistory['lead'] = {
      id: 'lead-1',
      lead_name: 'Jordan Lee',
      phone_no: '+13235550100',
      email: null,
      address: '1450 Sunset Blvd',
      company: 'Lee Landscaping',
      vehicle_year: 2019,
      vehicle_make: 'Toyota',
      vehicle_model: 'Camry',
      mileage: 45000,
      vin: 'VIN123',
      license_plate: null,
      team_id: 't',
      team_name: 'East',
      source: 'manual',
      created_at: '2026-12-01T15:00:00Z',
      updated_at: '2026-12-01T15:00:00Z',
      added_by_name: null,
    }
    render(<LeadCard lead={lead} />)
    screen.getByText('1450 Sunset Blvd')
    screen.getByText('Lee Landscaping')
    screen.getByText('45,000')
    expect(screen.queryByText('Email')).toBeNull()
  })
})

describe('Plan (months) on the card', () => {
  const card = { ...EMPTY_CART_FORM, account_number: '4242424242424242', total_payment: '3600', down_payment: '300', monthly_payment: '137.50' }

  it('takes whole months from 1 to 120, or none', () => {
    expect(checkCart({ ...card, plan_months: '' }).plan_months).toBeUndefined()
    expect(checkCart({ ...card, plan_months: '24' }).plan_months).toBeUndefined()
    for (const plan_months of ['0', '121', '2.5', 'a']) {
      expect(checkCart({ ...card, plan_months }).plan_months).toBeDefined()
    }
  })

  it('opens filled from the saved card and sends a blank one as null, which clears it', () => {
    const saved = { plan_months: 24, total_payment: '3600.00', down_payment: '300.00', monthly_payment: '137.50' }
    expect(formFromCart(saved as CartResponse).plan_months).toBe('24')
    expect(toSaveRequest({ ...card, plan_months: '24' }).plan_months).toBe(24)
    expect(toSaveRequest({ ...card, plan_months: '' }).plan_months).toBeNull()
  })
})

describe('the agent work upload', () => {
  it('lists the new columns and says the headings are exact', () => {
    render(<AgentWorkUploadTab onUploaded={() => {}} />)
    for (const column of ['Address', 'Email', 'Company', 'Mileage', 'Plan (months)']) {
      screen.getByRole('cell', { name: column })
    }
    screen.getByText(/Keep the template's headings exactly as they are/)
  })
})
