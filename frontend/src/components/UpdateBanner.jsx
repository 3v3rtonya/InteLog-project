/**
 * UpdateBanner — shows a "Update available" prompt when the service worker
 * has a new version waiting. The user clicks "Update now" and the page reloads
 * with the new version. Identical behaviour to Kiro's update notification.
 */
import { useState, useEffect } from 'react'

export default function UpdateBanner() {
  const [waitingWorker, setWaitingWorker] = useState(null)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return

    const handleUpdate = (reg) => {
      if (reg.waiting) {
        setWaitingWorker(reg.waiting)
      }
    }

    navigator.serviceWorker.getRegistration().then(reg => {
      if (!reg) return

      // Already has a waiting worker on page load
      if (reg.waiting) {
        setWaitingWorker(reg.waiting)
        return
      }

      // Listen for a new SW installing then moving to waiting
      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing
        if (!newWorker) return
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            setWaitingWorker(newWorker)
          }
        })
      })
    })

    // Also handle the case where SW controller changes (after skipWaiting)
    let refreshing = false
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!refreshing) {
        refreshing = true
        window.location.reload()
      }
    })
  }, [])

  const handleUpdate = () => {
    if (!waitingWorker) return
    // Tell the waiting SW to activate immediately
    waitingWorker.postMessage({ type: 'SKIP_WAITING' })
  }

  if (!waitingWorker || dismissed) return null

  return (
    <div style={{
      position: 'fixed',
      top: 0,
      left: 0,
      right: 0,
      zIndex: 9999,
      background: 'linear-gradient(90deg, #006400 0%, #004d00 100%)',
      borderBottom: '3px solid #FFD700',
      padding: '10px 20px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      boxShadow: '0 2px 12px rgba(0,0,0,0.3)',
      animation: 'slideDown 0.3s ease',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        {/* Update icon */}
        <span style={{
          background: '#FFD700',
          borderRadius: '50%',
          width: 28,
          height: 28,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
            stroke="#006400" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="23 4 23 10 17 10"/>
            <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>
          </svg>
        </span>
        <span style={{ color: '#fff', fontSize: '0.875rem', fontWeight: 500 }}>
          <strong style={{ color: '#FFD700' }}>Update available</strong>
          {' '}— A new version of InteLog MIS is ready.
        </span>
      </div>

      <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
        <button
          onClick={handleUpdate}
          style={{
            background: '#FFD700',
            color: '#006400',
            border: 'none',
            borderRadius: 6,
            padding: '6px 16px',
            fontWeight: 700,
            fontSize: '0.82rem',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          Update now
        </button>
        <button
          onClick={() => setDismissed(true)}
          style={{
            background: 'transparent',
            color: 'rgba(255,255,255,0.7)',
            border: '1px solid rgba(255,255,255,0.3)',
            borderRadius: 6,
            padding: '6px 12px',
            fontSize: '0.82rem',
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          Later
        </button>
      </div>

      <style>{`
        @keyframes slideDown {
          from { transform: translateY(-100%); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>
    </div>
  )
}
