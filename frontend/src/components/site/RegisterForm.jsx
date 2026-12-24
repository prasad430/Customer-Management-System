import { useState } from 'react'
import * as api from '../../api.js'
import { Link } from '../../router.jsx'
import { MAX_USERNAME, MIN_PASSWORD, MIN_USERNAME, validateRegister } from '../../registerValidation.js'
import Field from './Field.jsx'

// The Register form: a visitor makes an account (name, email, password). The account can sign in,
// but it never opens the admin area.
export default function RegisterForm() {
  const [values, setValues] = useState({ username: '', email: '', password: '', confirm: '', website: '' })
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(null)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState(null)

  const set = (name) => (event) => {
    setValues((v) => ({ ...v, [name]: event.target.value }))
    setErrors((e) => ({ ...e, [name]: undefined }))
  }
  const bind = (id, name, hint) => ({
    id, value: values[name], onChange: set(name),
    'aria-invalid': Boolean(errors[name]),
    'aria-describedby': errors[name] ? `${id}-err` : hint ? `${id}-hint` : undefined,
  })

  const submit = async (event) => {
    event.preventDefault()
    const { errors: found, data } = validateRegister(values)
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      setReceipt(await api.register(data))
      setValues((v) => ({ ...v, password: '', confirm: '' })) // the password does not stay in the page
    } catch (e) {
      setFailure(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (receipt) {
    return (
      <div className="site-form-done" role="status">
        <h2>Account created</h2>
        <p>Welcome, {receipt.username}. {receipt.message}</p>
        <Link to="/admin" className="site-link site-link-primary">Sign in</Link>
      </div>
    )
  }

  return (
    <form className="site-form" onSubmit={submit} noValidate aria-label="Register">
      <Field id="reg-username" label="Username" error={errors.username} wide
        hint={`${MIN_USERNAME}-${MAX_USERNAME} characters: letters, digits, dot, underscore or dash.`}>
        <input type="text" autoComplete="username" autoCapitalize="off" spellCheck={false}
          {...bind('reg-username', 'username', true)} />
      </Field>
      <Field id="reg-email" label="Email" error={errors.email} wide>
        <input type="email" autoComplete="email" {...bind('reg-email', 'email')} />
      </Field>
      <Field id="reg-password" label="Password" error={errors.password}
        hint={`At least ${MIN_PASSWORD} characters.`}>
        <input type="password" autoComplete="new-password" {...bind('reg-password', 'password', true)} />
      </Field>
      <Field id="reg-confirm" label="Confirm password" error={errors.confirm}>
        <input type="password" autoComplete="new-password" {...bind('reg-confirm', 'confirm')} />
      </Field>

      {/* a trap for form-filling programs: people never see or use it */}
      <div className="site-trap" aria-hidden="true">
        <label htmlFor="reg-website">Leave this empty</label>
        <input id="reg-website" type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
      </div>

      {failure && <p className="site-form-error" role="alert">{failure}</p>}
      <button type="submit" className="site-link site-link-accent site-form-submit" disabled={busy}>
        {busy ? 'Creating your account…' : 'Create account'}
      </button>
      <p className="site-form-alt">Already have an account? <Link to="/admin">Sign in</Link></p>
    </form>
  )
}
