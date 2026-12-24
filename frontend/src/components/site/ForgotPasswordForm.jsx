import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../api.js'
import { CODE_LENGTH, emailProblem, newPasswordProblems, passwordStrength } from '../../passwordResetValidation.js'
import { Link } from '../../router.jsx'
import Field from './Field.jsx'
import OtpInput from './OtpInput.jsx'

// Whole seconds left until `deadline` (a time in milliseconds), counted down once a second.
function useCountdown(deadline) {
  const left = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  const [seconds, setSeconds] = useState(left)
  useEffect(() => {
    setSeconds(left())
    if (!deadline) return undefined
    const timer = setInterval(() => setSeconds(left()), 1000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadline])
  return seconds
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

// A password box with its own Show / Hide button.
function PasswordInput({ id, value, onChange, invalid, describedBy, autoFocus, autoComplete = 'new-password' }) {
  const [shown, setShown] = useState(false)
  return (
    <span className="password-box">
      <input id={id} type={shown ? 'text' : 'password'} autoComplete={autoComplete} value={value} onChange={onChange}
        aria-invalid={invalid || undefined} aria-describedby={describedBy} data-autofocus={autoFocus || undefined}
        autoCapitalize="off" spellCheck={false} />
      <button type="button" className="password-toggle" aria-pressed={shown} onClick={() => setShown((s) => !s)}
        aria-label={`${shown ? 'Hide' : 'Show'} ${id === 'fp-new' ? 'new password' : 'password confirmation'}`}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </span>
  )
}

function StrengthMeter({ password, email }) {
  const { level, label, rules } = passwordStrength(password, email)
  return (
    <div className="strength" id="fp-strength">
      <div className="strength-bar" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => <span key={n} className={n <= level ? `on level-${level}` : undefined} />)}
      </div>
      <p className="strength-label" aria-live="polite">{level ? `Password strength: ${label}` : 'Password strength'}</p>
      <ul className="strength-rules">
        {rules.map((rule) => (
          <li key={rule.id} className={rule.ok ? 'ok' : undefined}>
            <span aria-hidden="true">{rule.ok ? '✓' : '○'}</span> {rule.text}
            <span className="sr-only">{rule.ok ? ' (done)' : rule.required ? ' (needed)' : ' (optional)'}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

// Forgot Password, in four steps on one page:
//   email -> the code that was emailed -> a new password -> done.
// The reset token the server hands out after the code lives only in this component's memory.
export default function ForgotPasswordForm() {
  const [step, setStep] = useState('email') // 'email' | 'code' | 'reset' | 'done'
  const [email, setEmail] = useState('')
  const [emailError, setEmailError] = useState('')
  const [failure, setFailure] = useState(null)
  const [note, setNote] = useState(null)
  const [busy, setBusy] = useState(false)
  const [expiresAt, setExpiresAt] = useState(0)
  const [resendAt, setResendAt] = useState(0)
  const [code, setCode] = useState('')
  const [codeKey, setCodeKey] = useState(0) // a new key clears the six boxes
  const [token, setToken] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState({})
  const heading = useRef(null)
  const started = useRef(false)

  const expiresIn = useCountdown(step === 'code' ? expiresAt : 0)
  const resendIn = useCountdown(step === 'code' ? resendAt : 0)

  // each new step (and each cleared set of boxes) puts the cursor where the person types next, or at the
  // heading when there is nothing to type; not when the page first opens
  useEffect(() => {
    if (!started.current) { started.current = true; return }
    const scope = heading.current?.parentElement
    const target = scope?.querySelector('[data-autofocus]') ?? heading.current
    target?.focus({ preventScroll: true })
  }, [step, codeKey])

  const guard = useCallback(async (action) => {
    setBusy(true)
    setFailure(null)
    try {
      return await action()
    } catch (e) {
      setFailure(e.message)
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])

  const sendCode = async (again = false) => {
    const sent = await guard(() => api.requestPasswordReset(email.trim()))
    if (!sent) return
    const now = Date.now()
    setExpiresAt(now + sent.expires_in * 1000)
    setResendAt(now + sent.resend_after * 1000)
    setNote(again ? 'We sent a new code. The earlier one no longer works.' : sent.message)
    setCode('')
    setCodeKey((k) => k + 1)
    setStep('code')
  }

  const submitEmail = (event) => {
    event.preventDefault()
    const problem = emailProblem(email)
    setEmailError(problem)
    if (!problem) sendCode(false)
  }

  const submitCode = async (event) => {
    event.preventDefault()
    if (code.length !== CODE_LENGTH) { setFailure(`Enter all ${CODE_LENGTH} digits of the code.`); return }
    setNote(null)
    const verified = await guard(() => api.verifyPasswordResetCode(email.trim(), code))
    if (verified) {
      setToken(verified.reset_token)
      setStep('reset')
    } else {
      setCode('')
      setCodeKey((k) => k + 1) // empty boxes, the first one focused again
    }
  }

  const submitPassword = async (event) => {
    event.preventDefault()
    const found = newPasswordProblems(password, confirm, email)
    setErrors(found)
    if (Object.keys(found).length) return
    const done = await guard(() => api.resetPassword(email.trim(), token, password, confirm))
    if (done) {
      setPassword('')
      setConfirm('')
      setToken('')
      setStep('done')
    }
  }

  const startAgain = () => {
    setToken('')
    setPassword('')
    setConfirm('')
    setErrors({})
    setFailure(null)
    setNote(null)
    setStep('email')
  }

  if (step === 'done') {
    return (
      <div className="site-form-done" role="status">
        <h2 ref={heading} tabIndex={-1}>Password changed</h2>
        <p>Your password has been changed and your other sign-ins have ended. Sign in with the new password.</p>
        <Link to="/admin" className="site-link site-link-primary">Sign in</Link>
      </div>
    )
  }

  if (step === 'reset') {
    return (
      <form className="site-form fp-form" onSubmit={submitPassword} noValidate aria-labelledby="fp-title">
        <h2 id="fp-title" ref={heading} tabIndex={-1} className="fp-title">Choose a new password</h2>
        <p className="fp-lead">Your code was accepted. Choose the new password for <strong>{email.trim()}</strong>.</p>
        <Field id="fp-new" label="New password" error={errors.password} wide>
          <PasswordInput id="fp-new" value={password} invalid={Boolean(errors.password)} autoFocus
            describedBy={errors.password ? 'fp-new-err' : 'fp-strength'}
            onChange={(e) => { setPassword(e.target.value); setErrors((x) => ({ ...x, password: undefined })) }} />
        </Field>
        <StrengthMeter password={password} email={email} />
        <Field id="fp-confirm" label="Confirm new password" error={errors.confirm} wide>
          <PasswordInput id="fp-confirm" value={confirm} invalid={Boolean(errors.confirm)}
            describedBy={errors.confirm ? 'fp-confirm-err' : undefined}
            onChange={(e) => { setConfirm(e.target.value); setErrors((x) => ({ ...x, confirm: undefined })) }} />
        </Field>
        {failure && <p className="site-form-error" role="alert">{failure}</p>}
        <button type="submit" className="site-link site-link-accent site-form-submit" disabled={busy}>
          {busy ? 'Changing your password…' : 'Change password'}
        </button>
        {failure && /start again|no longer valid/i.test(failure) && (
          <button type="button" className="site-link-link site-link fp-secondary" onClick={startAgain}>Start again</button>
        )}
      </form>
    )
  }

  if (step === 'code') {
    const expired = expiresIn === 0
    return (
      <form className="site-form fp-form" onSubmit={submitCode} noValidate aria-labelledby="fp-title">
        <h2 id="fp-title" ref={heading} tabIndex={-1} className="fp-title">Enter the verification code</h2>
        <p className="fp-lead" id="fp-lead">
          {note ?? 'If that email belongs to an account, a verification code is on its way.'}{' '}
          Enter the {CODE_LENGTH}-digit code sent to <strong>{email.trim()}</strong>.
        </p>
        <div className="site-field site-field-wide">
          <span className="fp-label" id="fp-code-label">Verification code</span>
          <OtpInput key={codeKey} labelId="fp-code-label" describedBy="fp-lead" invalid={Boolean(failure)} disabled={busy}
            onChange={(digits) => { setCode(digits); setFailure(null) }} />
          <p className="fp-timer" role="timer" aria-live="off">
            {expired ? 'This code has expired. Ask for a new one.' : `The code expires in ${clock(expiresIn)}.`}
          </p>
        </div>
        {failure && <p className="site-form-error" role="alert">{failure}</p>}
        <button type="submit" className="site-link site-link-accent site-form-submit" disabled={busy || code.length !== CODE_LENGTH || expired}>
          {busy ? 'Checking…' : 'Verify code'}
        </button>
        <p className="fp-resend">
          {resendIn > 0
            ? <span>You can ask for a new code in {clock(resendIn)}.</span>
            : <button type="button" className="site-link-link site-link" disabled={busy} onClick={() => sendCode(true)}>Resend code</button>}
          {' '}
          <button type="button" className="site-link-link site-link" onClick={startAgain}>Use a different email</button>
        </p>
      </form>
    )
  }

  return (
    <form className="site-form fp-form" onSubmit={submitEmail} noValidate aria-labelledby="fp-title">
      <h2 id="fp-title" ref={heading} tabIndex={-1} className="fp-title">Reset your password</h2>
      <p className="fp-lead">Enter the email address you registered with. We will email you a verification code.</p>
      <Field id="fp-email" label="Email" error={emailError} wide>
        <input id="fp-email" type="email" autoComplete="email" autoCapitalize="off" spellCheck={false} data-autofocus
          value={email} aria-invalid={Boolean(emailError) || undefined} aria-describedby={emailError ? 'fp-email-err' : undefined}
          onChange={(e) => { setEmail(e.target.value); setEmailError('') }} />
      </Field>
      {failure && <p className="site-form-error" role="alert">{failure}</p>}
      <button type="submit" className="site-link site-link-accent site-form-submit" disabled={busy}>
        {busy ? 'Sending…' : 'Send Verification Code'}
      </button>
      <p className="site-form-alt">Remembered it? <Link to="/admin">Back to sign in</Link></p>
    </form>
  )
}
