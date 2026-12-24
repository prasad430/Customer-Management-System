import { useCallback, useEffect, useState } from 'react'
import * as api from '../../api.js'
import { GridIcon, PeopleIcon, UserIcon } from '../../Icons.jsx'
import { getSession, saveSession } from '../../auth.js'
import { Link, navigate } from '../../router.jsx'
import LoginForm from './LoginForm.jsx'

export function AdminHeader({ session, onSignOut }) {
  return (
    <header className="app-header admin-header">
      <span className="brand-icon"><PeopleIcon size={93} /></span>
      <span className="brand-divider" aria-hidden="true" />
      <h1>Admin Dashboard</h1>
      {session
        ? (
          <div className="admin-user">
            <span>Signed in as <strong>{session.username}</strong></span>
            <button type="button" className="btn btn-ghost" onClick={() => onSignOut()}>Sign out</button>
          </div>
        )
        : <span className="header-grid" aria-hidden="true"><GridIcon size={87} /></span>}
    </header>
  )
}

// What a signed-in visitor sees where only administrators may go.
function VisitorNotice({ session, onSignOut }) {
  return (
    <section className="glass panel login-card" aria-labelledby="visitor-title">
      <div className="list-header">
        <span className="list-header-icon"><UserIcon size={30} /></span>
        <h2 id="visitor-title">Administrators only</h2>
      </div>
      <div className="login-form">
        <p className="form-note" role="status">
          You are signed in as <strong>{session.username}</strong>, a regular user account.
          Only accounts with the admin role can open the admin area.
        </p>
        <Link to="/account" className="btn btn-ghost">My account</Link>
        <button type="button" className="btn btn-ghost" onClick={() => onSignOut()}>Sign out</button>
      </div>
    </section>
  )
}

// Everything behind the administrator's sign-in. Shows the sign-in form until somebody has signed
// in, then calls children({ session, signOut }). `signOut(message)` ends the session (and revokes
// the token on the server); pass a message to explain why on the form, e.g. "session expired".
// A visitor who signs in here is sent to their account page: the server would refuse them anyway.
export default function AdminGate({ children }) {
  const [session, setSession] = useState(getSession)
  const [notice, setNotice] = useState(null)
  // A regular user may have been made an administrator since signing in: ask the server before saying no.
  const [checking, setChecking] = useState(() => Boolean(getSession() && getSession().role !== 'admin'))

  useEffect(() => {
    if (!checking) return
    api.me().then((who) => {
      const current = getSession()
      if (current && who.role === 'admin') {  // nobody signed out while the question was on its way
        const next = { ...current, role: who.role, roles: who.roles }
        saveSession(next)
        setSession(next)
      }
    }).catch(() => setSession(getSession())) // a refused token already ended the session
      .finally(() => setChecking(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const signOut = useCallback((message) => {
    api.endSession()
    setSession(null)
    setNotice(typeof message === 'string' ? message : null)
  }, [])

  const signedIn = (result) => {
    saveSession(result)
    setSession(result)
    setNotice(null)
    if (result.role !== 'admin') navigate('/account')
  }

  if (session?.access_token && session.role === 'admin') return children({ session, signOut })
  return (
    <div className="app admin">
      <AdminHeader session={null} onSignOut={signOut} />
      <main className="app-main">
        {session && checking && <p className="list-status" role="status"><span className="spinner" aria-hidden="true" />Checking your sign-in…</p>}
        {session && !checking && <VisitorNotice session={session} onSignOut={signOut} />}
        {!session && <LoginForm onSignedIn={signedIn} notice={notice} />}
      </main>
    </div>
  )
}
