import { useEffect, useState } from 'react'
import { navigate } from '../../../router.jsx'
import { todayISO } from '../../../inquiryValidation.js'
import { SITE_NAME } from '../../../siteInfo.js'
import BlockList, { Slides } from '../Blocks.jsx'
import Scene from './Scene.jsx'
import { heroImage, listingFor, partsOf } from './cms.js'
import { DESTINATIONS, FEATURES, SERVICE_LIST, VEHICLES } from './data.js'
import { Btn, CardGrid, CtaBand, DestinationCard, FeatureTile, Gallery, Ico, SampleNote, Section, ServiceCard, VehicleCard, Wrap } from './kit.jsx'

const SLIDES = [['villa', 'night'], ['villa', 'gold'], ['shimla', 'mist']]
const SLIDE_MS = 6500

// The picture area of the home page: the pictures an administrator published, or the built-in views.
function HeroPictures({ photos }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(() => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  const count = SLIDES.length
  useEffect(() => {
    if (paused || photos.length) return undefined
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), SLIDE_MS)
    return () => clearInterval(timer)
  }, [paused, photos.length, count])

  if (photos.length) return <Slides images={photos} />
  return (
    <>
      {SLIDES.map(([name, tone], i) => (
        <div key={`${name}-${tone}`} className={i === index ? 'lux-slide on' : 'lux-slide'} aria-hidden="true">
          <Scene name={name} tone={tone} seed={i + 1} />
        </div>
      ))}
      <div className="lux-slide-controls">
        <button type="button" className="lux-arrow lux-arrow-prev" onClick={() => { setIndex((index + count - 1) % count); setPaused(true) }} aria-label="Previous picture"><Ico name="left" /></button>
        <button type="button" className="lux-arrow lux-arrow-next" onClick={() => { setIndex((index + 1) % count); setPaused(true) }} aria-label="Next picture"><Ico name="right" /></button>
        <div className="lux-dots">
          {SLIDES.map(([name, tone], i) => (
            <button key={`${name}-${tone}`} type="button" className={i === index ? 'lux-dot on' : 'lux-dot'} aria-label={`Show picture ${i + 1} of ${count}`}
              aria-current={i === index || undefined} onClick={() => { setIndex(i); setPaused(true) }} />
          ))}
          <button type="button" className="lux-dot-pause" onClick={() => setPaused((p) => !p)}>{paused ? 'Play' : 'Pause'}</button>
        </div>
      </div>
    </>
  )
}

// Where, when and for how many: opens the booking form with those answers filled in.
function StaySearch() {
  const today = todayISO()
  const [v, setV] = useState({ destination: '', check_in: '', check_out: '', guests: '2' })
  const [note, setNote] = useState('')
  const set = (k) => (e) => { setV((s) => ({ ...s, [k]: e.target.value })); setNote('') }
  const submit = (e) => {
    e.preventDefault()
    if (v.check_in && v.check_out && v.check_out <= v.check_in) return setNote('Check-out must be after check-in.')
    const q = new URLSearchParams()
    for (const [k, val] of Object.entries(v)) if (val) q.set(k, val)
    const text = q.toString()
    navigate(`/book-now${text ? `?${text}` : ''}`)
  }
  return (
    <form className="lux-search" role="search" aria-label="Find a stay" onSubmit={submit}>
      <label className="lux-search-field">
        <span><Ico name="pin" size={15} />Destination</span>
        <select value={v.destination} onChange={set('destination')}>
          <option value="">Anywhere we serve</option>
          {DESTINATIONS.map((d) => <option key={d.slug} value={d.name}>{d.name}</option>)}
        </select>
      </label>
      <label className="lux-search-field">
        <span><Ico name="calendar" size={15} />Check-in</span>
        <input type="date" min={today} value={v.check_in} onChange={set('check_in')} />
      </label>
      <label className="lux-search-field">
        <span><Ico name="calendar" size={15} />Check-out</span>
        <input type="date" min={v.check_in || today} value={v.check_out} onChange={set('check_out')} />
      </label>
      <label className="lux-search-field lux-search-narrow">
        <span><Ico name="users" size={15} />Guests</span>
        <input type="number" min="1" max="50" inputMode="numeric" value={v.guests} onChange={set('guests')} />
      </label>
      <button type="submit" className="lux-btn lux-btn-gold lux-search-go"><Ico name="search" size={18} />Search stays</button>
      {note && <p className="lux-search-note" role="alert">{note}</p>}
    </form>
  )
}

const FEATURED_VEHICLES = ['swift', 'city', 'creta', 'eclass'].map((id) => VEHICLES.find((v) => v.id === id))
const FEATURED_SERVICES = ['homestay-villa', 'car-rental', 'chauffeur-services', 'tour-planning'].map((s) => SERVICE_LIST.find((x) => x.slug === s))
const HOME_GALLERY = [
  { caption: 'The villa at night', scene: 'villa', tone: 'night', seed: 1 },
  { caption: 'Poolside mornings', scene: 'villa', tone: 'day', seed: 2 },
  { caption: 'Shimla in the mist', scene: 'shimla', tone: 'mist', seed: 3 },
  { caption: 'Charminar at golden hour', scene: 'hyderabad', tone: 'gold', seed: 4 },
  { caption: 'Kerala backwaters', scene: 'backwater', tone: 'dusk', seed: 5 },
]

