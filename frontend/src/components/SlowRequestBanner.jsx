import { useState, useEffect } from 'react'

export default function SlowRequestBanner() {
  const [visible, setVisible] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const handler = (e) => {
      if (e.detail === true) {
        setDismissed(false)
        setVisible(true)
      } else {
        setVisible(false)
      }
    }
    window.addEventListener('slow-request', handler)
    return () => window.removeEventListener('slow-request', handler)
  }, [])

  if (!visible || dismissed) return null

  return (
    <div
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 9999,
        background: '#FEF9C3',
        borderBottom: '1px solid #FDE047',
        color: '#713F12',
        padding: '10px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        fontSize: '0.875rem',
        fontWeight: 500,
      }}
      role="status"
      aria-live="polite"
    >
      <span>
        ⏳ Server is waking up… this may take up to 60 seconds. Thank you for your patience.
      </span>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss"
        style={{
          background: 'none',
          border: 'none',
          cursor: 'pointer',
          color: '#713F12',
          fontSize: '1.1rem',
          lineHeight: 1,
          padding: '0 4px',
          flexShrink: 0,
        }}
      >
        ×
      </button>
    </div>
  )
}
