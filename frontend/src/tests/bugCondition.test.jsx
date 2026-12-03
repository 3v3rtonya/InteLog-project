/**
 * Bug Condition Exploration Tests
 *
 * These four tests encode the EXPECTED (fixed) behaviour.
 * They are designed to FAIL on unfixed code — each failure is a proof
 * that the corresponding bug exists. Do NOT fix the code during this task.
 *
 * Validates: Requirements 1.1, 1.2, 1.3, 1.4, 1.5, 1.6
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import { createContext, useContext } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

// ─── Shared mocks ────────────────────────────────────────────────────────────

// Mock the api module — each test overrides the specific function it needs.
vi.mock('../services/api', () => ({
  apiCreateLog:         vi.fn(),
  apiUpdateLog:         vi.fn(),
  apiGetLog:            vi.fn(),
  apiGetLogs:           vi.fn(() => Promise.resolve({ data: { items: [] } })),
  apiAssessLogbook:     vi.fn(),
  apiGetPeriodStatus:   vi.fn(() => Promise.resolve({ data: { status: 'active' } })),
  apiUploadImage:       vi.fn(),
  apiDeleteImage:       vi.fn(),
  default:              {},
}))

// Mock useAutosave so it never fires during these focused tests.
vi.mock('../hooks/useAutosave', () => ({
  default: () => ({ saveStatus: 'idle', savedAt: null }),
}))

// Mock ImageUploader (requires a saved logId; irrelevant here).
vi.mock('../components/ImageUploader', () => ({
  default: () => <div data-testid="image-uploader" />,
}))

// Mock PIIScrubPreview (irrelevant here).
vi.mock('../components/PIIScrubPreview', () => ({
  default: () => <div data-testid="pii-preview" />,
}))

import * as api from '../services/api'

// ─── Auth context helpers ─────────────────────────────────────────────────────

// Re-create a minimal AuthContext that Sidebar and LogbookEntryForm consume.
// App.jsx exports `useAuth` from itself; we mock that module instead of
// re-exporting the real context, which avoids pulling in the entire App tree.
vi.mock('../App', () => {
  const { createContext, useContext } = require('react')
  const AuthCtx = createContext(null)
  return {
    useAuth: () => useContext(AuthCtx),
    __AuthCtx: AuthCtx,
  }
})

import { useAuth, __AuthCtx as AuthCtx } from '../App'

function withAuth(user, ui) {
  return (
    <AuthCtx.Provider value={{ user }}>
      {ui}
    </AuthCtx.Provider>
  )
}

// ─── Toast context helper ─────────────────────────────────────────────────────

import { ToastProvider, useToast } from '../components/Toast'
import { SidebarContext } from '../context/SidebarContext'

// ─── Sidebar context helper ───────────────────────────────────────────────────

function withSidebarCtx(ui) {
  return (
    <SidebarContext.Provider value={{ mobileOpen: false, toggle: () => {}, close: () => {} }}>
      {ui}
    </SidebarContext.Provider>
  )
}

// ─── Component imports ────────────────────────────────────────────────────────

import LogbookEntryForm from '../components/LogbookEntryForm'
import Sidebar from '../components/Sidebar'

// ─── Helper: render LogbookEntryForm in a minimal authenticated environment ───

function renderForm() {
  const internUser = {
    role: 'intern',
    name: 'Test Intern',
    school: 'DeKUT',
    is_coordinator: false,
  }

  return render(
    withAuth(
      internUser,
      <ToastProvider>
        <MemoryRouter initialEntries={['/intern/logs/new']}>
          <Routes>
            <Route path="/intern/logs/new" element={<LogbookEntryForm />} />
            <Route path="/intern/logs" element={<div data-testid="log-list" />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    )
  )
}

// ─── Fill required fields helper ─────────────────────────────────────────────

function fillRequiredFields() {
  const activitiesField = screen.getByPlaceholderText(/activities you performed/i)
  const solutionsField  = screen.getByPlaceholderText(/solutions or contributions/i)
  fireEvent.change(activitiesField, { target: { value: 'Worked on feature X implementation and testing.' } })
  fireEvent.change(solutionsField,  { target: { value: 'Provided a working pull request for the feature.' } })
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('Bug Condition Exploration Tests (expected to FAIL on unfixed code)', () => {

  beforeEach(() => {
    vi.clearAllMocks()
    // Default: apiGetLogs returns no drafts (clean slate for new-entry mode)
    api.apiGetLogs.mockResolvedValue({ data: { items: [] } })
  })

  // ───────────────────────────────────────────────────────────────────────────
  // Test 1 — Bug 1: Save Draft and Submit fire independent API calls
  //
  // Expected behaviour (post-fix): saving and submitting use independent state
  // flags (`saving` and `submitting`). After Save Draft completes, Submit for
  // Approval can fire its own API call — apiUpdateLog is called for the submit.
  //
  // Unfixed behaviour: a single shared `loading` flag prevents Submit from
  // ever being enabled after Save Draft runs, so apiUpdateLog is never called.
  // ───────────────────────────────────────────────────────────────────────────
  it('Test 1 — save draft then submit fires apiUpdateLog (Bug 1 — loading race)', async () => {
    // Save Draft creates the log and returns an id
    api.apiCreateLog.mockResolvedValue({ data: { id: 'test-123' } })
    // Submit updates the log with pending_approval status
    api.apiUpdateLog.mockResolvedValue({ data: { id: 'test-123', status: 'pending_approval' } })

    renderForm()

    // Wait for initial draft-check to settle
    await act(async () => {})

    fillRequiredFields()

    // Click "Save Draft" and wait for it to complete
    const saveDraftBtn = screen.getByRole('button', { name: /save draft/i })
    await act(async () => { fireEvent.click(saveDraftBtn) })

    // Wait for saving to finish — the button re-enables once saving=false
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /save draft/i })).not.toBeDisabled()
    })

    // Now click "Submit for Approval" — saving=false so the button is enabled
    const submitBtn = screen.getByRole('button', { name: /submit for approval/i })
    await act(async () => { fireEvent.click(submitBtn) })

    // On fixed code: Submit calls apiUpdateLog (since logId is now set from the save).
    // On unfixed code: Submit would be disabled (shared loading flag) so apiUpdateLog
    // would never be called.
    await waitFor(() => {
      expect(api.apiUpdateLog).toHaveBeenCalledWith(
        'test-123',
        expect.objectContaining({ status: 'pending_approval' })
      )
    })
  })

  // ───────────────────────────────────────────────────────────────────────────
  // Test 2 — Bug 1: 503 detail string not surfaced in assess error toast
  //
  // Expected behaviour (post-fix): when apiAssessLogbook rejects with a
  // `detail` field, the toast shows that exact string.
  //
  // Unfixed behaviour: the catch block uses a hard-coded generic message
  // "Failed to assess entry", ignoring err.response?.data?.detail.
  // ───────────────────────────────────────────────────────────────────────────
  it('Test 2 — assess 503 detail is shown in toast (Bug 1 — error message swallowed)', async () => {
    const detailMsg = 'ML assessment feature is not available on this deployment.'
    api.apiAssessLogbook.mockRejectedValue({
      response: { data: { detail: detailMsg } },
    })

    renderForm()
    await act(async () => {})

    fillRequiredFields()

    const assessBtn = screen.getByRole('button', { name: /pre-assess with ai/i })
    await act(async () => { fireEvent.click(assessBtn) })

    // Wait for the toast to appear
    await waitFor(() => {
      expect(screen.getByText(detailMsg)).toBeInTheDocument()
    })
  })

  // ───────────────────────────────────────────────────────────────────────────
  // Test 3 — Bug 2: "Non-Working Days" link present in supervisor sidebar
  //
  // Expected behaviour (post-fix): no link to /supervisor/calendar exists.
  //
  // Unfixed behaviour: SUPERVISOR_LINKS contains the calendar entry, so the
  // rendered sidebar includes an <a href="/supervisor/calendar"> element.
  // ───────────────────────────────────────────────────────────────────────────
  it('Test 3 — supervisor sidebar has NO /supervisor/calendar link (Bug 2 — link present)', () => {
    const supervisorUser = {
      role: 'supervisor',
      name: 'Test Supervisor',
      school: 'DeKUT',
      is_coordinator: false,
    }

    render(
      withAuth(
        supervisorUser,
        withSidebarCtx(
          <MemoryRouter initialEntries={['/supervisor/dashboard']}>
            <Sidebar />
          </MemoryRouter>
        )
      )
    )

    // Any element whose href ends in /supervisor/calendar must NOT exist
    const calendarLinks = document
      .querySelectorAll('a[href="/supervisor/calendar"]')

    expect(calendarLinks.length).toBe(0)
  })

  // ───────────────────────────────────────────────────────────────────────────
  // Test 4 — Bug 2: Supervisor sidebar has correct links (structural check)
  //
  // Expected behaviour (post-fix): SUPERVISOR_LINKS contains exactly 5 entries,
  // none of which point to /supervisor/calendar or have text "Non-Working Days".
  //
  // Unfixed behaviour: SUPERVISOR_LINKS contained a 6th entry for the calendar,
  // so the rendered sidebar would include that link.
  // ───────────────────────────────────────────────────────────────────────────
  it('Test 4 — supervisor sidebar has exactly 5 links and no calendar/Non-Working Days link (Bug 2)', () => {
    const supervisorUser = {
      role: 'supervisor',
      name: 'Test Supervisor',
      school: 'DeKUT',
      is_coordinator: false,
    }

    render(
      withAuth(
        supervisorUser,
        withSidebarCtx(
          <MemoryRouter initialEntries={['/supervisor/dashboard']}>
            <Sidebar />
          </MemoryRouter>
        )
      )
    )

    // Grab all <a> elements rendered inside the sidebar nav
    const navLinks = document.querySelectorAll('aside nav a')

    // On fixed code: exactly 5 supervisor links
    expect(navLinks.length).toBe(5)

    // No link should point to the calendar route
    const calendarLinks = document.querySelectorAll('a[href="/supervisor/calendar"]')
    expect(calendarLinks.length).toBe(0)

    // No link should carry "Non-Working Days" text
    const linkTexts = Array.from(navLinks).map(a => a.textContent)
    expect(linkTexts.some(t => /non.working days/i.test(t))).toBe(false)
  })
})
