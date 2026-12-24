import { SITE_NAME } from '../../../siteInfo.js'
import BlockList from '../Blocks.jsx'
import ListingGrid from '../ListingGrid.jsx'
import Scene from './Scene.jsx'
import { heroImage, listingFor, paragraphs, partsOf } from './cms.js'
import { DESTINATIONS, VEHICLES, WHY_US, carCategoryBySlug, tourBySlug } from './data.js'
import {
  Btn, CardGrid, Chip, CtaBand, DestinationCard, FeatureTile, Gallery, Ico, IconList, PageHero, SampleNote, Section,
  StayCard, TourCard, VehicleCard, Visual, Wrap,
} from './kit.jsx'

const MORE_BLOCKS = (rest) => rest.length > 0 && (
  <div className="lux-section lux-ivory"><Wrap><div className="site-page has-blocks"><BlockList blocks={rest} /></div></Wrap></div>
)

// ------------------------------------------------------------------ About

const ABOUT_GALLERY = [
  { caption: 'The villa at dusk', scene: 'villa', tone: 'dusk', seed: 2 },
  { caption: 'Mountain mornings', scene: 'shimla', tone: 'mist', seed: 5 },
  { caption: 'Old-city evenings', scene: 'hyderabad', tone: 'gold', seed: 3 },
  { caption: 'Green valleys', scene: 'dehradun', tone: 'day', seed: 2 },
  { caption: 'The road ahead', scene: 'selfdrive', tone: 'gold', seed: 4 },
]
const WHY = [
  ['pin', 'Stays chosen with care', 'Homestays and villas picked for a good location, comfort and a warm welcome.'],
  ['route', 'Stay, car and tour together', 'One enquiry covers the room, the road and the sights.'],
  ['tag', 'Clear quotes', 'You see the price before you commit; sample prices on this site are placeholders.'],
  ['driver', 'Cars with or without a driver', 'Hire a car, drive yourself or have a driver who knows the roads.'],
  ['headset', 'A real person to call', 'Phone or WhatsApp us before and during your trip.'],
  ['compass', 'Plans built around you', 'Start from a ready package or ask for a customised one.'],
]

