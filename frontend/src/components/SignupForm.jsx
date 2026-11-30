import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../App'
import { apiSignupIntern, apiSignupSupervisor, apiSignupLecturer, apiLogin } from '../services/api'
import { useToast } from './Toast'
import { GraduationCap, Briefcase, BookOpen, ChevronDown } from 'lucide-react'
import KENYA_COUNTIES from '../constants/kenyaCounties'

const PASSWORD_RULES = [
  { test: (p) => p.length >= 8,           label: 'At least 8 characters' },
  { test: (p) => /[A-Z]/.test(p),         label: 'One uppercase letter' },
  { test: (p) => /\d/.test(p),            label: 'One number' },
  { test: (p) => /[!@#$%^&*()\-_=+\[\]{};':\"\\|,.<>/? + '' + ~]/.test(p), label: 'One special character' },
]
const STRENGTH_LABELS = ['', 'Weak', 'Fair', 'Good', 'Strong']
const STRENGTH_CLASSES = ['', 'weak', 'fair', 'good', 'strong']
const STUDENT_ID_RE = /^[A-Z0-9][A-Z0-9/\-_]{2,19}$/i

const ROLES = [
  { value: 'intern',     label: 'Intern',     icon: GraduationCap, hint: 'University student on industrial attachment' },
  { value: 'supervisor', label: 'Supervisor',  icon: Briefcase,     hint: "Industry supervisor at the intern's workplace" },
  { value: 'lecturer',   label: 'Lecturer',   icon: BookOpen,      hint: 'University faculty member overseeing intern cohorts' },
]

function EyeIcon({ visible }) {
  return visible ? (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
    </svg>
  ) : (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/>
      <line x1="1" y1="1" x2="23" y2="23"/>
    </svg>
  )
}

function PasswordInput({ id, value, onChange, placeholder, disabled, invalid, autoComplete = 'new-password' }) {
  const [show, setShow] = useState(false)
  return (
    <div style={{ position: 'relative' }}>
      <input id={id} className="form-input" type={show ? 'text' : 'password'} value={value} onChange={onChange}
        placeholder={placeholder} autoComplete={autoComplete} aria-invalid={invalid} disabled={disabled} style={{ paddingRight: 40 }} />
      <button type="button" onClick={() => setShow(v => !v)}
        style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'flex', alignItems: 'center' }}
        aria-label={show ? 'Hide password' : 'Show password'}>
        <EyeIcon visible={show} />
      </button>
    </div>
  )
}

function SectionDivider({ title }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '20px 0 14px' }}>
      <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
      <span style={{
        fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.08em',
        color: 'var(--text-muted)', textTransform: 'uppercase', whiteSpace: 'nowrap',
      }}>{title}</span>
      <div style={{ flex: 1, height: 1, background: 'var(--border-color)' }} />
    </div>
  )
}

