import { useState } from 'react'
import * as api from '../../../api.js'
import { todayISO, validateInquiry } from '../../../inquiryValidation.js'
import { Link } from '../../../router.jsx'
import { EMAIL, EMAIL_URL, PHONE, PHONE_URL, WHATSAPP_URL } from '../../../siteInfo.js'
import BlockList from '../Blocks.jsx'
import EnquiryForm from '../EnquiryForm.jsx'
import Field from '../Field.jsx'
import { heroImage, paragraphs, partsOf } from './cms.js'
import { CAR_CATEGORIES, DESTINATIONS, TOURS, VEHICLES, vehiclesFor } from './data.js'
import { Ico, PageHero, Section, Wrap } from './kit.jsx'

const MODES = [
  { id: 'stay', label: 'Book a Stay', icon: 'bed', to: '/book-now', scene: 'villa', tone: 'dusk', sub: 'Where would you like to stay?' },
  { id: 'car', label: 'Book a Car', icon: 'car', to: '/book-now/car', scene: 'road', tone: 'gold', sub: 'Tell us the pickup and the dates.' },
  { id: 'tour', label: 'Book a Tour', icon: 'compass', to: '/book-now/tour', scene: 'tour', tone: 'mist', sub: 'Choose a package and a start date.' },
]
const MAX = { notes: 600 }

function Help() {
  return (
    <aside className="lux-help" aria-label="Need help?">
      <h2>Prefer to talk?</h2>
      <p>Call or message us and we will help you book.</p>
      <ul>
        <li><a href={PHONE_URL}><Ico name="phone" size={18} />{PHONE}</a></li>
        <li><a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer"><Ico name="chat" size={18} />WhatsApp us</a></li>
        <li><a href={EMAIL_URL}><Ico name="mail" size={18} />{EMAIL}</a></li>
      </ul>
      <h3>What happens next</h3>
      <ol>
        <li>You send the request.</li>
        <li>We check availability.</li>
        <li>We reply with the options and the price.</li>
      </ol>
      <p className="lux-help-note">Sending a request does not confirm a booking or take a payment.</p>
    </aside>
  )
}

