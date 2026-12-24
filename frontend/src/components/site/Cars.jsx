import { useState } from 'react'
import { Link } from '../../router.jsx'
import { listingAddress } from '../../sections.js'
import { normalizeRoute } from '../../siteRoutes.js'
import hero from '../../assets/car-hero.jpg'
import economy from '../../assets/car-economy.jpg'
import suv from '../../assets/car-suv.jpg'
import luxury from '../../assets/car-luxury.jpg'
import van from '../../assets/car-van.jpg'
import { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import { ViewDetails } from './ListingGrid.jsx'
import RichText from './RichText.jsx'

// The Car page, and the pages of the four Car menus (Car Rental, Self Drive Cars, With Driver,
// Luxury Cars), which are this same page with that category selected. The buttons switch the
// category on the page itself.
//
// The vehicles are the vehicle types below (the page's own cards) followed by the cars published in
// Content Management (the Car section's listings): the ones of a category are shown in it, and a car
// whose category is none of the four is a Car Rental one. A published car never replaces a card.
// Only the four Car Rental cards carry a price (the one given for them), and no vehicle shows a
// rating, because the data holds neither reviews nor prices for them.
// Book Now opens the quote form for a car with the vehicle named, which is what the site has for
// asking for a car (a stay is the only thing its Book Now form books).

const INTRO = 'Travel in comfort and style with our reliable car rental services.'

export const CATEGORIES = [
  { id: 'rental', label: 'Car Rental', icon: 'car' },
  { id: 'self', label: 'Self Drive Cars', icon: 'car' },
  { id: 'driver', label: 'With Driver', icon: 'user' },
  { id: 'luxury', label: 'Luxury Cars', icon: 'diamond' },
]

// Which category a name or address belongs to; null when it is none of the four.
// The category a Car menu stands for, or null. A listing's own menu (its address is /cars/<name>, like
// every car published in Content Management) is that car, never a category, whatever its name.
export function categoryOfMenu(menu) {
  return listingAddress(menu.menu_url) ? null : categoryOf(`${menu.menu_name} ${menu.menu_url}`)
}

export function categoryOf(text) {
  const t = String(text ?? '').toLowerCase()
  if (/self/.test(t)) return 'self'
  if (/driver|chauffeur/.test(t)) return 'driver'
  if (/luxury|premium|vip/.test(t)) return 'luxury'
  if (/rental|rent/.test(t)) return 'rental'
  return null
}

// The sentences Content Management was filled with when these pages had only built-in text. They are
// not something anyone wrote for the page, so the introduction above replaces them; text written
// for the page always wins.
const OLD_DEFAULT = /^(Need a car for the airport|Interested in .+\? Send us your route and dates)/

const ASK = 'Price on request'
const BUILT_IN = {
  rental: [
    { id: 'economy', name: 'Economy Car Rental', text: 'Perfect for city travel and short trips.', image: economy, seats: 4, specs: ['Fuel Efficient', 'AC'], price: '₹1,999/day' },
    { id: 'suv', name: 'SUV Car Rental', text: 'Spacious and comfortable for families.', image: suv, seats: 7, specs: ['High Comfort', 'AC'], price: '₹3,499/day' },
    { id: 'luxury', name: 'Luxury Car Rental', text: 'Experience premium travel.', image: luxury, seats: 5, specs: ['Premium Interior', 'AC'], price: '₹5,999/day' },
    { id: 'tempo', name: 'Tempo Traveller', text: 'Ideal for group travel and tours.', image: van, seats: 12, specs: ['AC', 'Spacious'], price: '₹2,999/day' },
  ],
  self: [
    { id: 'economy', name: 'Economy Self-Drive', text: 'A small, easy car to drive yourself around town.', image: economy, seats: 4, specs: ['Fuel Efficient', 'AC'] },
    { id: 'premium', name: 'Premium Self-Drive', text: 'Drive a premium sedan on your own schedule.', image: luxury, seats: 5, specs: ['Premium Interior', 'AC'] },
    { id: 'suv', name: 'SUV Self-Drive', text: 'Room for the family and the luggage, with you at the wheel.', image: suv, seats: 7, specs: ['High Comfort', 'AC'] },
  ],
  driver: [
    { id: 'sedan', name: 'Sedan with Driver', text: 'A professional driver for local and outstation trips.', image: economy, seats: 4, specs: ['Local & Outstation', 'AC'] },
    { id: 'suv', name: 'SUV with Driver', text: 'Travel together in comfort, driven by a professional.', image: suv, seats: 7, specs: ['Local & Outstation', 'AC'] },
    { id: 'luxury', name: 'Luxury Car with Driver', text: 'Arrive in style with a professional chauffeur.', image: luxury, seats: 5, specs: ['Premium Interior', 'AC'] },
  ],
  luxury: [
    { id: 'sedan', name: 'Luxury Sedan', text: 'Premium comfort for business and leisure travel.', image: luxury, seats: 5, specs: ['Premium Interior', 'AC'] },
    { id: 'suv', name: 'Premium SUV', text: 'Space and presence for longer journeys.', image: suv, seats: 7, specs: ['High Comfort', 'AC'] },
    { id: 'vip', name: 'VIP & Special Occasions', text: 'A high-end car for weddings, events and VIP guests.', image: luxury, seats: 5, specs: ['Chauffeur on request', 'AC'] },
  ],
}

const quoteFor = (name) => `/request-a-quote?${new URLSearchParams({ service: 'car', about: name })}`

// A car published in Content Management, in the shape the cards use.
function fromListing(item) {
  const picture = item.images[0] ?? item.background_image
  const seats = Number(item.attributes?.seats) || 0
  return {
    id: item.content_id, item, name: item.title, text: item.description, image: picture?.url, alt: picture?.alt || picture?.caption || '',
    seats, specs: item.details ?? [], price: item.price,
    unavailable: item.attributes?.availability === 'unavailable',
  }
}

function Spec({ icon, children }) {
  return <li>{ICONS[icon]}{children}</li>
}

function VehicleCard({ v }) {
  const priceLead = v.item ? '' : 'From'
  return (
    <li className="cars-card" data-content={v.item?.content_id}>
      <div className="cars-card-media">
        {v.image
          ? <img src={v.image} alt={v.alt ?? ''} loading="lazy" width="720" height="480" />
          : <span className="cars-card-none">{v.name}</span>}
        {v.price
          ? <p className="cars-badge">{priceLead && <small>{priceLead}</small>}{v.price}</p>
          : <p className="cars-badge cars-badge-ask">{ASK}</p>}
      </div>
      <div className="cars-card-body">
        <h3><span className="cars-card-icon">{ICONS.car}</span>{v.name}</h3>
        {v.text && <p className="cars-card-text">{v.text}</p>}
        <ul className="cars-specs">
          {v.seats > 0 && <Spec icon="seat">{v.seats} Seats</Spec>}
          {v.specs.map((s) => <Spec key={s} icon={/ac$/i.test(s) ? 'snow' : /fuel/i.test(s) ? 'fuel' : 'sparkle'}>{s}</Spec>)}
        </ul>
        <div className="cars-card-actions">
          {v.item && <ViewDetails item={v.item} className="cars-details" aria-label={`View details of ${v.name}`}>View Details</ViewDetails>}
          {v.unavailable
            ? <span className="cars-unavailable">Currently unavailable</span>
            : <Link to={quoteFor(v.name)} className="cars-book" aria-label={`Book ${v.name}: request a quote`}>Book Now{ICONS.arrow}</Link>}
        </div>
      </div>
    </li>
  )
}

const PERKS = [
  { icon: 'plane', title: 'Easy Booking', text: 'Book in just a few clicks' },
  { icon: 'shield', title: 'Safe & Reliable', text: 'Travel with confidence' },
  { icon: 'support', title: '24/7 Support', text: 'We are always here' },
  { icon: 'globe', title: 'Nationwide Service', text: 'Travel across India' },
]

// "Our Car Services" -> Our Car <span>Services</span>: the last word carries the accent colour.
function Heading({ text, pending }) {
  const words = String(text).trim().split(/\s+/)
  const last = words.pop()
  return (
    <h1 className={pending || undefined}>
      {words.length > 0 && `${words.join(' ')} `}<span className="about-accent">{last}</span>
    </h1>
  )
}

// `initial`: the category to open with. `about`: a name for the quote request in the closing row
// (the Car menu's own page this is, when it is one). `others`: Car submenus that are none of the
// four categories, listed under the vehicles. `exclude`: addresses of listings that are the
// categories themselves, not vehicles.
export default function Cars({ title, hero: block, items = [], initial = 'rental', about = '', pending = '', exclude = new Set(), children }) {
  const [category, setCategory] = useState(initial)
  const picture = block?.background_image
  const written = block && (block.subtitle || block.body || (block.description && !OLD_DEFAULT.test(block.description.trim())))
  const heading = block?.title || (title.toLowerCase() === 'car' ? 'Our Car Services' : title)

  const vehicles = items.filter((i) => !exclude.has(normalizeRoute(i.url))).map(fromListing)
  const own = vehicles.filter((v) => (categoryOf(v.item.attributes?.category) ?? 'rental') === category)
  // the cards of the design stay; the cars published in Content Management join them
  const shown = [...BUILT_IN[category], ...own]
  const label = CATEGORIES.find((c) => c.id === category).label

  return (
    <div className="about cars">
      <section className="about-hero services-hero cars-hero">
        {picture
          ? <Picture image={picture} className="about-hero-art" eager />
          : <img className="about-hero-art" src={hero} alt="" width="1800" height="2701" decoding="async" fetchpriority="high" />}
        <div className="about-hero-text">
          <Heading text={heading} pending={pending} />
          <div className={pending || undefined}>
            {written ? (
              <>
                {block.subtitle && <p className="about-sub">{block.subtitle}</p>}
                <Paragraphs text={block.description} className="about-lead" />
                <RichText text={block.body} />
                <Facts block={block} />
                <Gallery images={block.images} />
              </>
            ) : <p className="about-lead">{INTRO}</p>}
          </div>
          <span className="services-rule" aria-hidden="true" />
          {block?.button_url && <div className="about-actions"><BlockButton block={block} className="about-btn about-btn-ghost" /></div>}
        </div>
      </section>

      <section className="cars-section" aria-label="Our cars">
        <div className="services-filters" role="group" aria-label="Car categories">
          {CATEGORIES.map((c) => (
            <button key={c.id} type="button" className="services-filter" aria-pressed={category === c.id} onClick={() => setCategory(c.id)}>
              {ICONS[c.icon]}{c.label}
            </button>
          ))}
        </div>
        <p className="services-status" role="status">{`${label}: ${shown.length === 1 ? '1 vehicle' : `${shown.length} vehicles`}`}</p>
        <section className="cars-listings" aria-label={`${label} listings`}>
          <ul className="cars-grid" key={category}>
            {shown.map((v) => <VehicleCard key={v.id} v={v} />)}
          </ul>
        </section>
        <div className="about-actions cars-ask">
          <Link to={`/request-a-quote?${new URLSearchParams({ service: 'car', ...(about && { about }) })}`} className="about-btn about-btn-fill">
            {ICONS.chat}Request a car quote
          </Link>
          <Link to="/book-now" className="about-btn about-btn-ghost">{ICONS.calendar}Book a stay</Link>
        </div>
      </section>

      <section className="tour-perks cars-perks" aria-label="Why travel with us">
        {PERKS.map((p) => (
          <div key={p.title} className="tour-perk">
            <span className="tour-perk-icon">{ICONS[p.icon]}</span>
            <div><h3>{p.title}</h3><p>{p.text}</p></div>
          </div>
        ))}
      </section>

      {children}
    </div>
  )
}
