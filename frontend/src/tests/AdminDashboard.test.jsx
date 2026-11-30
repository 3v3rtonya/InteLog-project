import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

// Use vi.hoisted so the mock fn is available inside the vi.mock factory
const { mockExport } = vi.hoisted(() => ({ mockExport: vi.fn() }))

vi.mock('../App', () => ({ useAuth: () => ({ user: { role: 'admin' } }) }))
vi.mock('../components/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../services/api', () => ({
  apiExportInterns: mockExport,
  apiGetPendingRequests: vi.fn().mockResolvedValue({ data: { total: 0, items: [] } }),
  apiGetUsers: vi.fn().mockResolvedValue({ data: { total: 0 } }),
  apiGetFlaggedLogs: vi.fn().mockResolvedValue({ data: { total: 0, items: [] } }),
}))
vi.mock('react-router-dom', async (orig) => {
  const actual = await orig()
  return { ...actual, useNavigate: () => vi.fn() }
})

import AdminDashboard from '../components/AdminDashboard'

function renderDashboard() {
  return render(<MemoryRouter><AdminDashboard /></MemoryRouter>)
}

describe('AdminDashboard — Export Interns card', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders "Export Interns" card', async () => {
    renderDashboard()
    await waitFor(() => expect(screen.getByText('Export Interns')).toBeInTheDocument())
  })

  it('does NOT render "Pre-Register" text', async () => {
    renderDashboard()
    await waitFor(() => {
      expect(screen.queryByText('Pre-Register')).not.toBeInTheDocument()
    })
  })

  it('calls apiExportInterns when card is clicked', async () => {
    global.URL.createObjectURL = vi.fn(() => 'blob:fake')
    global.URL.revokeObjectURL = vi.fn()
    const fakeBlob = new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    mockExport.mockResolvedValueOnce({ data: fakeBlob })

    renderDashboard()
    await waitFor(() => screen.getByText('Export Interns'))
    fireEvent.click(screen.getByText('Export Interns'))
    await waitFor(() => expect(mockExport).toHaveBeenCalledOnce())
  })
})