export default function HomeLux({ content }) {
  const { hero, rest, items } = partsOf(content)
  const photos = hero ? [hero.background_image, ...hero.images].filter(Boolean) : []
  const title = hero?.title || SITE_NAME
  // "Introducing" was the old placeholder heading line; it is not a tagline
  const tagline = hero?.subtitle && hero.subtitle !== 'Introducing' ? hero.subtitle : 'Feel Like Home... Away From Home'
  const lead = hero?.description || 'Experience comfort, luxury and warm hospitality at our beautiful homestays.'
  const pending = content.ready ? undefined : 'site-pending'

  return (
    <>
      <section className="lux-home-hero" aria-labelledby="home-title">
        <div className="lux-home-bg"><HeroPictures photos={photos} /></div>
        <div className="lux-hero-shade lux-hero-shade-side" aria-hidden="true" />
        <Wrap className="lux-home-inner">
          <p className="lux-welcome">Welcome to</p>
          <h1 id="home-title" className={pending}>{title}</h1>
          <p className={`lux-script ${pending ?? ''}`.trim()}>{tagline}</p>
          <p className="lux-home-lead">{lead}</p>
          <ul className="lux-tiles" aria-label="What we offer">
            {FEATURES.map(([icon, name]) => <FeatureTile key={name} icon={icon} title={name} tone="glass" />)}
          </ul>
          <div className="lux-actions">
            <Btn to="/book-now" tone="gold" icon="arrow">Book Now</Btn>
            <Btn to="/request-a-quote" tone="ghost">Request a Quote</Btn>
          </div>
        </Wrap>
        <svg className="lux-hero-wave" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true" focusable="false">
          <path d="M0 60V38C240 4 480 0 760 20c280 20 460 22 680-12v52z" fill="var(--lux-ivory)" />
          <path d="M0 40C240 8 480 4 760 24c280 20 460 22 680-12" fill="none" stroke="var(--lux-gold)" strokeWidth="3" />
        </svg>
      </section>

      <Wrap className="lux-search-wrap"><StaySearch /></Wrap>

      <Section id="home-destinations" eyebrow="Where to" title="Featured destinations" intro="Hill stations, heritage cities and green valleys, each with stays and cars to match."
        actions={<Btn to="/locations" tone="outline" size="sm" icon="arrow">All destinations</Btn>}>
        <CardGrid label="Featured destinations" className="lux-grid-4">
          {DESTINATIONS.slice(0, 4).map((d) => <DestinationCard key={d.slug} d={d} image={heroImage(listingFor(items.filter((i) => i.section_name === 'location'), d.slug))} />)}
        </CardGrid>
      </Section>

      <Section id="home-vehicles" tone="white" eyebrow="On the road" title="Featured vehicles" intro="Hatchbacks to luxury saloons, with or without a driver."
        actions={<Btn to="/cars" tone="outline" size="sm" icon="arrow">All cars</Btn>}>
        <CardGrid label="Featured vehicles" className="lux-grid-4">
          {FEATURED_VEHICLES.map((v) => <VehicleCard key={v.id} v={v} mode={v.modes[0]} compact />)}
        </CardGrid>
        <SampleNote>Sample vehicles and indicative placeholder rates (*). The price is confirmed in your quote.</SampleNote>
      </Section>

      <Section id="home-services" eyebrow="What we do" title="Featured services" intro="Everything for the trip, from one place."
        actions={<Btn to="/services" tone="outline" size="sm" icon="arrow">All services</Btn>}>
        <CardGrid label="Featured services" className="lux-grid-4">
          {FEATURED_SERVICES.map((s) => <ServiceCard key={s.slug} s={s} />)}
        </CardGrid>
      </Section>

      <Section id="home-gallery" tone="white" eyebrow="Moments" title="Gallery" intro="A look at the places we send you.">
        <Gallery items={HOME_GALLERY} label="Home gallery" />
        <SampleNote>Illustrations stand in until photographs are added in Content Management.</SampleNote>
      </Section>

      {rest.length > 0 && <div className="lux-section lux-ivory"><Wrap><div className="site-page has-blocks site-home-blocks"><BlockList blocks={rest} /></div></Wrap></div>}

      <CtaBand title="Ready to feel at home?" text="Tell us where and when. We reply with options and a price." scene="villa" tone="night">
        <Btn to="/book-now" tone="gold" icon="arrow">Book Now</Btn>
        <Btn to="/request-a-quote" tone="ghost">Request a Quote</Btn>
      </CtaBand>
    </>
  )
}
