import { Link, useLocation } from '../../router.jsx'
import { SECTIONS } from '../../sections.js'

export const ADMIN_PAGES = [
  { id: 'menus', to: '/admin', label: 'Menu Management' },
  { id: 'content', to: '/admin/content', label: 'Content Management' },
  { id: 'users', to: '/admin/users', label: 'Users' },
  { id: 'enquiries', to: '/admin/enquiries', label: 'Enquiries' },
  { id: 'customers', to: '/customers', label: 'Customers' },
  { id: 'website', to: '/', label: 'View website' },
]

function Items({ current }) {
  const { path, search } = useLocation()
  return ADMIN_PAGES.map((p) => {
    if (p.id !== current) return <Link key={p.id} to={p.to} className="admin-nav-item">{p.label}</Link>
    // inside a part of the current page (one section of the content) its entry leads back to the start
    if (p.id === 'content' && (path !== p.to || search)) {
      return <Link key={p.id} to={p.to} className="admin-nav-item on" aria-current="page">{p.label}</Link>
    }
    return <span key={p.id} className="admin-nav-item on" aria-current="page">{p.label}</span>
  })
}

// The sections of the website, listed under Content Management while it is open.
function ContentSections() {
  const open = new URLSearchParams(useLocation().search).get('section')
  return (
    <ul className="admin-subnav" aria-label="Content sections">
      {SECTIONS.map((s) => (
        <li key={s.id}>
          <Link to={`/admin/content?section=${s.id}`} className={s.id === open ? 'on' : undefined}
            aria-current={s.id === open ? 'true' : undefined}>{s.name}</Link>
        </li>
      ))}
    </ul>
  )
}

// The sidebar of the dashboard pages.
export function Sidebar({ current }) {
  return (
    <nav className="glass admin-nav" aria-label="Admin">
      <Items current={current} />
      {current === 'content' && <ContentSections />}
    </nav>
  )
}

// The same links as a slim bar above the customer manager, so the way back is always there.
export function AdminBar({ current, session, onSignOut }) {
  return (
    <div className="admin-bar-wrap">
      <div className="glass admin-bar">
        <nav aria-label="Admin"><Items current={current} /></nav>
        <span className="admin-bar-user">
          Signed in as <strong>{session.username}</strong>
          <button type="button" className="btn btn-ghost" onClick={() => onSignOut()}>Sign out</button>
        </span>
      </div>
    </div>
  )
}