// Book a car, or a tour. There is one enquiry route on the server for these: a "quote" for the service
// (car or tour) with the dates, so the request is sent as that, and the message says what was chosen.
function ServiceRequestForm({ mode, params }) {
  const car = mode === 'car'
  const today = todayISO()
  const first = (key, allowed) => (allowed.includes(params.get(key)) ? params.get(key) : '')
  const [values, setValues] = useState({
    name: '', email: '', phone: '', guests: '', notes: '', website: '',
    type: first('mode', ['rental', 'self', 'driver', 'luxury']) || 'rental',
    vehicle: first('vehicle', VEHICLES.map((v) => v.id)),
    tour: first('tour', TOURS.map((t) => t.slug)),
    pickup: params.get('pickup') ?? '', check_in: params.get('from') ?? '', check_out: params.get('to') ?? '',
    category: params.get('category') ?? '',
  })
  const [errors, setErrors] = useState({})
  const [failure, setFailure] = useState(null)
  const [busy, setBusy] = useState(false)
  const [receipt, setReceipt] = useState(null)

  const set = (name) => (event) => {
    setValues((v) => ({ ...v, [name]: event.target.value }))
    setErrors((e) => ({ ...e, [name]: undefined }))
  }
  const bind = (id, name) => ({ id, value: values[name], onChange: set(name), 'aria-invalid': Boolean(errors[name]), 'aria-describedby': errors[name] ? `${id}-err` : undefined })

  const vehicle = VEHICLES.find((v) => v.id === values.vehicle)
  const tour = TOURS.find((t) => t.slug === values.tour)
  const typeName = CAR_CATEGORIES.find((c) => c.mode === values.type)?.name ?? 'Car Rental'

  const submit = async (event) => {
    event.preventDefault()
    const notes = values.notes.trim()
    const found = {}
    if (notes.length > MAX.notes) found.notes = `Use ${MAX.notes} characters or fewer.`
    if (car) {
      if (!values.pickup.trim()) found.pickup = 'Say where you would like to pick the car up.'
      if (!values.check_in) found.check_in = 'Choose your pickup date.'
      else if (values.check_in < today) found.check_in = 'The pickup date cannot be in the past.'
      if (!values.check_out) found.check_out = 'Choose your return date.'
      else if (values.check_in && values.check_out < values.check_in) found.check_out = 'The return date cannot be before the pickup date.'
    } else {
      if (!tour) found.tour = 'Choose a tour package.'
      if (!values.check_in) found.check_in = 'Choose your travel start date.'
      else if (values.check_in < today) found.check_in = 'The start date cannot be in the past.'
    }
    const summary = car
      ? `Car booking request. Type: ${typeName}.${vehicle ? ` Car: ${vehicle.name}.` : ' Car: any available.'}${notes ? ` Notes: ${notes}` : ''}`
      : `Tour booking request. Package: ${tour?.title ?? ''}.${notes ? ` Notes: ${notes}` : ''}`
    const { errors: rules, data } = validateInquiry('quote', {
      ...values, service: mode, destination: car ? values.pickup : tour?.destination ?? '', message: summary,
      check_out: car ? values.check_out : '',
    })
    delete rules.message // composed here; its own limit is the notes' limit
    delete rules.destination
    const all = { ...rules, ...found }
    setErrors(all)
    setFailure(null)
    if (Object.keys(all).length) return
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
  const pool = car ? vehiclesFor(values.type) : []
  return (
    <form className="site-form lux-form" onSubmit={submit} noValidate aria-label={car ? 'Book a car' : 'Book a tour'}>
      <Field id="bk-name" label="Your name" error={errors.name}><input type="text" autoComplete="name" {...bind('bk-name', 'name')} /></Field>
      <Field id="bk-phone" label="Phone" error={errors.phone}><input type="tel" autoComplete="tel" placeholder="+91 99999 99999" {...bind('bk-phone', 'phone')} /></Field>
      <Field id="bk-email" label="Email" error={errors.email} wide><input type="email" autoComplete="email" {...bind('bk-email', 'email')} /></Field>

      {car ? (
        <>
          <Field id="bk-type" label="Type of car service" error={errors.type}>
            <select {...bind('bk-type', 'type')} onChange={(e) => { setValues((v) => ({ ...v, type: e.target.value, vehicle: '' })) }}>
              {CAR_CATEGORIES.map((c) => <option key={c.slug} value={c.mode}>{c.name}</option>)}
            </select>
          </Field>
          <Field id="bk-vehicle" label="Car (optional)">
            <select {...bind('bk-vehicle', 'vehicle')}>
              <option value="">Any available</option>
              {pool.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.seats} seats)</option>)}
            </select>
          </Field>
          <Field id="bk-pickup" label="Pickup location" error={errors.pickup} wide>
            <input type="text" list="bk-places" placeholder="For example: Shimla" {...bind('bk-pickup', 'pickup')} />
            <datalist id="bk-places">{DESTINATIONS.map((d) => <option key={d.slug} value={d.name} />)}</datalist>
          </Field>
          <Field id="bk-from" label="Pickup date" error={errors.check_in}><input type="date" min={today} {...bind('bk-from', 'check_in')} /></Field>
          <Field id="bk-to" label="Return date" error={errors.check_out}><input type="date" min={values.check_in || today} {...bind('bk-to', 'check_out')} /></Field>
          <Field id="bk-guests" label="Passengers (optional)" error={errors.guests}><input type="number" inputMode="numeric" min="1" max="50" {...bind('bk-guests', 'guests')} /></Field>
        </>
      ) : (
        <>
          <Field id="bk-tour" label="Tour package" error={errors.tour} wide>
            <select {...bind('bk-tour', 'tour')}>
              <option value="">Choose a package…</option>
              {TOURS.filter((t) => !t.custom).map((t) => <option key={t.slug} value={t.slug}>{t.title} ({t.days} days)</option>)}
            </select>
          </Field>
          <Field id="bk-from" label="Travel start date" error={errors.check_in}><input type="date" min={today} {...bind('bk-from', 'check_in')} /></Field>
          <Field id="bk-guests" label="Travellers (optional)" error={errors.guests}><input type="number" inputMode="numeric" min="1" max="50" {...bind('bk-guests', 'guests')} /></Field>
        </>
      )}
      <Field id="bk-notes" label="Additional requirements (optional)" error={errors.notes} wide>
        <textarea rows="4" {...bind('bk-notes', 'notes')} />
      </Field>
      <div className="site-trap" aria-hidden="true">
        <label htmlFor="bk-website">Leave this empty</label>
        <input id="bk-website" type="text" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
      </div>
      {failure && <p className="site-form-error" role="alert">{failure}</p>}
      <button type="submit" className="lux-btn lux-btn-gold site-form-submit" disabled={busy}>{busy ? 'Sending…' : car ? 'Send car booking request' : 'Send tour booking request'}</button>
    </form>
  )
}

