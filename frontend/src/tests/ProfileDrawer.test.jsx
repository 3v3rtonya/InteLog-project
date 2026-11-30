import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('../App', () => ({
  useAuth: () => ({
    user: {
      role: 'intern',
      full_name: 'Jane Mwangi',
      email: 'jane@test.com',
      phone: '+254712345678',
      attachment_org_name: 'Ministry of Labour',
      attachment_building: 'NSSF Building',
      attachment_area: 'Upperhill',
      attachment_county: 'Nairobi',
      attachment_postal: 'P.O. Box 30265',
    },
    login: vi.fn(),
  }),
}))
vi.mock('../components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../services/api', () => ({
  apiUpdateProfile: vi.fn(),
  apiUploadAvatar: vi.fn(),
  apiChangePassword: vi.fn(),
  apiUpdateAttachmentLocation: vi.fn(),
}))

import ProfileDrawer from '../components/ProfileDrawer'

function renderDrawer() {
  return render(<ProfileDrawer onClose={vi.fn()} />)
}

describe('ProfileDrawer — Attachment Location tab', () => {
  it('shows "Attachment Location" tab for intern role', () => {
    renderDrawer()
    expect(screen.getByText(/attachment location/i)).toBeInTheDocument()
  })

  it('renders attachment location fields when tab is clicked', () => {
    renderDrawer()
    fireEvent.click(screen.getByText(/attachment location/i))
    expect(screen.getByPlaceholderText(/nssf building/i)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/upperhill/i)).toBeInTheDocument()
  })

  it('pre-populates fields from user data', () => {
    renderDrawer()
    fireEvent.click(screen.getByText(/attachment location/i))
    expect(screen.getByDisplayValue('Ministry of Labour')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Nairobi')).toBeInTheDocument()
  })
})
