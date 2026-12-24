import { useId, useMemo, useState } from 'react'
import { todayISO } from '../../../inquiryValidation.js'
import { Link, navigate } from '../../../router.jsx'
import BlockList from '../Blocks.jsx'
import EnquiryForm from '../EnquiryForm.jsx'
import ListingGrid from '../ListingGrid.jsx'
import Scene, { CarArt } from './Scene.jsx'
import { heroImage, isFleetListing, paragraphs, partsOf } from './cms.js'
import {
  CAR_CATEGORIES, DESTINATIONS, DRIVER_FEATURES, SELF_DRIVE_STEPS, VEHICLES, money, vehiclesFor,
} from './data.js'
import { Btn, CardGrid, CtaBand, FeatureTile, Gallery, Ico, PageHero, SampleNote, Section, VehicleCard, Wrap } from './kit.jsx'

const MORE_BLOCKS = (rest) => rest.length > 0 && (
  <div className="lux-section lux-ivory"><Wrap><div className="site-page has-blocks"><BlockList blocks={rest} /></div></Wrap></div>
)
const queryOf = (obj) => new URLSearchParams(Object.fromEntries(Object.entries(obj).filter(([, v]) => v))).toString()

// ------------------------------------------------------------------ /cars

export function CarsLux({ title, content, extra = [] }) {
  const { hero, rest, items } = partsOf(content)
  const fleet = items.filter(isFleetListing)
  return (
    <>
      <PageHero eyebrow="Car services" title={hero?.title || title || 'Cars'} subtitle="Drive, be driven or arrive in style"
        scene="road" tone="day" seed={3} image={heroImage(hero)} pending={!content.ready} crumbs={[['Home', '/'], [title || 'Cars']]}>
        {paragraphs(hero?.description)[0] && <p className="lux-hero-lead">{paragraphs(hero.description)[0]}</p>}
      </PageHero>
      <Section id="car-types" eyebrow="Choose your way to travel" title="Our car services">
        <ul className="lux-grid lux-grid-4 lux-grid-cats" aria-label="Car services">
          {CAR_CATEGORIES.map((c) => (
            <li key={c.slug} className="lux-card lux-card-cat" data-category={c.slug}>
              <Link className="lux-card-media" to={`/cars/${c.slug}`} tabIndex={-1} aria-hidden="true"><Scene name={c.scene} tone={c.tone} seed={2} /></Link>
              <div className="lux-card-body">
                <h3>{c.name}</h3>
                <p className="lux-card-text">{c.summary}</p>
                <Btn to={`/cars/${c.slug}`} tone="outline" size="sm" icon="arrow" aria-label={`Explore ${c.name}`}>Explore</Btn>
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="car-classes" tone="white" eyebrow="Vehicle categories" title="Something for every trip">
        <ul className="lux-classes" aria-label="Vehicle categories">
          {[['hatchback', 'Hatchback', 'City runs and small groups', '#c0392b'], ['sedan', 'Sedan', 'Comfort for four or five', '#2c3e50'], ['suv', 'SUV', 'Hills, luggage and space', '#1b2a41'], ['luxury', 'Luxury', 'Occasions and business', '#0a0f1a']].map(([kind, name, text, color]) => (
            <li key={kind}><CarArt kind={kind} color={color} /><h3>{name}</h3><p>{text}</p></li>
          ))}
        </ul>
      </Section>
      {extra.length > 0 && (
        <Section id="car-more" eyebrow="More" title="More car services">
          <ul className="lux-pills">{extra.map((m) => <li key={m.menu_id}><Btn to={m.menu_url} tone="outline" size="sm" icon="arrow">{m.menu_name}</Btn></li>)}</ul>
        </Section>
      )}
      {fleet.length > 0 && (
        <Section id="car-fleet" eyebrow="From our fleet" title="Cars added by our team">
          <ListingGrid items={fleet} label="Cars" />
        </Section>
      )}
      {MORE_BLOCKS(rest)}
      <CtaBand title="Need a car for your trip?" text="Send us your route and dates and we reply with options and a price." scene="road" tone="dusk">
        <Btn to="/book-now/car" tone="gold" icon="arrow">Book a Car</Btn>
        <Btn to="/request-a-quote?service=car" tone="ghost">Request a Quote</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ pieces shared by the four pages

function useCategory(slug) {
  return CAR_CATEGORIES.find((c) => c.slug === slug)
}

function CategoryHero({ cat, hero, content, children, size }) {
  return (
    <PageHero eyebrow="Cars" title={hero?.title || cat.name} subtitle={cat.tagline} scene={cat.scene} tone={cat.tone}
      image={heroImage(hero)} pending={!content.ready} size={size}
      crumbs={[['Home', '/'], ['Cars', '/cars'], [cat.name]]}>
      {children}
    </PageHero>
  )
}

function Lead({ cat, hero }) {
  return <p className="lux-lead">{paragraphs(hero?.description)[0] || cat.intro}</p>
}

const KIND_LABELS = [['all', 'All'], ['hatchback', 'Hatchback'], ['sedan', 'Sedan'], ['suv', 'SUV'], ['muv', 'MUV'], ['luxury', 'Luxury']]

// ------------------------------------------------------------------ /cars/car-rental

function RentalSearch({ value, onChange, onSearch }) {
  const today = todayISO()
  const id = useId()
  return (
    <form className="lux-search lux-search-car" role="search" aria-label="Find a rental car" onSubmit={(e) => { e.preventDefault(); onSearch() }}>
      <label className="lux-search-field"><span><Ico name="pin" size={15} />Pickup location</span>
        <select value={value.pickup} onChange={onChange('pickup')}>
          <option value="">Select location</option>
          {DESTINATIONS.map((d) => <option key={d.slug} value={d.name}>{d.name}</option>)}
        </select>
      </label>
      <label className="lux-search-field"><span><Ico name="calendar" size={15} />Pickup date</span>
        <input type="date" min={today} value={value.from} onChange={onChange('from')} />
      </label>
      <label className="lux-search-field"><span><Ico name="calendar" size={15} />Return date</span>
        <input type="date" min={value.from || today} value={value.to} onChange={onChange('to')} />
      </label>
      <button type="submit" className="lux-btn lux-btn-gold lux-search-go" aria-describedby={`${id}-n`}><Ico name="search" size={18} />Search Cars</button>
      <p id={`${id}-n`} className="lux-search-hint">Availability is confirmed when we reply to your request.</p>
    </form>
  )
}

export function CarRentalPage({ content }) {
  const cat = useCategory('car-rental')
  const { hero, rest, items } = partsOf(content)
  const [trip, setTrip] = useState({ pickup: '', from: '', to: '' })
  const [filter, setFilter] = useState({ kind: 'all', seats: 'any', text: '', sort: 'popular' })
  const [searched, setSearched] = useState(false)
  const setT = (k) => (e) => { setTrip((s) => ({ ...s, [k]: e.target.value })); setSearched(false) }
  const setF = (k) => (e) => setFilter((s) => ({ ...s, [k]: e.target.value }))

  const list = useMemo(() => {
    const text = filter.text.trim().toLowerCase()
    const out = vehiclesFor('rental').filter((v) => (filter.kind === 'all' || v.kind === filter.kind)
      && (filter.seats === 'any' || v.seats >= Number(filter.seats))
      && (!text || `${v.name} ${v.label} ${v.fuel}`.toLowerCase().includes(text)))
    if (filter.sort === 'low') out.sort((a, b) => a.perDay - b.perDay)
    if (filter.sort === 'high') out.sort((a, b) => b.perDay - a.perDay)
    return out
  }, [filter])
  const fleet = items.filter(isFleetListing)
  const bookTo = (v) => `/book-now/car?${queryOf({ mode: 'rental', vehicle: v.id, pickup: trip.pickup, from: trip.from, to: trip.to })}`

  return (
    <>
      <CategoryHero cat={cat} hero={hero} content={content} size="lg">
        <RentalSearch value={trip} onChange={setT} onSearch={() => { setSearched(true); document.getElementById('rental-fleet')?.scrollIntoView?.({ behavior: 'smooth' }) }} />
      </CategoryHero>

      <Section id="rental-intro" tone="ivory"><Lead cat={cat} hero={hero} />
        <ul className="lux-classes lux-classes-chips" aria-label="Vehicle categories">
          {KIND_LABELS.slice(1).map(([k, label]) => (
            <li key={k}>
              <button type="button" className={filter.kind === k ? 'lux-chipbtn on' : 'lux-chipbtn'} aria-pressed={filter.kind === k}
                onClick={() => setFilter((s) => ({ ...s, kind: s.kind === k ? 'all' : k }))}>{label}</button>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="rental-fleet" tone="white" eyebrow="Our Rental Cars" title="Choose your car">
        <form className="lux-filters" role="search" aria-label="Filter rental cars" onSubmit={(e) => e.preventDefault()}>
          <label><span>Search</span><input type="search" value={filter.text} onChange={setF('text')} placeholder="Name or fuel" /></label>
          <label><span>Category</span>
            <select value={filter.kind} onChange={setF('kind')}>{KIND_LABELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <label><span>Seats</span>
            <select value={filter.seats} onChange={setF('seats')}><option value="any">Any</option><option value="4">4 or more</option><option value="5">5 or more</option><option value="7">7 or more</option></select>
          </label>
          <label><span>Sort by</span>
            <select value={filter.sort} onChange={setF('sort')}><option value="popular">Featured</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select>
          </label>
          <button type="button" className="lux-btn lux-btn-outline lux-btn-sm" onClick={() => setFilter({ kind: 'all', seats: 'any', text: '', sort: 'popular' })}>Reset</button>
        </form>
        <p className="lux-count" role="status">
          {list.length} {list.length === 1 ? 'car' : 'cars'} shown
          {searched && (trip.pickup || trip.from) ? ` for ${[trip.pickup, trip.from && `from ${trip.from}`, trip.to && `to ${trip.to}`].filter(Boolean).join(' ')}. Book a car to send these details to us.` : ''}
        </p>
        {list.length
          ? <CardGrid label="Rental cars" className="lux-grid-4">{list.map((v) => <VehicleCard key={v.id} v={v} mode="rental" bookTo={bookTo(v)} />)}</CardGrid>
          : <p className="lux-empty">No cars match these filters. <button type="button" className="lux-linkbtn" onClick={() => setFilter({ kind: 'all', seats: 'any', text: '', sort: 'popular' })}>Show all cars</button></p>}
        <SampleNote>Sample vehicles and indicative placeholder rates (*). The final price is confirmed in your quote.</SampleNote>
      </Section>

      {fleet.length > 0 && <Section id="rental-added" eyebrow="From our fleet" title="Cars added by our team"><ListingGrid items={fleet} label="Cars" /></Section>}
      {MORE_BLOCKS(rest)}
      <CtaBand title="Need a car for longer, or one-way?" text="Send your route and dates and we reply with the price." scene="road" tone="dusk">
        <Btn to="/book-now/car?mode=rental" tone="gold" icon="arrow">Book a Car</Btn>
        <Btn to="/request-a-quote?service=car" tone="ghost">Request a Quote</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ /cars/self-drive

export function SelfDrivePage({ content }) {
  const cat = useCategory('self-drive')
  const { hero, rest } = partsOf(content)
  const today = todayISO()
  const [v, setV] = useState({ pickup: '', from: '', to: '', category: '' })
  const [note, setNote] = useState('')
  const set = (k) => (e) => { setV((s) => ({ ...s, [k]: e.target.value })); setNote('') }
  const vehicles = vehiclesFor('self')
  const gallery = [
    ...vehicles.slice(0, 3).map((car) => ({ caption: car.name, car })),
    { caption: 'Open roads', scene: 'selfdrive', tone: 'gold', seed: 2 },
    { caption: 'Mountain passes', scene: 'selfdrive', tone: 'mist', seed: 5 },
    { caption: 'Evening drives', scene: 'selfdrive', tone: 'dusk', seed: 7 },
  ]
  const submit = (e) => {
    e.preventDefault()
    if (!v.pickup) return setNote('Choose where you would like to pick the car up.')
    if (!v.from || !v.to) return setNote('Choose your pickup and return dates.')
    if (v.to < v.from) return setNote('The return date cannot be before the pickup date.')
    navigate(`/book-now/car?${queryOf({ mode: 'self', ...v })}`)
  }
  return (
    <>
      <CategoryHero cat={cat} hero={hero} content={content} />
      <Section id="self-intro" tone="ivory">
        <Lead cat={cat} hero={hero} />
        <ol className="lux-steps" aria-label="How self drive works">
          {SELF_DRIVE_STEPS.map(([name, text], i) => <li key={name}><span className="lux-num" aria-hidden="true">{i + 1}</span><h3>{name}</h3><p>{text}</p></li>)}
        </ol>
      </Section>

      <Section id="self-book" tone="white" eyebrow="Book your car" title="Pickup and return">
        <form className="lux-panel" onSubmit={submit} noValidate aria-label="Self drive booking">
          <label className="lux-search-field"><span><Ico name="pin" size={15} />Pickup location</span>
            <select value={v.pickup} onChange={set('pickup')}><option value="">Select location</option>{DESTINATIONS.map((d) => <option key={d.slug} value={d.name}>{d.name}</option>)}</select>
          </label>
          <label className="lux-search-field"><span><Ico name="calendar" size={15} />Pickup date</span><input type="date" min={today} value={v.from} onChange={set('from')} /></label>
          <label className="lux-search-field"><span><Ico name="calendar" size={15} />Return date</span><input type="date" min={v.from || today} value={v.to} onChange={set('to')} /></label>
          <label className="lux-search-field"><span><Ico name="car" size={15} />Car category</span>
            <select value={v.category} onChange={set('category')}><option value="">Any</option>{KIND_LABELS.slice(1, 4).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
          <button type="submit" className="lux-btn lux-btn-gold lux-search-go"><Ico name="key" size={18} />Continue to booking</button>
          {note && <p className="lux-search-note" role="alert">{note}</p>}
          <p className="lux-search-hint">This sends a booking request. Nothing is confirmed until we reply.</p>
        </form>
      </Section>

      <Section id="self-gallery" eyebrow="Vehicle gallery" title="On the road">
        <Gallery items={gallery} label="Self drive gallery" />
      </Section>

      <Section id="self-cars" tone="white" eyebrow="Car categories" title="Cars you can drive yourself">
        <CardGrid label="Self drive cars" className="lux-grid-4">{vehicles.map((car) => <VehicleCard key={car.id} v={car} mode="self" />)}</CardGrid>
        <SampleNote>Sample vehicles and indicative placeholder rates (*).</SampleNote>
      </Section>

      <Section id="self-need" eyebrow="Before you book" title="What to bring">
        <ul className="lux-checks lux-checks-lg">
          <li><Ico name="check" size={18} />A valid driving licence</li>
          <li><Ico name="check" size={18} />Photo identification</li>
          <li><Ico name="check" size={18} />The pickup and return details we confirm with you</li>
        </ul>
      </Section>
      {MORE_BLOCKS(rest)}
      <CtaBand title="Prefer someone else to drive?" scene="chauffeur" tone="dusk"><Btn to="/cars/with-driver" tone="gold" icon="arrow">See cars with driver</Btn></CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ /cars/with-driver

export function WithDriverPage({ content }) {
  const cat = useCategory('with-driver')
  const { hero, rest } = partsOf(content)
  const sedans = vehiclesFor('driver').filter((v) => v.kind === 'sedan')
  const suvs = vehiclesFor('driver').filter((v) => ['suv', 'muv'].includes(v.kind))
  return (
    <>
      <CategoryHero cat={cat} hero={hero} content={content}>
        <div className="lux-actions"><Btn to="#chauffeur-enquiry" tone="gold" icon="arrow" onClick={(e) => { e.preventDefault(); document.getElementById('chauffeur-enquiry')?.scrollIntoView?.({ behavior: 'smooth' }) }}>Book a Chauffeur</Btn></div>
      </CategoryHero>
      <Section id="driver-intro" tone="ivory" eyebrow="Chauffeur service" title="A driver who knows the road"><Lead cat={cat} hero={hero} />
        <ul className="lux-features">
          {DRIVER_FEATURES.map(([name, text], i) => <FeatureTile key={name} icon={['driver', 'shield', 'clock', 'route'][i]} title={name} text={text} />)}
        </ul>
      </Section>
      <Section id="driver-sedans" tone="white" eyebrow="Sedans" title="Comfortable for up to four">
        <CardGrid label="Sedans with driver" className="lux-grid-3">{sedans.map((v) => <VehicleCard key={v.id} v={v} mode="driver" />)}</CardGrid>
      </Section>
      <Section id="driver-suvs" eyebrow="SUVs and larger" title="Space for families and luggage">
        <CardGrid label="SUVs with driver" className="lux-grid-3">{suvs.map((v) => <VehicleCard key={v.id} v={v} mode="driver" />)}</CardGrid>
        <SampleNote>Sample vehicles and indicative placeholder rates (*), with a driver.</SampleNote>
      </Section>
      <Section id="driver-trips" tone="white" eyebrow="Popular trips" title="What guests book a driver for">
        <ul className="lux-trio lux-trips">
          {[['plane', 'Airport transfers', 'Arrivals and departures, timed to your flight.'], ['pin', 'City days', 'Monuments, markets and meetings without the parking.'], ['mountain', 'Hill drives', 'Mountain roads handled by someone who drives them often.']].map(([i, n, t]) => <FeatureTile key={n} icon={i} title={n} text={t} />)}
        </ul>
      </Section>
      <Section id="chauffeur-enquiry" eyebrow="Booking enquiry" title="Tell us about your trip" intro="We reply with the car, the driver arrangements and the price.">
        <div className="lux-formcard">
          <EnquiryForm kind="quote" submitLabel="Send chauffeur enquiry" initial={{ service: 'car', message: 'Chauffeur service: ' }} />
        </div>
      </Section>
      {MORE_BLOCKS(rest)}
    </>
  )
}

// ------------------------------------------------------------------ /cars/luxury-cars

export function LuxuryPage({ content }) {
  const cat = useCategory('luxury-cars')
  const { hero, rest } = partsOf(content)
  const cars = VEHICLES.filter((v) => v.kind === 'luxury')
  return (
    <>
      <CategoryHero cat={cat} hero={hero} content={content} size="lg">
        <div className="lux-actions"><Btn to="/book-now/car?mode=luxury" tone="gold" icon="arrow">Reserve a Luxury Car</Btn></div>
      </CategoryHero>
      <Section id="lux-intro" tone="navy" eyebrow="The collection" title="Premium cars for occasions that matter"><Lead cat={cat} hero={hero} />
        <CardGrid label="Luxury collection" className="lux-grid-4 lux-dark">{cars.map((v) => <VehicleCard key={v.id} v={v} mode="luxury" />)}</CardGrid>
        <SampleNote>Sample vehicles and indicative placeholder rates (*). Availability depends on the dates.</SampleNote>
      </Section>
      <Section id="lux-specs" tone="white" eyebrow="Specifications" title="Compare the collection">
        <div className="lux-tablewrap" tabIndex={0} role="region" aria-label="Luxury car specifications">
          <table className="lux-table">
            <thead><tr><th scope="col">Car</th><th scope="col">Seats</th><th scope="col">Bags</th><th scope="col">Fuel</th><th scope="col">Transmission</th><th scope="col">From / day*</th></tr></thead>
            <tbody>{cars.map((v) => <tr key={v.id}><th scope="row">{v.name}</th><td>{v.seats}</td><td>{v.bags}</td><td>{v.fuel}</td><td>{v.gear}</td><td>{money(v.perDay)}</td></tr>)}</tbody>
          </table>
        </div>
      </Section>
      <Section id="lux-occasions" eyebrow="Occasions" title="When guests choose a luxury car">
        <ul className="lux-trio">
          {[['star', 'Weddings', 'Arrive and depart in a car to match the day.'], ['bag', 'Business', 'Quiet, comfortable travel between meetings.'], ['plane', 'VIP airport transfers', 'A smooth start and end to a journey.']].map(([i, n, t]) => <FeatureTile key={n} icon={i} title={n} text={t} />)}
        </ul>
      </Section>
      <Section id="lux-book" tone="white" eyebrow="Premium booking" title="Reserve your car" intro="Tell us the date, the occasion and whether you would like a chauffeur.">
        <div className="lux-formcard">
          <EnquiryForm kind="quote" submitLabel="Send luxury car enquiry" initial={{ service: 'car', message: 'Luxury car enquiry: ' }} />
        </div>
      </Section>
      {MORE_BLOCKS(rest)}
    </>
  )
}

export const CAR_PAGES = { 'car-rental': CarRentalPage, 'self-drive': SelfDrivePage, 'with-driver': WithDriverPage, 'luxury-cars': LuxuryPage }
export { VEHICLES }
