import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../../api.js'
import { TrashIcon } from '../../Icons.jsx'
import { SERVICES } from '../../inquiryValidation.js'
import { useLatest } from '../../useLatest.js'
import ConfirmDelete from './ConfirmDelete.jsx'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'handled', label: 'Handled' },
]
const serviceLabel = (value) => SERVICES.find((s) => s.value === value)?.label ?? value

const received = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function request(inquiry) {
  const parts = []
  if (inquiry.kind === 'quote') parts.push(serviceLabel(inquiry.service))
  if (inquiry.destination) parts.push(inquiry.destination)
  if (inquiry.check_in) parts.push(inquiry.check_out ? `${inquiry.check_in} to ${inquiry.check_out}` : inquiry.check_in)
  if (inquiry.guests) parts.push(`${inquiry.guests} ${inquiry.guests === 1 ? 'guest' : 'guests'}`)
  return parts.join(' · ')
}

function Row({ inquiry, busy, onToggle, onDelete }) {
  const next = inquiry.status === 'new' ? 'Mark handled' : 'Mark new'
  return (
    <tr className={inquiry.status === 'handled' ? 'row-inactive' : undefined}>
      <td>{received(inquiry.created_at)}</td>
      <td>{inquiry.kind === 'booking' ? 'Booking' : 'Quote'}</td>
      <td className="name-cell">{inquiry.name}</td>
      <td className="enquiry-contact">
        <a href={`tel:${inquiry.phone.replace(/[^\d+]/g, '')}`}>{inquiry.phone}</a>
        <a href={`mailto:${inquiry.email}`}>{inquiry.email}</a>
      </td>
      <td className="enquiry-request">
        <span>{request(inquiry)}</span>
        {inquiry.message && <span className="enquiry-message">{inquiry.message}</span>}
      </td>
      <td>
        <span className={inquiry.status === 'new' ? 'status-badge status-active' : 'status-badge status-inactive'}>
          <span className="status-dot" aria-hidden="true" />{inquiry.status === 'new' ? 'New' : 'Handled'}
        </span>
      </td>
      <td>
        <div className="actions">
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => onToggle(inquiry)}
            aria-label={`${next}: ${inquiry.name}`}>{next}</button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => onDelete(inquiry)}
            aria-label={`Delete the enquiry from ${inquiry.name}`}><TrashIcon size={16} />Delete</button>
        </div>
      </td>
    </tr>
  )
}

// The booking and quote requests visitors sent from the website, newest first.
export default function InquiryManager({ notify, onUnauthorized }) {
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [filter, setFilter] = useState('all')
  const [deleting, setDeleting] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const alive = useRef(true)
  const failedStatus = useRef(null) // the HTTP status of the last failed change
  const latest = useLatest()

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const handleFailure = useCallback((e) => {
    if (e.status === 401 || e.status === 403) {
      onUnauthorized(e.status === 401 ? e.message : 'Only administrators can read enquiries.')
      return true
    }
    return false
  }, [onUnauthorized])

  const refresh = useCallback(async () => {
    const current = latest() // only the newest request's answer is shown
    setLoadError(null)
    try {
      const list = await api.getInquiries()
      if (current()) setItems(list)
    } catch (e) {
      if (!handleFailure(e) && current()) setLoadError(e.message)
    } finally {
      if (current()) setLoading(false)
    }
  }, [handleFailure, latest])

  useEffect(() => { refresh() }, [refresh])

  const change = async (action, success) => {
    failedStatus.current = null
    try {
      await action()
    } catch (e) {
      failedStatus.current = e.status ?? null
      if (!handleFailure(e)) notify('error', e.message)
      return e.message
    }
    notify('success', success)
    await refresh()
    return null
  }

  const toggle = async (inquiry) => {
    const status = inquiry.status === 'new' ? 'handled' : 'new'
    setBusyId(inquiry.inquiry_id)
    await change(() => api.setInquiryStatus(inquiry.inquiry_id, status), `Enquiry from ${inquiry.name} marked ${status}.`)
    if (alive.current) setBusyId(null)
  }

  const confirmDelete = async () => {
    const inquiry = deleting
    setBusyId(inquiry.inquiry_id)
    const failure = await change(() => api.deleteInquiry(inquiry.inquiry_id), `Enquiry from ${inquiry.name} deleted.`)
    if (!alive.current) return
    setBusyId(null)
    if (!failure || failedStatus.current === 404 || (failedStatus.current === null && failure.includes('not found'))) setDeleting(null)
  }

  const shown = useMemo(() => items.filter((i) => filter === 'all' || i.status === filter), [items, filter])
  const fresh = items.filter((i) => i.status === 'new').length

  return (
    <section className="glass panel list-card" aria-labelledby="enquiries-title">
      <div className="list-header menu-header">
        <h2 id="enquiries-title" tabIndex={-1}>Enquiries</h2>
        <span className="enquiry-count" aria-live="polite">{fresh} new</span>
      </div>

      <div className="menu-toolbar">
        <div className="segmented" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value}
              className={filter === f.value ? 'segment on' : 'segment'} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {loading && <div className="list-status" role="status"><span className="spinner" aria-hidden="true" />Loading enquiries…</div>}
      {!loading && loadError && (
        <div className="list-status" role="alert">
          <p className="field-error">{loadError}</p>
          <button type="button" className="btn btn-ghost" onClick={refresh}>Retry</button>
        </div>
      )}
      {!loading && !loadError && !items.length && (
        <p className="list-status">No enquiries yet. Requests sent from Book Now and Request a Quote appear here.</p>
      )}

      {!loading && !loadError && items.length > 0 && (
        <>
          <div className="table-wrap" role="region" aria-label="Enquiries" tabIndex={0}>
            <table className="customer-table menu-table enquiry-table">
              <thead>
                <tr>
                  {['Received', 'Type', 'Name', 'Contact', 'Request', 'Status', 'Actions'].map((h) => (
                    <th key={h} scope="col"><span className="th">{h}</span></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((i) => (
                  <Row key={i.inquiry_id} inquiry={i} busy={busyId === i.inquiry_id}
                    onToggle={toggle} onDelete={setDeleting} />
                ))}
              </tbody>
            </table>
          </div>
          {!shown.length && <p className="list-status">No enquiries match this filter.</p>}
        </>
      )}

      {deleting && (
        <ConfirmDelete title="Delete this enquiry?" confirmLabel="Delete enquiry" busy={busyId === deleting.inquiry_id}
          onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
          The {deleting.kind === 'booking' ? 'booking request' : 'quote request'} from <strong>{deleting.name}</strong> will
          be removed from the database. This cannot be undone.
        </ConfirmDelete>
      )}
    </section>
  )
}
