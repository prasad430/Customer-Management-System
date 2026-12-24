import { useCallback, useEffect, useRef, useState } from 'react'
import AddCustomer from './components/AddCustomer.jsx'
import CustomerList from './components/CustomerList.jsx'
import { Toast, useToast } from './components/Toast.jsx'
import { GridIcon, PeopleIcon } from './Icons.jsx'
import * as api from './api.js'
import { useLatest } from './useLatest.js'

function AppHeader() {
  return (
    <header className="app-header">
      <span className="brand-icon"><PeopleIcon size={93} /></span>
      <span className="brand-divider" aria-hidden="true" />
      <h1>Customer Management System</h1>
      <span className="header-grid" aria-hidden="true"><GridIcon size={87} /></span>
    </header>
  )
}

// Scroll to a panel and move focus there, without opening a phone's keyboard.
function reveal(panel) {
  if (!panel) return
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  panel.focus({ preventScroll: true })
  panel.scrollIntoView?.({ behavior: still ? 'auto' : 'smooth', block: 'start' })
}

// onUnauthorized(message): called when the server refuses the sign-in (expired, signed out elsewhere).
export default function App({ onUnauthorized }) {
  const [customers, setCustomers] = useState([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState(null)
  const [editing, setEditing] = useState(null) // customer being edited, or null
  const formPanel = useRef(null)
  const { toast, notify, clear } = useToast()

  const latest = useLatest()

  const refresh = useCallback(async () => {
    const current = latest() // only the newest request's answer is shown
    setListError(null)
    try {
      const list = await api.getCustomers()
      if (current()) setCustomers(list)
    } catch (e) {
      if ((e.status === 401 || e.status === 403) && onUnauthorized) onUnauthorized(e.message)  // signed out, or no longer an administrator
      else if (current()) setListError(e.message)
    } finally {
      if (current()) setLoading(false)
    }
  }, [onUnauthorized, latest])

  useEffect(() => {
    refresh()
  }, [refresh])

  // Stop editing, but only if the form is showing the customer with this id.
  const stopEditing = (id) => setEditing((current) => (current?.id === id ? null : current))

  // Run one change; returns true on success so the form knows it may clear.
  const run = async (action, successMessage) => {
    try {
      const result = await action()
      notify('success', successMessage(result))
    } catch (e) {
      if ((e.status === 401 || e.status === 403) && onUnauthorized) onUnauthorized(e.message)
      else notify('error', e.message)
      return false
    }
    await refresh()
    return true
  }

  // ---- handlers wired into the form/list ----

  const handleAdd = (values, file) => {
    notify('info', 'Adding customer…')
    return run(() => api.addCustomer(values, file), (c) => `Customer '${c.name}' added.`)
  }

  const handleUpdate = async (id, values, file) => {
    const ok = await run(() => api.updateCustomer(id, values, file), (c) => `Customer '${c.name}' updated.`)
    if (ok) stopEditing(id)
    return ok
  }

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this customer and their image?')) return
    const ok = await run(() => api.deleteCustomer(id), () => 'Customer deleted.')
    if (ok) stopEditing(id)
  }

  const handleEdit = (customer) => {
    setEditing(customer)
    reveal(formPanel.current)
  }

  return (
    <div className="app">
      <AppHeader />
      <Toast toast={toast} onClose={clear} />

      <main className="app-main">
        <AddCustomer
          panelRef={formPanel}
          onSubmit={handleAdd}
          editing={editing}
          onUpdate={handleUpdate}
          onCancelEdit={() => setEditing(null)}
        />

        <CustomerList
          customers={customers}
          loading={loading}
          error={listError}
          onRetry={refresh}
          onEdit={handleEdit}
          onDelete={handleDelete}
        />
      </main>
    </div>
  )
}
