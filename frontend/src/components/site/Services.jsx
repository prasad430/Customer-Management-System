import { useState } from 'react'
import { Link } from '../../router.jsx'
import { menuOf, sectionById } from '../../sections.js'
import { normalizeRoute } from '../../siteRoutes.js'
import villa from '../../assets/hero-villa.jpg'
import stay from '../../assets/service-stay.jpg'
import beach from '../../assets/tour-maldives.jpg'
import car from '../../assets/service-car.jpg'
import food from '../../assets/service-food.jpg'
import airport from '../../assets/service-airport.jpg'
import support from '../../assets/service-support.jpg'
import { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import { ViewDetails } from './ListingGrid.jsx'
import RichText from './RichText.jsx'

// The Services page: a picture header, category filters, and one card for each service we offer.
// Every card leads somewhere that already works: the Tour and Car pages, the Location page, or the
// Request a Quote form with the service filled in. Services published in Content Management (the
// Services section's listings) are shown after these, under "Other Services". The heading and
// introduction come from the page's published "Page heading" block when it has text; the built-in
// sentence is shown otherwise. Anything else published for this page goes below, in `children`.

const INTRO = 'We offer a range of premium services to make your stay comfortable, memorable and hassle-free.'

const FILTERS = [
  { id: 'all', label: 'All Services', icon: 'bed' },
  { id: 'accommodation', label: 'Accommodation', icon: 'home' },
  { id: 'travel', label: 'Travel & Tour', icon: 'plane' },
  { id: 'transport', label: 'Transport', icon: 'car' },
  { id: 'other', label: 'Other Services', icon: 'star' },
]

const quoteFor = (service, about) => `/request-a-quote?${new URLSearchParams({ ...(service && { service }), about })}`

// `to` is where Learn More leads. A card may belong to several categories (an airport transfer is
// both travel and transport).
function servicesOf(menus) {
  // the Location page when a menu leads to it, otherwise the booking form: either way, the way to a stay
  const locations = menuOf(sectionById('location'), menus)
  return [
    {
      id: 'accommodation', title: 'Premium Accommodation', icon: 'home', image: stay, categories: ['accommodation'],
      alt: 'A bright hotel room with a made bed and a window',
      text: 'Stay in our well-furnished and spacious villas for a relaxing experience.',
      to: locations ? normalizeRoute(locations.menu_url) : '/book-now',
    },
    {
      id: 'tours', title: 'Tour Packages', icon: 'plane', image: beach, categories: ['travel'],
      alt: 'A sandy beach with clear blue water and palm trees',
      text: 'Explore amazing destinations with our curated tour packages.',
      to: '/tour',
    },
    {
      id: 'car-rental', title: 'Car Rental', icon: 'car', image: car, categories: ['transport'],
      alt: 'A white SUV parked on a quiet road',
      text: 'Rent a car for a comfortable and convenient journey.',
      to: '/car',
    },
    {
      id: 'food', title: 'Food Services', icon: 'utensils', image: food, categories: ['other'],
      alt: 'A fresh meal served in a bowl',
      text: 'Enjoy delicious and hygienic food during your stay.',
      to: quoteFor('stay', 'Food Services'),
    },
    {
      id: 'airport', title: 'Airport Transfer', icon: 'plane', image: airport, categories: ['transport', 'travel'],
      alt: 'A traveller waiting in an airport lounge with an aeroplane taking off outside',
      text: 'Hassle-free pick-up and drop services from the airport.',
      to: quoteFor('car', 'Airport Transfer'),
    },
    {
      id: 'support', title: '24/7 Support', icon: 'support', image: support, categories: ['other'],
      alt: 'A headset beside a laptop',
      text: 'Our support team is always here to assist you.',
      to: quoteFor('', '24/7 Support'),
    },
  ]
}

// "Our Services" -> Our <span>Services</span>: the last word carries the accent colour.
function Heading({ text, pending }) {
  const words = String(text).trim().split(/\s+/)
  const last = words.pop()
  return (
    <h1 className={pending || undefined}>
      {words.length > 0 && `${words.join(' ')} `}<span className="about-accent">{last}</span>
    </h1>
  )
}

function ServiceCard({ service }) {
  const { title, text, icon, image, alt, to } = service
  return (
    <li className="services-card" data-service={service.id}>
      <div className="services-card-media"><img src={image} alt={alt} loading="lazy" width="900" height="640" /></div>
      <div className="services-card-body">
        <h3><span className="services-card-icon">{ICONS[icon]}</span>{title}</h3>
        <p>{text}</p>
        <Link to={to} className="services-more" aria-label={`Learn more about ${title}`}>Learn More{ICONS.arrow}</Link>
      </div>
    </li>
  )
}

// A service published in Content Management, drawn as the built-in ones are.
function PublishedCard({ item }) {
  const picture = item.images[0] ?? item.background_image
  return (
    <li className="services-card" data-content={item.content_id}>
      <div className="services-card-media">
        {picture
          ? <img src={picture.url} alt={picture.alt || picture.caption || ''} loading="lazy" />
          : <span className="services-card-none">{item.title}</span>}
      </div>
      <div className="services-card-body">
        <h3><span className="services-card-icon">{ICONS.star}</span>{item.title}</h3>
        {item.description && <p className="site-clamp">{item.description}</p>}
        {item.price && <p className="services-card-price">{item.price}</p>}
        <ViewDetails item={item} className="services-more" aria-label={`Learn more about ${item.title}`}>Learn More{ICONS.arrow}</ViewDetails>
      </div>
    </li>
  )
}

export default function Services({ title, hero, items = [], menus = [], pending = '', children }) {
  const [filter, setFilter] = useState('all')
  const picture = hero?.background_image
  const written = hero && (hero.subtitle || hero.description || hero.body)
  const heading = hero?.title || (title.toLowerCase() === 'services' ? 'Our Services' : title)

  const built = servicesOf(menus)
  const shown = built.filter((s) => filter === 'all' || s.categories.includes(filter))
  const published = filter === 'all' || filter === 'other' ? items : []
  const count = shown.length + published.length

  return (
    <div className="about services">
      <section className="about-hero services-hero">
        {picture
          ? <Picture image={picture} className="about-hero-art" eager />
          : <img className="about-hero-art" src={villa} alt="" width="1920" height="1280" decoding="async" fetchpriority="high" />}
        <div className="about-hero-text">
          <Heading text={heading} pending={pending} />
          <div className={pending || undefined}>
            {written ? (
              <>
                {hero.subtitle && <p className="about-sub">{hero.subtitle}</p>}
                <Paragraphs text={hero.description} className="about-lead" />
                <RichText text={hero.body} />
                <Facts block={hero} />
                <Gallery images={hero.images} />
              </>
            ) : <p className="about-lead">{INTRO}</p>}
          </div>
          <span className="services-rule" aria-hidden="true" />
          {hero?.button_url && <div className="about-actions"><BlockButton block={hero} className="about-btn about-btn-ghost" /></div>}
        </div>
      </section>

      <section className="services-section" aria-label="Our services">
        <div className="services-filters" role="group" aria-label="Service categories">
          {FILTERS.map((f) => (
            <button key={f.id} type="button" className="services-filter" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>
              {ICONS[f.icon]}{f.label}
            </button>
          ))}
        </div>
        <p className="services-status" role="status">
          {count === 1 ? 'Showing 1 service' : `Showing ${count} services`}
        </p>
        <ul className="services-grid">
          {shown.map((s) => <ServiceCard key={s.id} service={s} />)}
          {published.map((item) => <PublishedCard key={item.content_id} item={item} />)}
        </ul>
      </section>

      {children}
    </div>
  )
}
