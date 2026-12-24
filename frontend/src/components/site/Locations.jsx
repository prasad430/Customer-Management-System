import { useState } from 'react'
import { Link } from '../../router.jsx'
import { routeOf } from '../../menuRoles.js'
import { normalizeRoute } from '../../siteRoutes.js'
import hero from '../../assets/loc-hero.jpg'
import dehradun from '../../assets/loc-dehradun.jpg'
import chandigarh from '../../assets/loc-chandigarh.jpg'
import shimla from '../../assets/loc-shimla.jpg'
import delhi from '../../assets/loc-delhi.jpg'
import hyderabad from '../../assets/loc-hyderabad.jpg'
import { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import { ViewDetails } from './ListingGrid.jsx'
import RichText from './RichText.jsx'

// The Location page: a picture header, one button and one card for each destination we serve, the
// properties of the chosen destination, and what travelling with us offers.
//
// The properties are the listings published in Content Management (the Location section): the
// picture, name, address, description, facilities (the listing's details) and price are exactly
// what was entered there, and nothing else is shown. A listing belongs to the destination its
// address names (then its name, then its description). A destination with no property gets a plain
// message instead of made-up cards. A listing that names none of the five is shown below, so it is
// never lost. The destinations' own listings (the ones whose address is the destination's page)
// are the destinations, not properties: their picture, when they have one, is the card's picture.
// The heading and introduction come from the page's published "Page heading" block when it has
// text; the built-in sentence is shown otherwise. Anything else published for this page goes below,
// in `children`.

const INTRO = 'Explore our premium destinations across India for a memorable stay.'
// the sentence an older version saved as the page's introduction: shown as if nothing was written
const OLD_DEFAULT = /^choose where to go next\.?$/i
const PER_PAGE = 6

export const DESTINATIONS = [
  {
    id: 'dehradun', name: 'Dehradun', route: '/dehradun', image: dehradun, position: '50% 50%',
    alt: 'Green hills of the Doon Valley with clouds drifting between the ridges',
    text: 'Nature, peace and comfort in the Doon Valley.', tags: ['Scenic Beauty', 'Premium Stays'],
  },
  {
    id: 'chandigarh', name: 'Chandigarh', route: '/chandigarh', image: chandigarh, position: '50% 24%',
    alt: 'The Open Hand monument against a blue sky',
    text: 'Modern city with serene surroundings.', tags: ['Modern City', 'Green Spaces'],
  },
  {
    id: 'shimla', name: 'Shimla', route: '/shimla', image: shimla, position: '50% 50%',
    alt: 'Snow-covered hillside town and pine forest under a clear sky',
    text: 'A charming hill station for your perfect getaway.', tags: ['Hill Station', 'Cool Weather'],
  },
  {
    id: 'delhi', name: 'Delhi', route: '/delhi', image: delhi, position: '50% 38%',
    alt: 'India Gate, the sandstone war memorial arch',
    text: 'Experience history, culture and modernity.', tags: ['Heritage', 'Shopping'],
  },
  {
    id: 'hyderabad', name: 'Hyderabad', route: '/hyderabad', image: hyderabad, position: '50% 40%',
    alt: 'The four minarets of the Charminar against a blue sky',
    text: 'A perfect blend of tradition and technology.', tags: ['Food Culture', 'IT Hub'],
  },
]

const TAG_ICONS = {
  'Scenic Beauty': 'eye', 'Premium Stays': 'bed', 'Modern City': 'briefcase', 'Green Spaces': 'sparkle',
  'Hill Station': 'map', 'Cool Weather': 'snow', Heritage: 'diamond', Shopping: 'briefcase',
  'Food Culture': 'utensils', 'IT Hub': 'globe',
}

const PERKS = [
  { icon: 'plane', title: 'Easy Travel', text: 'Reach your destination easily' },
  { icon: 'shield', title: 'Safe & Secure', text: 'Your safety is our priority' },
  { icon: 'support', title: '24/7 Support', text: 'We are always here' },
  { icon: 'globe', title: 'Explore India', text: 'Discover new places' },
]

const enquiry = (page, query) => `${page}?${new URLSearchParams(query)}`
const wordOf = (name) => new RegExp(`\\b${name}\\b`, 'i')

// The destination a property is in: the one its address names, otherwise its name, otherwise its
// description. null when it names none of them.
export function destinationOf(item) {
  // the city chosen in Content Management is the answer, even when it is none of the five
  const chosen = item.attributes?.city?.trim().toLowerCase()
  if (chosen) return DESTINATIONS.find((d) => d.name.toLowerCase() === chosen)?.id ?? null
  const places = [item.attributes?.address, item.title, `${item.subtitle ?? ''} ${item.description ?? ''}`]
  for (const place of places) {
    if (!place) continue
    const found = DESTINATIONS.find((d) => wordOf(d.name).test(place))
    if (found) return found.id
  }
  return null
}

// The listing that stands for a destination itself: the same name, and the destination's page as address.
export const stands = (item, d, routes) => Boolean(item.url?.startsWith('/')) && routes[d.id] === normalizeRoute(item.url)

// The introduction the site was set up with for each destination (and the entry that was created
// with it): a card shows the entry's own text only once the administrator has written another.
export const SEEDED = {
  '/dehradun': 'Dehradun, the capital of Uttarakhand, sits in the Doon Valley at the foothills of the Himalayas and is the usual gateway to Mussoorie and Rishikesh.',
  '/chandigarh': 'Chandigarh, a planned city and the shared capital of Punjab and Haryana, is known for its wide green sectors and the architecture of Le Corbusier.',
  '/shimla': 'Shimla, the capital of Himachal Pradesh, is a hill station in the Himalayan foothills, known for its colonial-era buildings and mountain views.',
  '/delhi': "Delhi, India's capital, combines historic monuments with a busy modern city and is the main arrival point for travel across north India.",
  '/hyderabad': 'Hyderabad, the capital of Telangana, is known for the Charminar, its pearls and its biryani.',
}
// What the administrator wrote for a destination's entry: its name and text, when they are not the defaults.
export const ownText = (entry, d) => (entry?.description && entry.description.trim() !== SEEDED[d.route] ? entry.description.trim() : '')
export const shownName = (entry, d) => entry?.title?.trim() || d.name

// "Our Locations" -> Our <span>Locations</span>: the last word carries the accent colour.
function Heading({ text, pending }) {
  const words = String(text).trim().split(/\s+/)
  const last = words.pop()
  return (
    <h1 className={pending || undefined}>
      {words.length > 0 && `${words.join(' ')} `}<span className="about-accent">{last}</span>
    </h1>
  )
}

function Stay({ item, place }) {
  const picture = item.images[0] ?? item.background_image
  const address = item.attributes?.address
  const facilities = (item.details ?? []).slice(0, 4)
  const availability = item.attributes?.availability
  return (
    <li className="site-card loc-stay" data-content={item.content_id}>
      <div className="loc-stay-media">
        {picture
          ? <img src={picture.url} alt={picture.alt || picture.caption || ''} loading="lazy" />
          : <span className="loc-stay-none">{item.title}</span>}
      </div>
      <div className="loc-stay-body">
        <h3>{item.title}</h3>
        <p className="loc-stay-place">{ICONS.pin}<span>{address || place}</span></p>
        {item.description && <p className="loc-stay-text site-clamp">{item.description}</p>}
        {facilities.length > 0 && (
          <ul className="loc-stay-facilities" aria-label={`Facilities at ${item.title}`}>
            {facilities.map((f, i) => <li key={i}>{f}</li>)}
          </ul>
        )}
        {(item.price || availability === 'available' || availability === 'unavailable') && (
          <p className="loc-stay-meta">
            {item.price && <strong className="loc-stay-price">{item.price}</strong>}
            {availability === 'available' && <span className="loc-stay-avail">Available</span>}
            {availability === 'unavailable' && <span className="site-unavailable">Currently unavailable</span>}
          </p>
        )}
        <div className="loc-stay-actions">
          <ViewDetails item={item} className="loc-btn loc-btn-ghost" aria-label={`View details of ${item.title}`}>View Details</ViewDetails>
          {item.attributes?.kind !== 'attraction' && (
            <Link to={enquiry('/book-now', { destination: item.title })} className="loc-btn loc-btn-fill" aria-label={`Book ${item.title}`}>Book Now</Link>
          )}
        </div>
      </div>
    </li>
  )
}

// A set of properties as cards, a few at a time.
export function Stays({ label, items, place }) {
  const [shown, setShown] = useState(PER_PAGE)
  return (
    <section className="loc-stays-list" aria-label={`${label} listings`}>
      <ul className="loc-stays">
        {items.slice(0, shown).map((item) => <Stay key={item.content_id} item={item} place={place} />)}
      </ul>
      {items.length > shown && (
        <p className="loc-more">
          <button type="button" className="loc-btn loc-btn-fill" onClick={() => setShown((n) => n + PER_PAGE)}>
            Show more ({items.length - shown})
          </button>
        </p>
      )}
    </section>
  )
}

// Where each destination's page is (its menu when there is one), the listing that stands for each
// destination, and the properties: by destination, and those that name none of the five.
export function organise(items, menus) {
  const routes = Object.fromEntries(DESTINATIONS.map((d) => {
    const menu = menus.find((m) => m.parent_menu_id && m.menu_name.trim().toLowerCase() === d.name.toLowerCase())
      ?? menus.find((m) => routeOf(m) === d.route)
    return [d.id, menu ? routeOf(menu) ?? d.route : d.route]
  }))
  const known = Object.fromEntries(DESTINATIONS.map((d) => [d.id, items.find((i) => stands(i, d, routes))]))
  const listed = items.filter((i) => !Object.values(known).includes(i))
  // places to visit are shown on their city's page; places to stay on that and on the Location page
  const properties = listed.filter((i) => i.attributes?.kind !== 'attraction')
  const sights = listed.filter((i) => i.attributes?.kind === 'attraction')
  const byDestination = Object.fromEntries(DESTINATIONS.map((d) => [d.id, properties.filter((i) => destinationOf(i) === d.id)]))
  const attractions = Object.fromEntries(DESTINATIONS.map((d) => [d.id, sights.filter((i) => destinationOf(i) === d.id)]))
  const others = properties.filter((i) => !destinationOf(i))
  return { routes, known, byDestination, attractions, others }
}

export default function Locations({ title, hero: block, items = [], menus = [], search = '', pending = '', children }) {
  const asked = new URLSearchParams(search).get('destination')?.toLowerCase()
  const [chosen, setChosen] = useState(DESTINATIONS.find((d) => d.id === asked || d.name.toLowerCase() === asked)?.id ?? null)
  const picture = block?.background_image
  const written = block && (block.subtitle || block.body || (block.description && !OLD_DEFAULT.test(block.description.trim())))
  const heading = block?.title || (title.toLowerCase() === 'location' ? 'Our Locations' : title)

  const { routes, known, byDestination, others } = organise(items, menus)

  // until one is chosen, the first destination that has properties (so a new property is seen at once)
  const selected = chosen ?? DESTINATIONS.find((d) => byDestination[d.id].length > 0)?.id ?? DESTINATIONS[0].id
  const current = DESTINATIONS.find((d) => d.id === selected)
  const stays = byDestination[selected]

  return (
    <div className="about locations">
      <section className="about-hero loc-hero">
        {picture
          ? <Picture image={picture} className="about-hero-art" eager />
          : <img className="about-hero-art" src={hero} alt="" width="1600" height="1067" decoding="async" fetchpriority="high" />}
        <div className="about-hero-text">
          <Heading text={heading} pending={pending} />
          <div className={pending || undefined}>
            {written ? (
              <>
                {block.subtitle && <p className="about-sub">{block.subtitle}</p>}
                <Paragraphs text={block.description && !OLD_DEFAULT.test(block.description.trim()) ? block.description : ''} className="about-lead" />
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

      <section className="services-section loc-section" aria-label="Our destinations">
        <div className="services-filters" role="group" aria-label="Destinations">
          {DESTINATIONS.map((d) => (
            <button key={d.id} type="button" className="services-filter" aria-pressed={selected === d.id} onClick={() => setChosen(d.id)}>
              {ICONS.pin}{d.name}
            </button>
          ))}
        </div>
        <p className="services-status" role="status">
          {stays.length === 1 ? `Showing 1 property in ${current.name}` : `Showing ${stays.length} properties in ${current.name}`}
        </p>

        <ul className="loc-cards">
          {DESTINATIONS.map((d) => {
            const photo = known[d.id]?.images[0] ?? known[d.id]?.background_image
            const name = shownName(known[d.id], d)
            return (
              <li key={d.id} className="loc-card" data-destination={d.id} data-selected={selected === d.id || undefined}>
                <div className="loc-card-media">
                  <span className="loc-pill" aria-hidden="true">{ICONS.pin}{name}</span>
                  {photo
                    ? <img src={photo.url} alt={photo.alt || photo.caption || name} loading="lazy" />
                    : <img src={d.image} alt={d.alt} loading="lazy" width="900" height="700" style={{ objectPosition: d.position }} />}
                </div>
                <div className="loc-card-body">
                  <h2><span className="loc-landmark">{ICONS.landmark}</span>{name}</h2>
                  <p className="site-clamp">{ownText(known[d.id], d) || d.text}</p>
                  <ul className="loc-tags">
                    {d.tags.map((t) => <li key={t}>{ICONS[TAG_ICONS[t]]}{t}</li>)}
                  </ul>
                  <Link to={routes[d.id]} className="loc-btn loc-btn-fill loc-explore" aria-label={`Explore more of ${d.name}`}>
                    Explore More{ICONS.arrow}
                  </Link>
                </div>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="services-section loc-properties" aria-labelledby="loc-properties-title">
        <h2 id="loc-properties-title" className="loc-properties-title">
          Homestays in <span className="about-accent">{current.name}</span>
        </h2>
        {stays.length > 0
          ? <Stays key={selected} label={current.name} items={stays} place={current.name} />
          : (
            <div className="loc-empty">
              <span className="loc-empty-icon">{ICONS.home}</span>
              <h3>No homestays are listed in {current.name} yet</h3>
              <p>We are adding more places to stay. Tell us your dates and how many are travelling, and we will suggest options.</p>
              <div className="loc-stay-actions">
                <Link to={enquiry('/book-now', { destination: current.name })} className="loc-btn loc-btn-fill">Book a stay in {current.name}</Link>
                <Link to={enquiry('/request-a-quote', { destination: current.name })} className="loc-btn loc-btn-ghost">Request a quote</Link>
              </div>
            </div>
          )}
      </section>

      {others.length > 0 && (
        <section className="services-section loc-properties" aria-labelledby="loc-others-title">
          <h2 id="loc-others-title" className="loc-properties-title">More <span className="about-accent">places to stay</span></h2>
          <Stays label="More places" items={others} place="India" />
        </section>
      )}

      <section className="tour-perks loc-perks" aria-label="Why travel with us">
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
