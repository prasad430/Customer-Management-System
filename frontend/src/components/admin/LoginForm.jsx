import { useState } from 'react'
import * as api from '../../api.js'
import { UserIcon } from '../../Icons.jsx'
import { Link } from '../../router.jsx'

export default function LoginForm({ onSignedIn, notice }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event) => {
    event.preventDefault()
    if (!username.trim() || !password) {
      setError('Enter your email or username and your password.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await api.login(username.trim(), password))
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }

  return (
    <section className="glass panel login-card" aria-labelledby="login-title">
      <div className="list-header">
        <span className="list-header-icon"><UserIcon size={30} /></span>
        <h2 id="login-title">Sign in</h2>
      </div>
      <nav className="login-tabs" aria-label="Sign in or register">
        <span aria-current="page">Sign in</span>
        <Link to="/register">Register</Link>
      </nav>
      <form onSubmit={submit} noValidate className="login-form">
        <p className="form-hint">Sign in with your username or the email you registered with.</p>
        {notice && <p className="form-note" role="status">{notice}</p>}
        <div className="field">
          <label htmlFor="admin-user">Email or username</label>
          <div className="input-wrap plain">
            <input id="admin-user" type="text" autoComplete="username" autoCapitalize="off" spellCheck={false}
              value={username} onChange={(e) => setUsername(e.target.value)} data-autofocus autoFocus />
          </div>
        </div>
        <div className="field">
          <label htmlFor="admin-pass">Password</label>
          <div className="input-wrap plain">
            <input id="admin-pass" type="password" autoComplete="current-password"
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <Link to="/forgot-password" className="login-forgot">Forgot password?</Link>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="gradient-bar submit-bar login-submit" disabled={busy}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </section>
  )
}
