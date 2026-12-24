import { Link } from '../../router.jsx'
import dehradun from '../../assets/dest-dehradun.jpg'
import chandigarh from '../../assets/dest-chandigarh.jpg'
import shimla from '../../assets/dest-shimla.jpg'
import delhi from '../../assets/dest-delhi.jpg'
import hyderabad from '../../assets/dest-hyderabad.jpg'
import { Facts, Gallery, Paragraphs } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import { DESTINATIONS, SEEDED, Stays, organise, ownText, shownName } from './Locations.jsx'
import RichText from './RichText.jsx'

// The page of one destination (Dehradun, Chandigarh, Shimla, Delhi or Hyderabad): a picture header
// with the place's name and introduction, the way to book or ask for a quote, the other
// destinations, the properties published for the place, what there is to see, what we offer, and
// what the place is known for.
//
// The properties are the Location section's listings that name this place (see Locations.jsx); with
// none published, the page says so and offers the other destinations and the booking and quote
// forms, never made-up cards. The heading and introduction come from the page's own published
// "Page heading" block, then from the destination's listing, then from `fallback`. Anything else
// published for the page goes below, in `children`.

const PICTURES = {
  dehradun: { src: dehradun, position: '50% 45%', alt: 'Green hills and clouds over the Doon Valley' },
  chandigarh: { src: chandigarh, position: '50% 62%', alt: 'Pedal boats on Sukhna Lake in the evening light' },
  shimla: { src: shimla, position: '50% 45%', alt: 'Shimla\u2019s hillside houses and pine forest under snow' },
  delhi: { src: delhi, position: '50% 55%', alt: 'Humayun\u2019s Tomb among palm trees and a green lawn' },
  hyderabad: { src: hyderabad, position: '50% 38%', alt: 'The Charminar against a blue sky' },
}

// What to see and what is close by: well-known places, no times, prices or distances.
const PLACES = {
  dehradun: {
    see: ['Robber\u2019s Cave (Guchhu Pani)', 'Sahastradhara', 'Forest Research Institute', 'Mindrolling Monastery', 'Tapkeshwar Temple', 'Clock Tower (Ghanta Ghar)'],
    near: ['Mussoorie', 'Rishikesh', 'Haridwar', 'Rajaji National Park'],
    known: [
      { icon: 'eye', title: 'Scenic Beauty', text: 'Green hills, forests and Himalayan views around the Doon Valley.' },
      { icon: 'bed', title: 'Premium Stays', text: 'Comfortable rooms and homestays that you can book through us.' },
      { icon: 'map', title: 'Gateway to the Hills', text: 'Mussoorie and Rishikesh are the usual next stops from Dehradun.' },
    ],
  },
  chandigarh: {
    see: ['Rock Garden', 'Sukhna Lake', 'Zakir Hussain Rose Garden', 'Capitol Complex', 'Open Hand Monument', 'Sector 17 Plaza'],
    near: ['Panchkula', 'Mohali', 'Pinjore Gardens', 'Kasauli'],
    known: [
      { icon: 'briefcase', title: 'Modern City', text: 'A planned city of wide roads and well-ordered sectors.' },
      { icon: 'sparkle', title: 'Green Spaces', text: 'Gardens, parks and the walk around Sukhna Lake.' },
      { icon: 'landmark', title: 'Le Corbusier\u2019s City', text: 'Architecture by Le Corbusier, including the Capitol Complex.' },
    ],
  },
  shimla: {
    see: ['The Ridge', 'Mall Road', 'Jakhu Temple', 'Christ Church', 'Viceregal Lodge', 'Scandal Point'],
    near: ['Kufri', 'Mashobra', 'Naldehra', 'Chail'],
    known: [
      { icon: 'map', title: 'Hill Station', text: 'Colonial-era buildings and mountain views in the Himalayan foothills.' },
      { icon: 'snow', title: 'Cool Weather', text: 'Cool, fresh air to escape the plains, and snow in winter.' },
      { icon: 'landmark', title: 'Mall Road and the Ridge', text: 'Walks, cafes and shops along the town\u2019s best-known promenade.' },
    ],
  },
  delhi: {
    see: ['India Gate', 'Red Fort', 'Qutub Minar', 'Humayun\u2019s Tomb', 'Lotus Temple', 'Chandni Chowk'],
    near: ['Gurugram', 'Noida', 'Faridabad', 'Agra'],
    known: [
      { icon: 'diamond', title: 'Heritage', text: 'Historic monuments and the lanes of the old city.' },
      { icon: 'briefcase', title: 'Shopping', text: 'From the bazaars of Chandni Chowk to modern malls.' },
      { icon: 'plane', title: 'Gateway to North India', text: 'The main arrival point for travel across north India.' },
    ],
  },
  hyderabad: {
    see: ['Charminar', 'Golconda Fort', 'Hussain Sagar Lake', 'Chowmahalla Palace', 'Salar Jung Museum', 'Ramoji Film City'],
    near: ['Secunderabad', 'Osman Sagar (Gandipet)', 'Warangal', 'Nagarjuna Sagar'],
    known: [
      { icon: 'utensils', title: 'Food Culture', text: 'Known for its biryani, Irani chai and the pearl markets.' },
      { icon: 'globe', title: 'IT Hub', text: 'Home to HITEC City, one of India\u2019s main technology districts.' },
      { icon: 'landmark', title: 'Old and New', text: 'The Charminar and the old city beside the modern business districts.' },
    ],
  },
}