export function AboutLux({ title, content }) {
  const { hero, rest } = partsOf(content)
  const intro = paragraphs(hero?.description)
  return (
    <>
      <PageHero title={hero?.title || title} subtitle={hero?.subtitle || 'Your Trusted Travel Partner'} scene="shimla" tone="mist" seed={4}
        image={heroImage(hero)} pending={!content.ready} crumbs={[['Home', '/'], ['About Us']]} />

      <Section id="about-intro" tone="ivory">
        <div className="lux-split">
          <div>
            <p className="lux-eyebrow">Welcome</p>
            <h2>Welcome to {SITE_NAME}</h2>
            {intro.length
              ? intro.map((p) => <p key={p} className="lux-prose">{p}</p>)
              : (
                <>
                  <p className="lux-prose">{SITE_NAME} arranges homestays and villa stays for travellers, with car hire and tour arrangements to go with them.</p>
                  <p className="lux-prose">Tell us where you are going and when, and we come back with the options and a price.</p>
                </>
              )}
            <div className="lux-actions">
              <Btn to="/book-now" tone="gold" icon="arrow">Book a Stay</Btn>
              <Btn to="/request-a-quote" tone="outline">Request a Quote</Btn>
            </div>
          </div>
          <figure className="lux-frame">
            <Visual scene="villa" tone="day" seed={3} />
          </figure>
        </div>
        <ul className="lux-trio" aria-label="Why guests choose us">
          {WHY_US.map(([icon, name, sub]) => <FeatureTile key={name} icon={icon} title={name} text={sub} />)}
        </ul>
      </Section>

      <Section id="about-hospitality" tone="white" eyebrow="Our Hospitality" title="Warm, simple and well looked after">
        <div className="lux-split lux-split-rev">
          <figure className="lux-frame lux-frame-sm"><Visual scene="villa" tone="gold" seed={5} /></figure>
          <div>
            <p className="lux-prose">A good stay is mostly small things: a clean room, a quiet street, tea when you arrive and someone to call when something changes. That is the standard we choose our homestays and villas by.</p>
            <ul className="lux-checks lux-checks-lg">
              <li><Ico name="check" size={18} />Rooms and villas picked for comfort and location</li>
              <li><Ico name="check" size={18} />Help with late arrivals, transfers and local advice</li>
              <li><Ico name="check" size={18} />Cars and drivers arranged with the stay</li>
            </ul>
          </div>
        </div>
      </Section>

      <Section id="about-why" eyebrow="Why Choose Us" title="Travel without the juggling">
        <IconList items={WHY} />
      </Section>

      <Section id="about-gallery" tone="white" eyebrow="Gallery" title="Places we know well">
        <Gallery items={ABOUT_GALLERY} label="About gallery" />
      </Section>

      {MORE_BLOCKS(rest)}

      <CtaBand title="Plan your next stay" text="Tell us where and when, and we will come back with the options." scene="shimla" tone="dusk">
        <Btn to="/book-now" tone="gold" icon="arrow">Book Now</Btn>
        <Btn to="/request-a-quote" tone="ghost">Request a Quote</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ Locations

export function LocationsLux({ title, content }) {
  const { hero, rest, items } = partsOf(content)
  const places = items.filter((i) => i.section_name === 'location')
  const known = new Set(DESTINATIONS.map((d) => d.slug))
  const extra = places.filter((i) => ![...known].some((slug) => listingFor([i], slug)))
  return (
    <>
      <PageHero eyebrow="Destinations" title={hero?.title || 'Our Destinations'} subtitle="Explore Beautiful Places with SS Home Stay"
        scene="shimla" tone="mist" seed={6} image={heroImage(hero)} pending={!content.ready} crumbs={[['Home', '/'], [title || 'Locations']]} />
      <Section id="places" tone="ivory" intro={paragraphs(hero?.description)[0] || 'Choose a destination to see where to stay, what to see, and how to get around.'}>
        <CardGrid label="Destinations" className="lux-grid-4 lux-grid-dest">
          {DESTINATIONS.map((d) => <DestinationCard key={d.slug} d={d} image={heroImage(listingFor(places, d.slug))} />)}
        </CardGrid>
        {extra.length > 0 && (
          <>
            <h2 className="lux-subhead">More places</h2>
            <ListingGrid items={extra} label="More places" />
          </>
        )}
      </Section>
      {MORE_BLOCKS(rest)}
      <CtaBand title="Not sure where to go?" text="Tell us the dates and the kind of trip. We will suggest a place." scene="tour" tone="gold">
        <Btn to="/request-a-quote?service=stay" tone="gold" icon="arrow">Request a Quote</Btn>
        <Btn to="/tours" tone="ghost">See tour packages</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ one destination

export function LocationDetail({ dest, listing, content }) {
  const { hero, rest } = partsOf(content) // `hero`: the text written for this place's own menu page
  const photos = listing?.images?.length ? listing.images : null
  const gallery = photos
    ? photos.map((image) => ({ caption: image.caption || image.alt || dest.name, image }))
    : dest.gallery.map(([caption, tone], i) => ({ caption, scene: dest.scene, tone, seed: i + 1 }))
  const written = paragraphs(listing?.description || hero?.description)
  const intro = written.length ? [...written, dest.intro[1]] : dest.intro
  const tours = dest.tours.map(tourBySlug).filter(Boolean)
  const cars = dest.cars.map(([label, slug]) => ({ label, cat: carCategoryBySlug(slug) })).filter((c) => c.cat)
  const vehicles = VEHICLES.filter((v) => v.modes.includes('rental') && ['sedan', 'suv', 'muv'].includes(v.kind)).slice(0, 3)
  const others = DESTINATIONS.filter((d) => d.slug !== dest.slug)
  const q = (page) => `${page}?${new URLSearchParams({ destination: dest.name })}`
  return (
    <div className="lux-dest" style={{ '--lux-accent': dest.accent }}>
      <PageHero eyebrow={dest.state} title={dest.name} subtitle={dest.tagline} scene={dest.scene} tone={dest.tone} image={heroImage(listing)}
        crumbs={[['Home', '/'], ['Locations', '/locations'], [dest.name]]} size="lg">
        <div className="lux-actions">
          <Btn to={q('/book-now')} tone="gold" icon="arrow">Book Your Stay</Btn>
          <Btn to={q('/request-a-quote')} tone="ghost">Request a Quote</Btn>
        </div>
      </PageHero>

      <Section id="dest-intro" tone="ivory">
        <div className="lux-split">
          <div>
            <p className="lux-eyebrow">About {dest.name}</p>
            <h2>{dest.summary}</h2>
            {intro.map((p) => <p key={p} className="lux-prose">{p}</p>)}
            <ul className="lux-facts" aria-label={`${dest.name} at a glance`}>
              <Chip icon="calendar">Best time: {dest.bestTime}</Chip>
              <Chip icon="mountain">Altitude: {dest.altitude}</Chip>
              <Chip icon="pin">{dest.state}</Chip>
              {listing?.attributes?.address && <Chip icon="pin">{listing.attributes.address}</Chip>}
              {hero?.price && <Chip icon="tag">{hero.price}</Chip>}
              {(hero?.details ?? []).map((d) => <Chip key={d} icon="check">{d}</Chip>)}
            </ul>
          </div>
          <figure className="lux-frame"><Visual image={heroImage(listing)} scene={dest.scene} tone={dest.tone} seed={7} /></figure>
        </div>
      </Section>

      <Section id="dest-gallery" tone="white" eyebrow="Gallery" title={`${dest.name} in pictures`}>
        <Gallery items={gallery} label={`${dest.name} gallery`} />
        {!photos && <SampleNote>Illustrations stand in until photographs of {dest.name} are added in Content Management.</SampleNote>}
      </Section>

      <Section id="dest-stay" eyebrow="Accommodation" title={`Where to stay in ${dest.name}`}
        actions={<Btn to={q('/book-now')} tone="outline" size="sm" icon="arrow">Book a stay</Btn>}>
        <CardGrid label="Accommodation" className="lux-grid-3">
          {dest.stays.map((stay, i) => <StayCard key={stay.name} stay={stay} dest={dest} index={i} />)}
        </CardGrid>
        <SampleNote>Sample stays and indicative placeholder rates (*). Availability and the final price are confirmed when we reply.</SampleNote>
      </Section>

      <Section id="dest-see" tone="white" eyebrow="Sightseeing" title={`What to see around ${dest.name}`}>
        <ol className="lux-attractions">
          {dest.attractions.map(([name, text], i) => (
            <li key={name}><span className="lux-num" aria-hidden="true">{i + 1}</span><div><h3>{name}</h3><p>{text}</p></div></li>
          ))}
        </ol>
      </Section>

      <Section id="dest-tours" eyebrow="Tour packages" title={`Tours that include ${dest.name}`}
        actions={<Btn to="/tours" tone="outline" size="sm" icon="arrow">All tours</Btn>}>
        <CardGrid label="Tour packages" className="lux-grid-3">
          {tours.map((t) => <TourCard key={t.slug} t={t} />)}
          <li className="lux-card lux-card-custom">
            <div className="lux-card-body">
              <Ico name="compass" size={34} />
              <h3>Want something different?</h3>
              <p className="lux-card-text">Tell us your dates and group and we will plan a {dest.name} trip around you.</p>
              <Btn to={`/request-a-quote?${new URLSearchParams({ service: 'tour', destination: dest.name })}`} tone="gold" size="sm" icon="arrow">Request a Tour Quote</Btn>
            </div>
          </li>
        </CardGrid>
      </Section>

      <Section id="dest-cars" tone="white" eyebrow="Car rental" title={`Getting around ${dest.name}`} intro={dest.carNote}>
        <ul className="lux-pills" aria-label="Car options">
          {cars.map(({ label, cat }) => <li key={cat.slug}><Btn to={`/cars/${cat.slug}`} tone="outline" size="sm" icon="arrow">{label}</Btn></li>)}
        </ul>
        <CardGrid label="Cars for hire" className="lux-grid-3">
          {vehicles.map((v) => <VehicleCard key={v.id} v={v} mode="rental" bookTo={`/book-now/car?${new URLSearchParams({ mode: 'rental', vehicle: v.id, pickup: dest.name })}`} />)}
        </CardGrid>
        <SampleNote>Sample vehicles and indicative placeholder rates (*).</SampleNote>
      </Section>

      <Section id="dest-exp" eyebrow="Travel experiences" title={`Experiences in ${dest.name}`}>
        <ul className="lux-experiences">
          {dest.experiences.map(([name, text], i) => (
            <li key={name} className="lux-card lux-card-exp">
              <div className="lux-card-media"><Scene name={dest.scene} tone={['dusk', 'day', 'gold'][i % 3]} seed={i + 9} /></div>
              <div className="lux-card-body"><h3>{name}</h3><p className="lux-card-text">{text}</p></div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="dest-more" tone="white" eyebrow="Keep exploring" title="Other destinations">
        <CardGrid label="Other destinations" className="lux-grid-4 lux-grid-compact">
          {others.map((d) => <DestinationCard key={d.slug} d={d} />)}
        </CardGrid>
      </Section>

      {MORE_BLOCKS(rest)}

      <CtaBand title={`Plan your stay in ${dest.name}`} text="Pick your dates and we reply with options and a price." scene={dest.scene} tone="dusk">
        <Btn to={q('/book-now')} tone="gold" icon="arrow">Book Your Stay</Btn>
        <Btn to={q('/request-a-quote')} tone="ghost">Request a Quote</Btn>
      </CtaBand>
    </div>
  )
}

