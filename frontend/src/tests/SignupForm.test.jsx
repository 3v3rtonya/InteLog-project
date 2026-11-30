import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// Mock ALL external modules before importing the component
vi.mock('../App', () => ({ useAuth: () => ({ login: vi.fn() }) }))
vi.mock('../components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../services/api', () => ({
  apiSignupIntern: vi.fn(),
  apiSignupSupervisor: vi.fn(),
  apiSignupLecturer: vi.fn(),
  apiLogin: vi.fn(),
}))
vi.mock('react-router-dom', async (orig) => {
  const actual = await orig()
  return { ...actual, useNavigate: () => vi.fn() }
})

import SignupForm from '../components/SignupForm'

function renderForm() {
  return render(<MemoryRouter><SignupForm onSwitch={vi.fn()} /></MemoryRouter>)
}

describe('SignupForm — intern two-section layout', () => {
  it('shows "Personal Info" section header for intern role', () => {
    renderForm()
    expect(screen.getByText(/personal info/i)).toBeInTheDocument()
  })

  it('shows "Academics & Account" section header for intern role', () => {
    renderForm()
    expect(screen.getByText(/academics.*account/i)).toBeInTheDocument()
  })

  it('renders Organization/Department field for interns', () => {
    renderForm()
    expect(screen.getByPlaceholderText(/dept\. of labour/i)).toBeInTheDocument()
  })

  it('renders Building Name field for interns', () => {
    renderForm()
    expect(screen.getByPlaceholderText(/nssf building/i)).toBeInTheDocument()
  })

  it('renders Area / Estate field for interns', () => {
    renderForm()
    expect(screen.getByPlaceholderText(/upperhill/i)).toBeInTheDocument()
  })

  it('renders County dropdown with 48 options (47 counties + placeholder) for interns', () => {
    renderForm()
    // Find select that contains "Nairobi" as an option
    const selects = screen.getAllByRole('combobox')
    const countySelect = selects.find(s => Array.from(s.options).some(o => o.value === 'Nairobi'))
    expect(countySelect).toBeDefined()
    expect(countySelect.options.length).toBe(48)
  })

  it('renders Postal Address field for interns', () => {
    renderForm()
    expect(screen.getByPlaceholderText(/p\.o\. box/i)).toBeInTheDocument()
  })

  it('does NOT show "Personal Info" divider for supervisor role', () => {
    renderForm()
    const selects = screen.getAllByRole('combobox')
    const roleSelect = selects.find(s => Array.from(s.options).some(o => o.value === 'supervisor'))
    fireEvent.change(roleSelect, { target: { value: 'supervisor' } })
    expect(screen.queryByText(/personal info/i)).not.toBeInTheDocument()
  })

  it('does NOT show Organization field for supervisor role', () => {
    renderForm()
    const selects = screen.getAllByRole('combobox')
    const roleSelect = selects.find(s => Array.from(s.options).some(o => o.value === 'supervisor'))
    fireEvent.change(roleSelect, { target: { value: 'supervisor' } })
    expect(screen.queryByPlaceholderText(/dept\. of labour/i)).not.toBeInTheDocument()
  })
})