// What we offer, as on the Services page.
const OFFERS = [
  { icon: 'home', title: 'Premium Accommodation', text: 'Well-furnished, spacious villas and homestays.' },
  { icon: 'utensils', title: 'Food Services', text: 'Delicious and hygienic food during your stay.' },
  { icon: 'plane', title: 'Airport Transfer', text: 'Hassle-free pick-up and drop services.' },
  { icon: 'car', title: 'Car Rental', text: 'Local and outstation travel in comfort.' },
  { icon: 'map', title: 'Tour Packages', text: 'Curated trips to the places around you.' },
  { icon: 'support', title: '24/7 Support', text: 'Our team is here to assist you through your stay.' },
]

const enquiry = (page, query) => `${page}?${new URLSearchParams(query)}`

export default function Destination({ menu, hero, entry, items = [], menus = [], fallback = '', pending = '', children }) {
  const route = menu.menu_url
  const found = DESTINATIONS.find((d) => d.route === `/${route.replace(/^\/+/, '').toLowerCase()}`) ?? DESTINATIONS.find((d) => d.name.toLowerCase() === menu.menu_name.trim().toLowerCase())
  const { routes, known, byDestination, attractions } = organise(items, menus)
  const stays = byDestination[found.id]
  const sights = attractions[found.id]
  const name = found.name
  const title = shownName(entry ?? known[found.id], found) // the name the administrator gave it
  const picture = PICTURES[found.id]
  const own = hero?.background_image ?? entry?.images?.[0] ?? entry?.background_image
  // the text written for the page itself, else what was written in the destination's listing, else what the site was set up with
  const edited = hero?.description && hero.description.trim() !== SEEDED[found.route] ? hero.description : ''
  const intro = edited || ownText(entry ?? known[found.id], found) || hero?.description || (entry ?? known[found.id])?.description || fallback
  const info = PLACES[found.id]

  return (
    <div className="about locations dest">
      <section className="dest-hero" aria-label={`${name} introduction`}>
        {own
          ? <img className="dest-hero-art" src={own.url} alt={own.alt || own.caption || ''} width="1600" height="900" decoding="async" fetchpriority="high" />
          : <img className="dest-hero-art" src={picture.src} alt={picture.alt} width="1600" height="900" decoding="async" fetchpriority="high" style={{ objectPosition: picture.position }} />}
        <div className="dest-hero-shade" aria-hidden="true" />
        <div className="dest-hero-text">
          <p className="dest-kicker">{ICONS.pin}Destination</p>
          <h1 className={pending || undefined}>{hero?.title || title}</h1>
          <div className={`dest-lead ${pending}`.trim()}>
            {hero?.subtitle && <p className="dest-sub">{hero.subtitle}</p>}
            <Paragraphs text={intro} />
            {hero && <RichText text={hero.body} />}
            {hero && <Facts block={hero} />}
            {hero && <Gallery images={hero.images} />}
          </div>
          <ul className="dest-tags">
            {found.tags.map((t) => <li key={t}>{t}</li>)}
          </ul>
          <div className="dest-actions">
            <Link to={enquiry('/book-now', { destination: name })} className="dest-btn dest-btn-light">
              {ICONS.calendar}Book a stay in {name}
            </Link>
            <Link to={enquiry('/request-a-quote', { destination: name })} className="dest-btn dest-btn-line">
              {ICONS.chat}Request a quote
            </Link>
          </div>
        </div>
      </section>

      <nav className="dest-nav" aria-label="All destinations">
        {DESTINATIONS.map((d) => (
          <Link key={d.id} to={routes[d.id]} className="dest-chip" aria-current={d.id === found.id ? 'page' : undefined}>
            {ICONS.pin}{shownName(known[d.id], d)}
          </Link>
        ))}
      </nav>

      <section className="services-section dest-section" aria-labelledby="dest-stays-title">
        <h2 id="dest-stays-title" className="loc-properties-title">Featured homestays in <span className="about-accent">{name}</span></h2>
        {stays.length > 0
          ? <Stays label={name} items={stays} place={name} />
          : (
            <div className="dest-empty">
              <div className="dest-empty-art">
                <img src={own?.url ?? picture.src} alt="" loading="lazy" width="900" height="600" style={own ? undefined : { objectPosition: picture.position }} />
              </div>
              <div className="dest-empty-body">
                <span className="loc-empty-icon">{ICONS.home}</span>
                <h3>No properties available in this destination yet.</h3>
                <p>New places to stay in {name} are on the way. Tell us your dates and how many are travelling, and we will suggest options.</p>
                <div className="loc-stay-actions">
                  <Link to="/location" className="loc-btn loc-btn-ghost">{ICONS.map}Explore other destinations</Link>
                  <Link to={enquiry('/book-now', { destination: name })} className="loc-btn loc-btn-fill">Book a Stay</Link>
                  <Link to={enquiry('/request-a-quote', { destination: name })} className="loc-btn loc-btn-fill">Request a Quote</Link>
                </div>
              </div>
            </div>
          )}
      </section>

      <section className="services-section dest-section" aria-labelledby="dest-see-title">
        <h2 id="dest-see-title" className="loc-properties-title">Popular attractions <span className="about-accent">and nearby places</span></h2>
        {sights.length > 0 && <Stays label={`${name} places to visit`} items={sights} place={name} />}
        <div className="dest-two">
          <div className="dest-card">
            <h3><span className="dest-card-icon">{ICONS.landmark}</span>Popular attractions</h3>
            <ul className="dest-list">{info.see.map((p) => <li key={p}>{ICONS.pin}{p}</li>)}</ul>
          </div>
          <div className="dest-card">
            <h3><span className="dest-card-icon">{ICONS.map}</span>Nearby places</h3>
            <ul className="dest-list">{info.near.map((p) => <li key={p}>{ICONS.pin}{p}</li>)}</ul>
          </div>
        </div>
      </section>

      <section className="services-section dest-section" aria-labelledby="dest-offers-title">
        <h2 id="dest-offers-title" className="loc-properties-title">Facilities <span className="about-accent">and services</span></h2>
        <ul className="dest-offers">
          {OFFERS.map((o) => (
            <li key={o.title}>
              <span className="dest-card-icon">{ICONS[o.icon]}</span>
              <div><h3>{o.title}</h3><p>{o.text}</p></div>
            </li>
          ))}
        </ul>
      </section>

      <section className="services-section dest-section" aria-labelledby="dest-known-title">
        <h2 id="dest-known-title" className="loc-properties-title">{name} <span className="about-accent">highlights</span></h2>
        <ul className="dest-known">
          {info.known.map((k) => (
            <li key={k.title}>
              <span className="dest-known-icon">{ICONS[k.icon]}</span>
              <h3>{k.title}</h3>
              <p>{k.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {children}
    </div>
  )
}
