import { useEffect, useState } from 'react'
import * as api from '../../api.js'
import { getSession, useSession } from '../../auth.js'
import { Link } from '../../router.jsx'
import { normalizeRoute } from '../../siteRoutes.js'
import About from './About.jsx'
import Cars, { categoryOfMenu } from './Cars.jsx'
import Tour from './Tour.jsx'
import Services from './Services.jsx'
import Locations, { SEEDED, Stays } from './Locations.jsx'
import Destination from './Destination.jsx'
import BlockList, { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import EnquiryForm from './EnquiryForm.jsx'
import Hero from './Hero.jsx'
import { groupOf, isListing } from '../../sections.js'
import ListingGrid from './ListingGrid.jsx'
import ForgotPasswordForm from './ForgotPasswordForm.jsx'
import RegisterForm from './RegisterForm.jsx'
import RichText from './RichText.jsx'
import { MenuLink } from './SiteHeader.jsx'

// Every managed page takes `content`: { blocks, ready, pageKey }. A published "Page heading" block
// supplies the heading and introduction; the text written below is shown only while there is none.
// A short, factual line for the places the site serves. Any other destination a menu points to
// gets the general text instead.
const PLACES = SEEDED

const NO_CONTENT = { blocks: [], ready: true, pageKey: '' }
const enquiryAddress = (page, query) => `${page}?${new URLSearchParams(query)}`

// The blocks of this page, split into its heading block, the rest, and the section's listings
// (shown on its main page).
function partsOf({ blocks, pageKey }) {
  const here = blocks.filter((b) => b.page_key === pageKey && !isListing(b))
  const hero = here.find((b) => b.section_type === 'hero')
  return { hero, rest: here.filter((b) => b !== hero), items: pageKey ? [] : blocks.filter(isListing) }
}

// A page: heading, introduction (from the heading block, or `fallback`), the page's own parts
// (`children`), then the other blocks.
function PageShell({ title, content = NO_CONTENT, fallback = null, lead = '', children }) {
  const { hero, rest, items } = partsOf(content)
  const pending = content.ready ? '' : 'site-pending'
  return (
    <section className={rest.length || items.length ? 'site-page has-blocks' : 'site-page'}>
      {hero?.background_image && <Picture image={hero.background_image} className="site-page-cover" eager />}
      <h1 className={pending || undefined}>{hero?.title || title}</h1>
      <div className={pending || undefined}>
        {hero ? (
          <>
            {hero.subtitle && <p className="site-page-sub">{hero.subtitle}</p>}
            <Paragraphs text={hero.description} className={lead || undefined} />
            <RichText text={hero.body} />
            <Facts block={hero} />
            <Gallery images={hero.images} />
            {hero.button_url && <div className="site-page-actions site-hero-button"><BlockButton block={hero} /></div>}
          </>
        ) : fallback}
      </div>
      {children}
      {items.length > 0 && <ListingGrid items={items} label={title} />}
      <BlockList blocks={rest} />
    </section>
  )
}

function Actions({ children }) {
  return <div className="site-page-actions">{children}</div>
}

export function HomePage({ menus, content }) {
  return <Hero menus={menus} content={content} />
}

export function AboutPage({ title, content }) {
  const { hero, rest, items } = partsOf(content)
  return (
    <About title={title} hero={hero} pending={content.ready ? '' : 'site-pending'}>
      {(rest.length > 0 || items.length > 0) && (
        <div className="site-page has-blocks about-more">
          {items.length > 0 && <ListingGrid items={items} label={title} />}
          <BlockList blocks={rest} />
        </div>
      )}
    </About>
  )
}

// The submenus of the menu that leads to this page: as cards with their pictures once any of them
// has one, otherwise as a simple list. One that has a listing card already is left out.
function SubmenuList({ label, submenus, content = NO_CONTENT }) {
  const listed = new Set(content.blocks.filter(isListing).map((i) => i.url.toLowerCase()))
  const unlisted = submenus.filter((menu) => !listed.has(menu.menu_url.toLowerCase()))
  if (!unlisted.length) return null
  const entries = unlisted.map((menu) => {
    const hero = content.blocks.find((b) => b.page_key === menu.menu_id && b.section_type === 'hero')
    return { menu, hero, image: hero?.background_image ?? hero?.images[0] }
  })
  const cards = entries.some((e) => e.image)
  return (
    <nav aria-label={label}>
      <ul className={cards ? 'site-cards site-submenu-cards' : 'site-choices'}>
        {entries.map(({ menu, hero, image }) => (
          <li key={menu.menu_id} className={cards ? 'site-card' : undefined}>
            {cards && image && <Picture image={image} className="site-card-picture" />}
            {cards
              ? (
                <div className="site-card-text">
                  <MenuLink menu={menu} path="" plain />
                  {hero?.description && <p className="site-card-summary">{hero.description}</p>}
                </div>
              )
              : <MenuLink menu={menu} path="" plain />}
          </li>
        ))}
      </ul>
    </nav>
  )
}

// The page of a menu that groups others, such as "Location".
export function SubmenuPage({ menu, submenus, content }) {
  return (
    <PageShell title={menu.menu_name} content={content} fallback={<p>Choose where to go next.</p>}>
      <SubmenuList label={menu.menu_name} submenus={submenus} content={content} />
    </PageShell>
  )
}

// One kind of car hire or tour: a submenu of Car or Tour.
// The Car page, or the page of one of the Car menus (`initial` is its category): the vehicles are the
// section's listings, the categories are the Car menu's submenus (`siblings`), and what else is
// published for the page, and any Car submenus that are none of the categories, follow.
function CarPage({ title, content, siblings, initial = 'rental', about = '' }) {
  const { hero, rest } = partsOf(content)
  const items = content.blocks.filter(isListing)
  const categories = new Set(siblings.filter(categoryOfMenu).map((m) => normalizeRoute(m.menu_url)))
  const others = siblings.filter((m) => !categoryOfMenu(m))
  const more = others.length > 0 || rest.length > 0
  return (
    <Cars title={title} hero={hero} items={items} initial={initial} about={about} exclude={categories}
      pending={content.ready ? '' : 'site-pending'}>
      {more && (
        <div className="site-page has-blocks about-more">
          {others.length > 0 && <SubmenuList label={title} submenus={others} content={content} />}
          <BlockList blocks={rest} />
        </div>
      )}
    </Cars>
  )
}

export function ServiceItemPage({ menu, kind, content, menus = [] }) {
  const car = kind === 'car'
  const category = car && categoryOfMenu(menu)
  if (category) {
    const siblings = menus.filter((m) => m.parent_menu_id === menu.parent_menu_id)
    return <CarPage title={menu.menu_name} content={content} siblings={siblings} initial={category} about={menu.menu_name} />
  }
  return (
    <PageShell title={menu.menu_name} content={content} fallback={(
      <p>
        {car
          ? `Interested in ${menu.menu_name}? Send us your route and dates, and we will reply with the options and the price.`
          : `Interested in ${menu.menu_name}? Tell us when, for how long and with how many people, and we will reply with the price.`}
      </p>
    )}>
      <Actions>
        <Link to={enquiryAddress('/request-a-quote', { service: kind, about: menu.menu_name })} className="site-link site-link-accent">
          {car ? 'Request a car quote' : 'Request a tour quote'}
        </Link>
        <Link to="/book-now" className="site-link site-link-primary">Book a stay</Link>
      </Actions>
    </PageShell>
  )
}

// The Tour page: its packages are the tour listings, and what is published for the page follows.
function TourPage({ title, submenus, content }) {
  const { hero, rest, items } = partsOf(content)
  const more = submenus.length > 0 || rest.length > 0
  return (
    <Tour title={title} hero={hero} items={items} ready={content.ready} pending={content.ready ? '' : 'site-pending'}>
      {more && (
        <div className="site-page has-blocks about-more">
          {submenus.length > 0 && <SubmenuList label={title} submenus={submenus} content={content} />}
          <BlockList blocks={rest} />
        </div>
      )}
    </Tour>
  )
}

export function ServicePage({ kind, title, submenus = [], content }) {
  return kind === 'car'
    ? <CarPage title={title} content={content} siblings={submenus} />
    : <TourPage title={title} submenus={submenus} content={content} />
}

// The Services page: its cards are the services we offer, then the services published for it, and
// what else is published (and any submenus of the Services menu) below.
export function ServicesPage({ title, submenus = [], menus = [], content }) {
  const { hero, rest, items } = partsOf(content)
  const more = submenus.length > 0 || rest.length > 0
  return (
    <Services title={title} hero={hero} items={items} menus={menus} pending={content.ready ? '' : 'site-pending'}>
      {more && (
        <div className="site-page has-blocks about-more">
          {submenus.length > 0 && <SubmenuList label={title} submenus={submenus} content={content} />}
          <BlockList blocks={rest} />
        </div>
      )}
    </Services>
  )
}

// The Location section's main page: every destination, and the properties published for each.
export function LocationsPage({ title, submenus = [], menus = [], search = '', content }) {
  const { hero, rest, items } = partsOf(content)
  // the destinations are drawn by the page itself: any other submenu follows, as does other content
  const named = new Set(['dehradun', 'chandigarh', 'shimla', 'delhi', 'hyderabad'])
  const others = submenus.filter((m) => !named.has(m.menu_name.trim().toLowerCase()))
  const more = others.length > 0 || rest.length > 0
  return (
    <Locations title={title} hero={hero} items={items} menus={menus} search={search} pending={content.ready ? '' : 'site-pending'}>
      {more && (
        <div className="site-page has-blocks about-more">
          {others.length > 0 && <SubmenuList label={title} submenus={others} content={content} />}
          <BlockList blocks={rest} />
        </div>
      )}
    </Locations>
  )
}

// The page of one of the five destinations: a picture header, the properties published for it, what
// to see, what we offer and what the place is known for. What else is published for the page follows.
export function DestinationLanding({ menu, content, menus = [], entry = null }) {
  const { hero, rest } = partsOf(content)
  const route = normalizeRoute(menu.menu_url)
  return (
    <Destination menu={menu} hero={hero} entry={entry} items={content.blocks.filter(isListing)} menus={menus}
      fallback={PLACES[route] ?? ''} pending={content.ready ? '' : 'site-pending'}>
      {rest.length > 0 && (
        <div className="site-page has-blocks about-more">
          <BlockList blocks={rest} />
        </div>
      )}
    </Destination>
  )
}

export function DestinationPage({ menu, content }) {
  const name = menu.menu_name
  const route = normalizeRoute(menu.menu_url)
  // a city of Content Management without a page of its own design (Bengaluru, Chennai, ...): what is published for it
  const here = content.blocks.filter((b) => isListing(b) && b.section_name === 'location' && groupOf('location', b) === name.trim())
  const stays = here.filter((b) => b.attributes?.kind !== 'attraction')
  const sights = here.filter((b) => b.attributes?.kind === 'attraction')
  return (
    <PageShell title={name} content={content}
      fallback={<p>{PLACES[route] ?? `Stays and trips around ${name}. Tell us your dates and how many are travelling, and we will suggest options.`}</p>}>
      <Actions>
        <Link to={enquiryAddress('/book-now', { destination: name })} className="site-link site-link-primary">
          Book a stay in {name}
        </Link>
        <Link to={enquiryAddress('/request-a-quote', { destination: name })} className="site-link site-link-accent">
          Request a quote
        </Link>
      </Actions>
      {stays.length > 0 && <Stays label={name} items={stays} place={name} />}
      {sights.length > 0 && <Stays label={`${name} places to visit`} items={sights} place={name} />}
    </PageShell>
  )
}

export function BookingPage({ title, search, content = NO_CONTENT }) {
  const destination = new URLSearchParams(search).get('destination') ?? ''
  const { hero } = partsOf(content)
  return (
    <PageShell title={title} content={content} lead="site-lead"
      fallback={<p className="site-lead">Tell us where and when. We will get back to you with availability and a price.</p>}>
      {/* with a button address, the button text belongs to that link; without one, to the form */}
      <EnquiryForm kind="booking" initial={{ destination }} submitLabel={hero?.button_url ? '' : hero?.button_text} preview={content.preview} />
    </PageShell>
  )
}

export function QuotePage({ title, search, content = NO_CONTENT }) {
  const query = new URLSearchParams(search)
  const service = ['stay', 'car', 'tour'].includes(query.get('service')) ? query.get('service') : ''
  const about = (query.get('about') ?? '').slice(0, 60) // which car service or tour was chosen
  const { hero } = partsOf(content)
  return (
    <PageShell title={title} content={content} lead="site-lead"
      fallback={<p className="site-lead">Tell us what you need and we will send you a price.</p>}>
      <EnquiryForm kind="quote" submitLabel={hero?.button_url ? '' : hero?.button_text} preview={content.preview}
        initial={{ service, destination: query.get('destination') ?? '', message: about && `I am interested in ${about}.` }} />
    </PageShell>
  )
}

export function RegisterPage({ title }) {
  return (
    <PageShell title={title}>
      <p className="site-lead">Create an account with a username, your email and a password.</p>
      <RegisterForm />
    </PageShell>
  )
}

export function ForgotPasswordPage({ title }) {
  return (
    <PageShell title={title}>
      <ForgotPasswordForm />
    </PageShell>
  )
}

// What a signed-in visitor sees. Anybody else is pointed to Sign in or Register.
export function AccountPage({ title }) {
  const stored = useSession() // signing out from the navigation bar changes this page too
  const [fresh, setFresh] = useState(null) // what the server says about the account now
  useEffect(() => {
    if (!getSession()) return
    // ask the server whether the sign-in is still good; a refused token ends the session
    api.me().then((who) => setFresh({ name: who.name, username: who.username, email: who.email, roles: who.roles, role: who.role }),
      () => {})
  }, [])
  const session = stored && { ...stored, ...fresh }

  if (!session) {
    return (
      <PageShell title={title}>
        <p>You are not signed in.</p>
        <Actions>
          <Link to="/admin" className="site-link site-link-primary">Sign in</Link>
          <Link to="/register" className="site-link site-link-accent">Register</Link>
        </Actions>
      </PageShell>
    )
  }
  const visitor = session.role !== 'admin'
  return (
    <PageShell title={title}>
      <p>
        {visitor
          ? <>Welcome, <strong>{session.username}</strong>. {session.email ? `You are signed in as ${session.email}.` : 'You are signed in.'}</>
          : <>You are signed in as the administrator, <strong>{session.username}</strong>.</>}
      </p>
      <Actions>
        {visitor
          ? <>
              <Link to="/book-now" className="site-link site-link-primary">Book a stay</Link>
              <Link to="/request-a-quote" className="site-link site-link-accent">Request a quote</Link>
            </>
          : <Link to="/admin" className="site-link site-link-primary">Open the admin dashboard</Link>}
        <button type="button" className="site-link site-link-link" onClick={() => api.endSession()}>Sign out</button>
      </Actions>
    </PageShell>
  )
}

export function NotFoundPage({ path }) {
  return (
    <PageShell title="Page not found">
      <p>There is no page at <code>{path}</code>. It may have been moved or removed.</p>
      <Actions><Link to="/" className="site-link site-link-primary">Back to the home page</Link></Actions>
    </PageShell>
  )
}

export function UnavailablePage({ onRetry }) {
  return (
    <PageShell title="We cannot load this page right now">
      <p role="alert">The website could not reach its server. Please try again in a moment.</p>
      <Actions><button type="button" className="site-link site-link-primary" onClick={onRetry}>Try again</button></Actions>
    </PageShell>
  )
}

export function LoadingPage() {
  return <section className="site-page"><p role="status">Loading…</p></section>
}
