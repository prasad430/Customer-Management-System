import { useState } from 'react'
import * as api from '../../api.js'
import { SERVICES, todayISO, validateInquiry } from '../../inquiryValidation.js'
import { Link } from '../../router.jsx'
import Field from './Field.jsx'

// The Book Now (kind "booking") and Request a Quote (kind "quote") forms.
// `preview`: the administrator is looking at the page, so nothing can be sent from it.
export default function EnquiryForm({ kind, initial = {}, submitLabel = '', preview = false }) {
  const booking = kind === 'booking'
  const [values, setValues] = useState({
    name: '', email: '', phone: '', destination: initial.destination ?? '',
    service: booking ? 'stay' : initial.service ?? '', check_in: initial.check_in ?? '', check_out: initial.check_out ?? '',
    guests: initial.guests ?? '', message: initial.message ?? '', website: '',
  })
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
    if (preview) return
    const { errors: found, data } = validateInquiry(kind, values)
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length) return
    setBusy(true)
    try {
      setReceipt(await api.sendInquiry(data))
    } catch (e) {
      setFailure(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (receipt) {
    return (
      <div className="site-form-done" role="status">
        <h2>Request received</h2>
        <p>{receipt.message}</p>
        <p>Your reference is <strong>{receipt.reference}</strong>.</p>
        <Link to="/" className="lux-btn lux-btn-gold">Back to the home page</Link>
      </div>
    )
  }

  const today = todayISO()
  return (
    <form className="site-form" onSubmit={submit} noValidate aria-label={booking ? 'Book a stay' : 'Request a quote'}>
      <Field id="enq-name" label="Your name" error={errors.name}>
        <input type="text" autoComplete="name" {...bind('enq-name', 'name')} />
      </Field>
      <Field id="enq-phone" label="Phone" error={errors.phone}>
        <input type="tel" autoComplete="tel" placeholder="+91 99999 99999" {...bind('enq-phone', 'phone')} />
      </Field>
      <Field id="enq-email" label="Email" error={errors.email} wide>
        <input type="email" autoComplete="email" {...bind('enq-email', 'email')} />
      </Field>

      {!booking && (
        <Field id="enq-service" label="I would like a quote for" error={errors.service}>
          <select {...bind('enq-service', 'service')}>
            <option value="">Choose…</option>
            {SERVICES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </Field>
      )}
      <Field id="enq-destination" label={booking ? 'Where would you like to stay?' : 'Destination (optional)'}
        error={errors.destination} wide={booking}>
        <input type="text" placeholder="For example: Shimla" {...bind('enq-destination', 'destination')} />
      </Field>

      <Field id="enq-in" label={booking ? 'Check-in' : 'From (optional)'} error={errors.check_in}>
        <input type="date" min={booking ? today : undefined} {...bind('enq-in', 'check_in')} />
      </Field>
      <Field id="enq-out" label={booking ? 'Check-out' : 'To (optional)'} error={errors.check_out}>
        <input type="date" min={values.check_in || (booking ? today : undefined)} {...bind('enq-out', 'check_out')} />
      </Field>
      <Field id="enq-guests" label="Guests (optional)" error={errors.guests}>
        <input type="number" inputMode="numeric" min="1" max="50" {...bind('enq-guests', 'guests')} />
      </Field>
      <Field id="enq-message" label={booking ? 'Anything we should know? (optional)' : 'Tell us what you need'}
        error={errors.message} wide>
        <textarea rows="4" {...bind('enq-message', 'message')} />
      </Field>

      {/* a trap for form-filling programs: people never see or use it */}
      <div className="site-trap" aria-hidden="true">
        <label htmlFor="enq-website">Leave this empty</label>
        <input id="enq-website" type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
      </div>

      {failure && <p className="site-form-error" role="alert">{failure}</p>}
      {preview && <p className="site-form-note">Sending is switched off in the preview.</p>}
      <button type="submit" className="lux-btn lux-btn-gold site-form-submit" disabled={busy || preview}>
        {busy ? 'Sending…' : submitLabel || (booking ? 'Send booking request' : 'Send quote request')}
      </button>
    </form>
  )
}
