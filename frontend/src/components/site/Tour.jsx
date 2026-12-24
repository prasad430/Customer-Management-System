import { Link } from '../../router.jsx'
import beach from '../../assets/tour-hero.jpg'
import maldives from '../../assets/tour-maldives.jpg'
import paris from '../../assets/tour-paris.jpg'
import swiss from '../../assets/tour-swiss.jpg'
import dubai from '../../assets/tour-dubai.jpg'
import { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import ListingGrid from './ListingGrid.jsx'
import RichText from './RichText.jsx'

// The Tour page: a travel picture header, the tour packages, and what travelling with us offers.
// The packages are the tour packages published in Content Management (name, picture, price,
// destination, duration). Until one is published, four popular destinations are suggested instead:
// each leads to a quote request for that place, and none shows a price or a rating, because there
// are none to show. The heading and introduction come from the page's published "Page heading"
// block when it has text; the built-in sentence is shown otherwise. Anything else published for
// this page goes below, in `children`.

const INTRO = 'Planning a trip and want it organised for you? Tell us where you would like to go, for how long and with how many people, and we will suggest a tour and its price.'

const DESTINATIONS = [
  { name: 'Maldives Getaway', tagline: 'Sun, Sand & Serenity', place: 'Maldives', image: maldives },
  { name: 'Paris Adventure', tagline: 'Romance in the City of Lights', place: 'Paris', image: paris },
  { name: 'Switzerland Tour', tagline: 'Discover Alpine Beauty', place: 'Switzerland', image: swiss },
  { name: 'Dubai Excursion', tagline: 'Luxury & Adventure', place: 'Dubai', image: dubai },
]

const PERKS = [
  { icon: 'plane', title: 'Best Travel Deals', text: 'Save more on your journey' },
  { icon: 'shield', title: 'Trusted Service', text: 'Travel with confidence' },
  { icon: 'support', title: '24/7 Support', text: 'Always here for you' },
  { icon: 'globe', title: 'Worldwide Destinations', text: 'Explore the world' },
]

const quoteFor = (place) => `/request-a-quote?${new URLSearchParams({ service: 'tour', about: place })}`

function DestinationCard({ d }) {
  return (
    <li className="site-card tour-card">
      <div className="tour-card-media"><img src={d.image} alt={`${d.place}`} loading="lazy" width="720" height="480" /></div>
      <div className="site-card-text">
        <h3><span className="tour-pin">{ICONS.pin}</span>{d.name}</h3>
        <p className="tour-tagline">{d.tagline}</p>
        <Link to={quoteFor(d.place)} className="tour-more" aria-label={`Request a quote for ${d.name}`}>Get a quote{ICONS.arrow}</Link>
      </div>
    </li>
  )
}

export default function Tour({ title, hero, pending = '', ready = true, items = [], children }) {
  const picture = hero?.background_image
  const written = hero && (hero.subtitle || hero.description || hero.body)
  return (
    <div className="about tour">
      <section className="tour-hero">
        <div className="tour-hero-media">
          {picture
            ? <Picture image={picture} className="tour-hero-art" eager />
            : <img className="tour-hero-art" src={beach} alt="" width="1800" height="1201" decoding="async" fetchpriority="high" />}
          <div className="tour-polaroids" aria-hidden="true">
            <img className="tour-polaroid tour-polaroid-1" src={maldives} alt="" width="720" height="480" />
            <img className="tour-polaroid tour-polaroid-2" src={swiss} alt="" width="720" height="540" />
            <img className="tour-polaroid tour-polaroid-3" src={paris} alt="" width="720" height="540" />
          </div>
        </div>
        <div className="tour-hero-text">
          <div className="tour-title">
            <h1 className={pending || undefined}>{hero?.title || title}</h1>
            <svg className="tour-trail" viewBox="0 0 170 70" aria-hidden="true" focusable="false">
              <path d="M4 14C30 62 120 70 152 26" fill="none" stroke="#5b21b6" strokeWidth="1.6" strokeDasharray="5 5" strokeLinecap="round" />
              <path d="m166 14-22 4 5 14 5 3 4-6 8-15z" fill="#6d28d9" />
              <path d="M144 18 154 10l6 6z" fill="#4c1d95" />
            </svg>
          </div>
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
          <div className="about-actions">
            <Link to="/request-a-quote?service=tour" className="about-btn about-btn-fill">{ICONS.briefcase}Request a tour quote</Link>
            <Link to="/book-now" className="about-btn tour-btn-dark">{ICONS.calendar}Book a stay</Link>
            {hero?.button_url && <BlockButton block={hero} className="about-btn about-btn-ghost" />}
          </div>
        </div>
      </section>

      <section className="tour-packages" aria-labelledby="tour-packages-title">
        <h2 id="tour-packages-title" className="tour-heading"><span>Our <span className="about-accent">Tour</span> Packages</span></h2>
        <p className="tour-heading-sub">Explore amazing destinations with our specially curated tour packages</p>
        {items.length > 0 && <ListingGrid items={items} label={title} variant="tour" />}
        {items.length === 0 && ready && (
          <ul className="site-cards tour-cards" aria-label="Popular destinations">
            {DESTINATIONS.map((d) => <DestinationCard key={d.name} d={d} />)}
          </ul>
        )}
        {items.length === 0 && !ready && <div className="tour-cards-pending" aria-hidden="true" />}
      </section>

      <section className="tour-perks" aria-label="Why travel with us">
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
