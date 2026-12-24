import { useEffect, useRef } from 'react'

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

// Where focus goes when the element that opened the dialog no longer exists: the list's heading, else the main region.
function focusFallback() {
  const target = document.querySelector('main .list-header h2') || document.querySelector('main')
  if (!target) return
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus({ preventScroll: true })
}

// A dialog that keeps keyboard focus inside while open, closes on Escape, and hands focus
// back to whatever opened it.
export default function Modal({ title, titleId, onClose, children, role = 'dialog', className = '' }) {
  const box = useRef(null)
  const close = useRef(onClose)
  close.current = onClose

  useEffect(() => {
    const opener = document.activeElement
    const reachable = () => [...box.current.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]'))
    const first = box.current.querySelector('[data-autofocus]') || reachable()[0]
    first?.focus()
    document.body.classList.add('modal-open')

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        close.current()
      } else if (event.key === 'Tab') {
        const items = reachable()
        if (!items.length) return
        const [head, tail] = [items[0], items.at(-1)]
        if (event.shiftKey && document.activeElement === head) { event.preventDefault(); tail.focus() }
        else if (!event.shiftKey && document.activeElement === tail) { event.preventDefault(); head.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.classList.remove('modal-open')
      if (opener?.isConnected) opener.focus()
      else focusFallback() // the row that opened it is gone (it was just deleted): do not drop to the page body
    }
  }, [])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className={className ? `modal glass ${className}` : 'modal glass'} role={role} aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId} className="modal-title">{title}</h2>
        {children}
      </div>
    </div>
  )
}
