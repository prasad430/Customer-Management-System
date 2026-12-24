import App from '../App.jsx'
import AdminGate from '../components/admin/AdminGate.jsx'
import { AdminBar } from '../components/admin/AdminNav.jsx'

// The customer manager, behind the same administrator sign-in as the menus.
export default function CustomersPage() {
  return (
    <AdminGate>
      {({ session, signOut }) => (
        <>
          <AdminBar current="customers" session={session} onSignOut={signOut} />
          <App onUnauthorized={signOut} />
        </>
      )}
    </AdminGate>
  )
}
