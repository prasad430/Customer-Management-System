import { useRef, useState } from 'react'
import {
  ChevronIcon, GearIcon, HashIcon, ListIcon, MailFilledIcon,
  PhoneIcon, SearchIcon, UserIcon,
} from '../Icons.jsx'
import CustomerRow from './CustomerRow.jsx'

const PAGE_SIZE = 10

const COLUMNS = [
  { key: 'num', Icon: HashIcon, size: 22, label: 'Row number', hidden: true },
  { key: 'id', label: 'ID' },
  { key: 'image', Icon: UserIcon, size: 20, label: 'Image' },
  { key: 'name', Icon: UserIcon, size: 20, label: 'Name' },
  { key: 'email', Icon: MailFilledIcon, size: 20, label: 'Email' },
  { key: 'mobile', Icon: PhoneIcon, size: 19, label: 'Mobile' },
  { key: 'actions', Icon: GearIcon, size: 20, label: 'Actions' },
]

function SearchBox({ query, onChange }) {
  const input = useRef(null)
  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => { e.preventDefault(); input.current?.focus() }}
    >
      <SearchIcon size={18} />
      <input
        ref={input}
        type="search"
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search by name..."
        aria-label="Search by name"
      />
      <button type="submit" className="search-button" aria-label="Search">
        <SearchIcon size={18} />
      </button>
    </form>
  )
}

function Pager({ page, totalPages, onChange }) {
  return (
    <nav className="pager" aria-label="Pagination">
      <button
        type="button" className="page-button page-prev" aria-label="Previous page"
        disabled={page === 1} onClick={() => onChange(page - 1)}
      >
        <ChevronIcon size={15} />
      </button>
      <span className="page-current" aria-current="page">{page}</span>
      <button
        type="button" className="page-button" aria-label="Next page"
        disabled={page === totalPages} onClick={() => onChange(page + 1)}
      >
        <ChevronIcon size={15} />
      </button>
    </nav>
  )
}

function CustomerTable({ rows, firstNumber, onEdit, onDelete }) {
  return (
    // focusable so keyboard users can scroll the table on narrow screens
    <div className="table-wrap" role="region" aria-label="Customers" tabIndex={0}>
      <table className="customer-table">
        <colgroup>
          {COLUMNS.map((c) => <col key={c.key} className={`col-${c.key}`} />)}
        </colgroup>
        <thead>
          <tr>
            {COLUMNS.map(({ key, Icon, size, label, hidden }) => (
              <th key={key} scope="col">
                <span className="th">
                  {Icon && <Icon size={size} />}
                  <span className={hidden ? 'sr-only' : undefined}>{label}</span>
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((c, i) => (
            <CustomerRow
              key={c.id} customer={c} number={firstNumber + i}
              onEdit={onEdit} onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function CustomerList({ customers, loading, error, onRetry, onEdit, onDelete }) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  // Search and paging are view-only: they never change the loaded data.
  const needle = query.trim().toLowerCase()
  const matches = needle
    ? customers.filter((c) => c.name.toLowerCase().includes(needle))
    : customers
  const totalPages = Math.max(1, Math.ceil(matches.length / PAGE_SIZE))
  const current = Math.min(page, totalPages) // stays valid after a delete
  const start = (current - 1) * PAGE_SIZE
  const visible = matches.slice(start, start + PAGE_SIZE)

  const ready = !loading && !error && customers.length > 0

  return (
    <section className="glass panel list-card" aria-labelledby="list-title">
      <div className="list-header">
        <span className="list-header-icon"><ListIcon size={30} /></span>
        <h2 id="list-title">Customer List</h2>
        <SearchBox query={query} onChange={(value) => { setQuery(value); setPage(1) }} />
      </div>

      {loading && <div className="list-status" role="status">Loading customers…</div>}

      {!loading && error && (
        <div className="list-status" role="alert">
          <p className="field-error">{error}</p>
          <button type="button" className="btn btn-ghost" onClick={onRetry}>Retry</button>
        </div>
      )}

      {!loading && !error && !customers.length && (
        <p className="list-status">No customers yet. Add one above.</p>
      )}

      {ready && (
        <>
          <CustomerTable rows={visible} firstNumber={start + 1} onEdit={onEdit} onDelete={onDelete} />

          {!matches.length && (
            <p className="list-status">No customers match “{query.trim()}”.</p>
          )}

          <div className="list-footer">
            <span aria-live="polite">
              Showing {matches.length ? start + 1 : 0} to {start + visible.length} of {matches.length}{' '}
              {matches.length === 1 ? 'customer' : 'customers'}
            </span>
            <Pager page={current} totalPages={totalPages} onChange={setPage} />
          </div>
        </>
      )}
    </section>
  )
}
