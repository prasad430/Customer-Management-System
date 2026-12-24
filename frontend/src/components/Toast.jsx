import { useCallback, useEffect, useState } from 'react'

let lastId = 0

// Shared notification bar: { type: 'success' | 'error' | 'info', message } or null
export function Toast({ toast, onClose }) {
  if (!toast) return null
  return (
    <div
      key={toast.id}
      className={`toast toast-${toast.type}`}
      role={toast.type === 'error' ? 'alert' : 'status'}
    >
      {toast.message}
      <button type="button" className="toast-close" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  )
}

export function useToast() {
  const [toast, setToast] = useState(null)
  // each notification gets its own id: the <Toast> is then a new element, so a screen reader announces
  // it again even when it replaces an identical message or turns an info into an error
  const notify = useCallback((type, message) => setToast({ id: ++lastId, type, message }), [])
  const clear = useCallback(() => setToast(null), [])

  // Success and info messages go away by themselves. An error stays until it is dismissed, so it
  // cannot be missed (the × button on the toast closes it).
  useEffect(() => {
    if (!toast || toast.type === 'error') return undefined
    const t = setTimeout(clear, 4000)
    return () => clearTimeout(t)
  }, [toast, clear])

  return { toast, notify, clear }
}