export default function SignupForm({ onSwitch }) {
  const [role, setRole] = useState('intern')
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    confirm: '',
    student_id: '',
    school: '',
    department: '',
    attachment_org_name: '',
    attachment_building: '',
    attachment_area: '',
    attachment_county: '',
    attachment_postal: '',
  })
  const [fieldErrors, setFieldErrors] = useState({})
  const [serverError, setServerError] = useState('')
  const [loading, setLoading] = useState(false)

  const { login } = useAuth()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const strength = PASSWORD_RULES.filter(r => r.test(form.password)).length

  const set = (k) => (e) => {
    setForm(f => ({ ...f, [k]: e.target.value }))
    if (fieldErrors[k]) setFieldErrors(p => ({ ...p, [k]: '' }))
    if (serverError) setServerError('')
  }

  const handleRoleChange = (e) => {
    const r = e.target.value
    setRole(r)
    setFieldErrors({})
    setServerError('')
    if (r !== 'intern') setForm(f => ({
      ...f,
      school: '', department: '',
      attachment_org_name: '', attachment_building: '',
      attachment_area: '', attachment_county: '', attachment_postal: ''
    }))
  }

  const validate = () => {
    const e = {}
    if (!form.full_name.trim() || form.full_name.trim().length < 2) e.full_name = 'Full name must be at least 2 characters.'
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) e.email = 'Please enter a valid email address.'
    if (role === 'intern') {
      if (!form.phone.trim()) e.phone = 'Phone number is required.'
      else if (!/^\+?\d{7,15}$/.test(form.phone.trim())) e.phone = 'Phone must be 7-15 digits.'
    } else if (form.phone && !/^\+?\d{7,15}$/.test(form.phone.trim())) {
      e.phone = 'Phone must be 7-15 digits.'
    }
    if (role === 'intern' || role === 'supervisor') {
      if (!form.student_id.trim()) e.student_id = 'Student ID is required.'
      else if (!STUDENT_ID_RE.test(form.student_id.trim())) e.student_id = 'Invalid Student ID format.'
    }
    if (role === 'intern' && !form.school.trim()) e.school = 'School is required.'
    if (role === 'intern' && !form.department.trim()) e.department = 'Department is required.'
    if (role === 'intern') {
      if (!form.attachment_org_name.trim()) e.attachment_org_name = 'Organization/Department name is required.'
      if (!form.attachment_building.trim()) e.attachment_building = 'Building name is required.'
      if (!form.attachment_area.trim()) e.attachment_area = 'Area/Estate is required.'
      if (!form.attachment_county) e.attachment_county = 'Please select your county.'
      if (!form.attachment_postal.trim()) e.attachment_postal = 'Postal address is required.'
    }
    if (strength < 4) e.password = 'Password does not meet all requirements.'
    if (!form.confirm) e.confirm = 'Please confirm your password.'
    else if (form.password !== form.confirm) e.confirm = 'Passwords do not match.'
    setFieldErrors(e)
    return Object.keys(e).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setServerError('')
    if (!validate()) return
    setLoading(true)
    try {
      const payload = { full_name: form.full_name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim() || undefined, password: form.password }
      if (role === 'intern') {
        payload.school = form.school.trim()
        payload.department = form.department.trim()
        payload.attachment_org_name = form.attachment_org_name.trim()
        payload.attachment_building = form.attachment_building.trim()
        payload.attachment_area = form.attachment_area.trim()
        payload.attachment_county = form.attachment_county
        payload.attachment_postal = form.attachment_postal.trim()
      }
      if (role === 'intern' || role === 'supervisor') payload.student_id = form.student_id.trim().toUpperCase()
      const signupFn = role === 'intern' ? apiSignupIntern : role === 'supervisor' ? apiSignupSupervisor : apiSignupLecturer
      await signupFn(payload)
      const { data } = await apiLogin({ email: payload.email, password: form.password })
      login(data)
      showToast('Account created! Awaiting approval.', 'success')
      navigate('/pending')
    } catch (err) {
      const detail = err.response?.data?.detail
      if (err.response?.status === 409 && typeof detail === 'string' && detail.toLowerCase().includes('email')) setFieldErrors(p => ({ ...p, email: detail }))
      else if (err.response?.status === 409 && typeof detail === 'string' && detail.toLowerCase().includes('student')) setFieldErrors(p => ({ ...p, student_id: detail }))
      else setServerError(typeof detail === 'string' ? detail : 'Signup failed. Please try again.')
    } finally { setLoading(false) }
  }

  const selectedRole = ROLES.find(r => r.value === role)
  const RoleIcon = selectedRole?.icon

  return (
    <form onSubmit={handleSubmit} noValidate>
      {serverError && <div className="alert alert-error" role="alert">{serverError}</div>}

      <div className="form-group">
        <label className="form-label" htmlFor="s-role">I am registering as</label>
        <div style={{ position: 'relative' }}>
          <select id="s-role" className="form-input" value={role} onChange={handleRoleChange} disabled={loading} style={{ paddingLeft: 36, appearance: 'none', cursor: 'pointer' }}>
            {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
          {RoleIcon && <span style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--accent)', display: 'flex', alignItems: 'center' }}><RoleIcon size={16} /></span>}
          <span style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}><ChevronDown size={14} /></span>
        </div>
        {selectedRole && <span className="form-hint">{selectedRole.hint}</span>}
      </div>

      {/* ── INTERN: Section 1 — Personal Info ────────────────────────── */}
      {role === 'intern' && <SectionDivider title="Personal Info" />}

      <div className="form-group">
        <label className="form-label" htmlFor="s-name">Full Name *</label>
        <input id="s-name" className="form-input" value={form.full_name} onChange={set('full_name')} placeholder="First name, Surname" disabled={loading} aria-invalid={!!fieldErrors.full_name} />
        {fieldErrors.full_name && <span className="form-error">{fieldErrors.full_name}</span>}
      </div>

      {(role === 'intern' || role === 'supervisor') && (
        <div className="form-group">
          <label className="form-label" htmlFor="s-sid">{role === 'intern' ? 'Student ID *' : "Intern's Student ID *"}</label>
          <input id="s-sid" className="form-input" value={form.student_id} onChange={set('student_id')} placeholder="C026-01-1234/2023" aria-invalid={!!fieldErrors.student_id} disabled={loading} />
          {fieldErrors.student_id ? <span className="form-error">{fieldErrors.student_id}</span>
            : <span className="form-hint">{role === 'intern' ? 'Your university registration number.' : 'The registration number of the intern you supervise.'}</span>}
        </div>
      )}

      {/* ── INTERN: Section 2 — Place of Attachment ──────────────────── */}
      {role === 'intern' && (
        <>
          <SectionDivider title="Place of Attachment" />

          <div className="form-group">
            <label className="form-label" htmlFor="s-org">Organization / Department *</label>
            <input id="s-org" className="form-input" value={form.attachment_org_name} onChange={set('attachment_org_name')}
              placeholder="e.g. Dept. of Labour and Social Protection" disabled={loading} aria-invalid={!!fieldErrors.attachment_org_name} />
            {fieldErrors.attachment_org_name && <span className="form-error">{fieldErrors.attachment_org_name}</span>}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="s-building">Building Name *</label>
            <input id="s-building" className="form-input" value={form.attachment_building} onChange={set('attachment_building')}
              placeholder="e.g. NSSF Building" disabled={loading} aria-invalid={!!fieldErrors.attachment_building} />
            {fieldErrors.attachment_building && <span className="form-error">{fieldErrors.attachment_building}</span>}
          </div>

          <div className="form-row">
            <div className="form-group">
              <label className="form-label" htmlFor="s-area">Area / Estate *</label>
              <input id="s-area" className="form-input" value={form.attachment_area} onChange={set('attachment_area')}
                placeholder="e.g. Upperhill" disabled={loading} aria-invalid={!!fieldErrors.attachment_area} />
              {fieldErrors.attachment_area && <span className="form-error">{fieldErrors.attachment_area}</span>}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="s-county">County *</label>
              <div style={{ position: 'relative' }}>
                <select id="s-county" className="form-input" value={form.attachment_county} onChange={set('attachment_county')}
                  disabled={loading} aria-invalid={!!fieldErrors.attachment_county}
                  style={{ appearance: 'none', cursor: 'pointer' }}>
                  <option value="">Select county...</option>
                  {KENYA_COUNTIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <span style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--text-muted)', display: 'flex', alignItems: 'center' }}>
                  <ChevronDown size={14} />
                </span>
              </div>
              {fieldErrors.attachment_county && <span className="form-error">{fieldErrors.attachment_county}</span>}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="s-postal">Postal Address *</label>
            <input id="s-postal" className="form-input" value={form.attachment_postal} onChange={set('attachment_postal')}
              placeholder="e.g. P.O. Box 30265-00100 Nairobi" disabled={loading} aria-invalid={!!fieldErrors.attachment_postal} />
            {fieldErrors.attachment_postal && <span className="form-error">{fieldErrors.attachment_postal}</span>}
          </div>
        </>
      )}

      {/* ── INTERN: Section 2 — Academics & Account ──────────────────── */}
      {role === 'intern' && <SectionDivider title="Academics & Account" />}

      {role === 'intern' && (
        <div className="form-row">
          <div className="form-group">
            <label className="form-label" htmlFor="s-school">School *</label>
            <input id="s-school" className="form-input" value={form.school} onChange={set('school')} placeholder="e.g. School of Engineering" disabled={loading} aria-invalid={!!fieldErrors.school} />
            {fieldErrors.school && <span className="form-error">{fieldErrors.school}</span>}
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="s-dept">Department *</label>
            <input id="s-dept" className="form-input" value={form.department} onChange={set('department')} placeholder="e.g. Software Engineering" disabled={loading} aria-invalid={!!fieldErrors.department} />
            {fieldErrors.department && <span className="form-error">{fieldErrors.department}</span>}
          </div>
        </div>
      )}

      <div className="form-row">
        <div className="form-group">
          <label className="form-label" htmlFor="s-email">Email *</label>
          <input id="s-email" className="form-input" type="email" value={form.email} onChange={set('email')} placeholder="you@example.com" disabled={loading} aria-invalid={!!fieldErrors.email} />
          {fieldErrors.email && <span className="form-error">{fieldErrors.email}</span>}
        </div>
        <div className="form-group">
          <label className="form-label" htmlFor="s-phone">Phone{' '}{role === 'intern' ? <span style={{ color: '#EF4444', fontWeight: 600 }}>*</span> : <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(optional)</span>}</label>
          <input id="s-phone" className="form-input" type="tel" value={form.phone} onChange={set('phone')} placeholder="+254712345678" disabled={loading} aria-required={role === 'intern'} />
          {fieldErrors.phone && <span className="form-error">{fieldErrors.phone}</span>}
        </div>
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="s-pwd">Password *</label>
        <PasswordInput id="s-pwd" value={form.password} onChange={set('password')} placeholder="Min 8 characters" disabled={loading} invalid={!!fieldErrors.password} />
        {form.password && (
          <>
            <div className="password-strength" role="meter" aria-valuenow={strength} aria-valuemin={0} aria-valuemax={4}>
              {[1,2,3,4].map(i => <div key={i} className={'strength-bar' + (strength >= i ? ' ' + STRENGTH_CLASSES[strength] : '')} />)}
            </div>
            <ul style={{ listStyle: 'none', padding: 0, marginTop: 6 }}>
              {PASSWORD_RULES.map(rule => (
                <li key={rule.label} style={{ fontSize: '0.78rem', color: rule.test(form.password) ? 'var(--brand-green)' : 'var(--text-muted)', display: 'flex', gap: 4, marginBottom: 2 }}>
                  <span>{rule.test(form.password) ? '\u2713' : '\u25CB'}</span>{rule.label}
                </li>
              ))}
            </ul>
          </>
        )}
        {fieldErrors.password && <span className="form-error">{fieldErrors.password}</span>}
      </div>

      <div className="form-group">
        <label className="form-label" htmlFor="s-confirm">Confirm Password *</label>
        <PasswordInput id="s-confirm" value={form.confirm} onChange={set('confirm')} placeholder="Repeat password" disabled={loading} invalid={!!fieldErrors.confirm} />
        {fieldErrors.confirm && <span className="form-error">{fieldErrors.confirm}</span>}
      </div>

      <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading} aria-busy={loading}>
        {loading ? <span className="spinner spinner-sm" aria-hidden="true" /> : 'Create Account'}
      </button>

      <p style={{ textAlign: 'center', marginTop: 12, fontSize: '0.875rem' }}>
        Already have an account?{' '}
        <button type="button" style={{ color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer' }} onClick={onSwitch} disabled={loading}>Sign in</button>
      </p>
    </form>
  )
}