// /book-now (a stay), /book-now/car and /book-now/tour
export function BookingLux({ mode = 'stay', title, search, content }) {
  const params = new URLSearchParams(search)
  const { hero, rest } = partsOf(content)
  const active = MODES.find((m) => m.id === mode) ?? MODES[0]
  const stayInitial = {
    destination: params.get('destination') ?? '', check_in: params.get('check_in') ?? '', check_out: params.get('check_out') ?? '',
    guests: params.get('guests') ?? '', message: params.get('stay') ? `I am interested in ${params.get('stay').slice(0, 60)}.` : '',
  }
  return (
    <>
      <PageHero eyebrow="Book Now" title={mode === 'stay' ? hero?.title || title || 'Book Now' : active.label} subtitle={paragraphs(hero?.description)[0] && mode === 'stay' ? paragraphs(hero.description)[0] : active.sub}
        scene={active.scene} tone={active.tone} seed={5} image={mode === 'stay' ? heroImage(hero) : null} pending={mode === 'stay' && !content.ready}
        crumbs={[['Home', '/'], ['Book Now', '/book-now'], ...(mode === 'stay' ? [] : [[active.label]])]} />
      <Section id="booking" tone="ivory">
        <nav className="lux-booktabs" aria-label="What would you like to book?">
          <ul>
            {MODES.map((m) => (
              <li key={m.id}><Link to={m.to} className={m.id === mode ? 'on' : undefined} aria-current={m.id === mode ? 'page' : undefined}><Ico name={m.icon} size={18} />{m.label}</Link></li>
            ))}
            <li><Link to="/request-a-quote"><Ico name="chat" size={18} />Request a Quote</Link></li>
          </ul>
        </nav>
        <div className="lux-bookgrid">
          <div className="lux-formcard">
            <h2>{active.label}</h2>
            {mode === 'stay' && <EnquiryForm kind="booking" initial={stayInitial} submitLabel={hero?.button_url ? '' : hero?.button_text} preview={content.preview} />}
            {mode !== 'stay' && <ServiceRequestForm key={`${mode}${search}`} mode={mode} params={params} />}
          </div>
          <Help />
        </div>
      </Section>
      {rest.length > 0 && mode === 'stay' && <div className="lux-section lux-white"><Wrap><div className="site-page has-blocks"><BlockList blocks={rest} /></div></Wrap></div>}
    </>
  )
}

export function QuoteLux({ title, search, content }) {
  const params = new URLSearchParams(search)
  const service = ['stay', 'car', 'tour'].includes(params.get('service')) ? params.get('service') : ''
  const about = (params.get('about') ?? '').slice(0, 60)
  const { hero, rest } = partsOf(content)
  return (
    <>
      <PageHero eyebrow="Request a Quote" title={hero?.title || title || 'Request a Quote'}
        subtitle={paragraphs(hero?.description)[0] || 'Tell us what you need and we will send you a price.'}
        scene="tour" tone="gold" seed={3} image={heroImage(hero)} pending={!content.ready} crumbs={[['Home', '/'], ['Request a Quote']]} />
      <Section id="quote" tone="ivory">
        <div className="lux-bookgrid">
          <div className="lux-formcard">
            <h2>Your request</h2>
            <EnquiryForm kind="quote" submitLabel={hero?.button_url ? '' : hero?.button_text} preview={content.preview}
              initial={{ service, destination: params.get('destination') ?? '', message: about && `I am interested in ${about}.` }} />
          </div>
          <Help />
        </div>
      </Section>
      {rest.length > 0 && <div className="lux-section lux-white"><Wrap><div className="site-page has-blocks"><BlockList blocks={rest} /></div></Wrap></div>}
    </>
  )
}
