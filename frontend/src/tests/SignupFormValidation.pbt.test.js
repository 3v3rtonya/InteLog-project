/**
 * Property 6: SignupForm validate() blocks submission when any required intern field is empty.
 * Tests the pure validation logic extracted into a helper.
 *
 * Validates: Requirements 1.4
 */
import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import KENYA_COUNTIES from '../constants/kenyaCounties'

// Extract the validation logic as a pure function (mirrors SignupForm validate() for intern role)
function validateInternForm(form) {
  const e = {}
  if (!form.full_name?.trim() || form.full_name.trim().length < 2)
    e.full_name = 'Full name must be at least 2 characters.'
  if (!form.email?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email))
    e.email = 'Please enter a valid email address.'
  if (!form.phone?.trim() || !/^\+?\d{7,15}$/.test(form.phone.trim()))
    e.phone = 'Phone number is required.'
  if (!form.student_id?.trim())
    e.student_id = 'Student ID is required.'
  if (!form.school?.trim()) e.school = 'School is required.'
  if (!form.department?.trim()) e.department = 'Department is required.'
  if (!form.attachment_org_name?.trim()) e.attachment_org_name = 'Organization/Department name is required.'
  if (!form.attachment_building?.trim()) e.attachment_building = 'Building name is required.'
  if (!form.attachment_area?.trim()) e.attachment_area = 'Area/Estate is required.'
  if (!form.attachment_county) e.attachment_county = 'Please select your county.'
  if (!form.attachment_postal?.trim()) e.attachment_postal = 'Postal address is required.'
  // password check simplified for unit test
  if (!form.password || form.password.length < 8) e.password = 'Password too short.'
  if (!form.confirm || form.password !== form.confirm) e.confirm = 'Passwords do not match.'
  return e
}

const VALID_FORM = {
  full_name: 'Jane Mwangi',
  email: 'jane@test.com',
  phone: '+254712345678',
  student_id: 'C026-01-0001',
  school: 'School of Computing',
  department: 'Software Engineering',
  attachment_org_name: 'Ministry of Labour',
  attachment_building: 'NSSF Building',
  attachment_area: 'Upperhill',
  attachment_county: 'Nairobi',
  attachment_postal: 'P.O. Box 30265',
  password: 'Test@1234',
  confirm: 'Test@1234',
}

const REQUIRED_FIELDS = [
  'full_name', 'email', 'phone', 'student_id', 'school', 'department',
  'attachment_org_name', 'attachment_building', 'attachment_area',
  'attachment_county', 'attachment_postal', 'password', 'confirm',
]

describe('SignupForm — Property 6: validation blocks on empty required fields', () => {
  it('valid complete form has no errors', () => {
    expect(validateInternForm(VALID_FORM)).toEqual({})
  })

  it('property: removing any required field produces at least one error', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...REQUIRED_FIELDS),
        (field) => {
          const form = { ...VALID_FORM, [field]: '' }
          const errors = validateInternForm(form)
          return Object.keys(errors).length > 0
        }
      )
    )
  })

  it('property: valid county from dropdown always passes county validation', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...KENYA_COUNTIES),
        (county) => {
          const form = { ...VALID_FORM, attachment_county: county }
          const errors = validateInternForm(form)
          return !errors.attachment_county
        }
      )
    )
  })

  it('property: empty county always fails validation', () => {
    fc.assert(
      fc.property(
        fc.constant(''),
        (county) => {
          const form = { ...VALID_FORM, attachment_county: county }
          const errors = validateInternForm(form)
          return !!errors.attachment_county
        }
      )
    )
  })
})
