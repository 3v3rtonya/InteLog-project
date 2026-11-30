import { useState, useEffect } from 'react'
import { apiGetPendingRequests, apiGetUsers, apiAssignIntern } from '../services/api'
import { useToast } from './Toast'

export default function CoordinatorAllocatePage() {
  const { showToast } = useToast()
  const [interns, setInterns] = useState([])
  const [lecturers, setLecturers] = useState([])
  const [loading, setLoading] = useState(true)
  const [assigning, setAssigning] = useState(false)
  const [assignments, setAssignments] = useState({})
  const [checked, setChecked] = useState(new Set())

  const loadInterns = () => {
    setLoading(true)
    apiGetPendingRequests(1)
      .then(r => setInterns(r.data.items || []))
      .catch(() => showToast('Failed to load pending interns', 'error'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadInterns()
    apiGetUsers({ role: 'lecturer', status: 'active', page_size: 100 })
      .then(r => setLecturers(r.data.items || []))
      .catch(() => showToast('Failed to load lecturers', 'error'))
  }, [])
  const allChecked = interns.length > 0 && checked.size === interns.length
  const toggleAll = () => {
    if (allChecked) {
      setChecked(new Set())
    } else {
      setChecked(new Set(interns.map(i => i.id)))
    }
  }
  const toggleOne = (id) => {
    setChecked(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  const setLecturer = (internId, lecturerId) => {
    setAssignments(prev => ({ ...prev, [internId]: lecturerId }))
  }
  const canBulkAssign = checked.size > 0 && [...checked].every(id => assignments[id])

  const handleBulkAssign = async () => {
    setAssigning(true)
    let successCount = 0
    let failCount = 0
    for (const internId of checked) {
      const lecturerId = assignments[internId]
      try {
        await apiAssignIntern({ intern_id: internId, lecturer_id: lecturerId })
        successCount++
      } catch {
        failCount++
      }
    }
    setAssigning(false)
    if (successCount > 0) showToast(`${successCount} intern(s) assigned successfully`, 'success')
    if (failCount > 0) showToast(`${failCount} assignment(s) failed`, 'error')
    setChecked(new Set())
    setAssignments({})
    loadInterns()
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Allocate Interns</h1>
          <p className="page-subtitle">Assign unassigned interns to lecturers in bulk</p>
        </div>
      </div>
      {loading ? (
        <div className="spinner-center"><div className="spinner spinner-md" /></div>
      ) : interns.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <p style={{ color: 'var(--text-muted)' }}>No unassigned interns pending.</p>
        </div>
      ) : (
        <div className="card" style={{ padding: 0 }}>
          {checked.size > 0 && (
            <div style={{ padding: '12px 16px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>
                {checked.size} selected
              </span>
              <button
                className="btn btn-primary btn-sm"
                disabled={!canBulkAssign || assigning}
                onClick={handleBulkAssign}
              >
                {assigning ? <span className="spinner spinner-sm" style={{ borderTopColor: '#FFD700' }} /> : `Bulk Assign (${checked.size})`}
              </button>
              {!canBulkAssign && checked.size > 0 && (
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Select a lecturer for each checked intern
                </span>
              )}
            </div>
          )}
          <div className="table-wrapper">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>
                    <input type="checkbox" checked={allChecked} onChange={toggleAll} />
                  </th>
                  <th>Name</th>
                  <th>Student ID</th>
                  <th>Assign Lecturer</th>
                </tr>
              </thead>
              <tbody>
                {interns.map(intern => (
                  <tr key={intern.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={checked.has(intern.id)}
                        onChange={() => toggleOne(intern.id)}
                      />
                    </td>
                    <td><strong>{intern.full_name}</strong></td>
                    <td style={{ fontFamily: 'monospace', fontSize: '0.85rem' }}>
                      {intern.student_id || '�'}
                    </td>
                    <td>
                      <select
                        className="form-select"
                        style={{ minWidth: 180 }}
                        value={assignments[intern.id] || ''}
                        onChange={e => setLecturer(intern.id, e.target.value)}
                      >
                        <option value="">-- select lecturer --</option>
                        {lecturers.map(l => (
                          <option key={l.id} value={l.id}>{l.full_name}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
