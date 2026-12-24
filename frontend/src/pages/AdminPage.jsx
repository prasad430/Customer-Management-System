import { useEffect, useRef } from 'react'
import AdminGate, { AdminHeader } from '../components/admin/AdminGate.jsx'
import { Sidebar } from '../components/admin/AdminNav.jsx'
import ContentManager from '../components/admin/cms/ContentManager.jsx'
import InquiryManager from '../components/admin/InquiryManager.jsx'
import MenuManager from '../components/admin/MenuManager.jsx'
import UserManager from '../components/admin/UserManager.jsx'
import { Toast, useToast } from '../components/Toast.jsx'

function Dashboard({ section, session, signOut }) {
  const { toast, notify, clear } = useToast()
  // Switching section (menus, content, users, enquiries) starts the reader at the new section's heading instead of
  // leaving focus on the link that is gone; the first visit leaves focus alone.
  const shown = useRef(section)
  useEffect(() => {
    if (shown.current === section) return
    shown.current = section
    document.querySelector('.admin-layout h2')?.focus({ preventScroll: true })
  }, [section])
  const Section = { content: ContentManager, enquiries: InquiryManager, users: UserManager }[section] ?? MenuManager
  return (
    <div className="app admin">
      <AdminHeader session={session} onSignOut={signOut} />
      <Toast toast={toast} onClose={clear} />
      <main className="app-main">
        <div className="admin-layout">
          <Sidebar current={section} />
          <Section notify={notify} onUnauthorized={signOut} />
        </div>
      </main>
    </div>
  )
}

// /admin (menus), /admin/content, /admin/users and /admin/enquiries, behind the administrator's sign-in.
export default function AdminPage({ section = 'menus' }) {
  return <AdminGate>{({ session, signOut }) => <Dashboard section={section} session={session} signOut={signOut} />}</AdminGate>
}
