import { useState } from 'react'
import BlockList from '../Blocks.jsx'
import ListingGrid from '../ListingGrid.jsx'
import Scene from './Scene.jsx'
import { heroImage, paragraphs, partsOf } from './cms.js'
import { DESTINATIONS, SERVICE_LIST, TOURS, TOUR_CATEGORIES, TOUR_EXPERIENCES, money } from './data.js'
import {
  Btn, CardGrid, Chip, CtaBand, DestinationCard, Gallery, Ico, PageHero, SampleNote, Section, ServiceCard, TourCard, Wrap,
} from './kit.jsx'

const MORE_BLOCKS = (rest) => rest.length > 0 && (
  <div className="lux-section lux-ivory"><Wrap><div className="site-page has-blocks"><BlockList blocks={rest} /></div></Wrap></div>
)

// ------------------------------------------------------------------ /tours

export function ToursLux({ title, content }) {
  const { hero, rest, items } = partsOf(content)
  const [category, setCategory] = useState('All')
  const shown = TOURS.filter((t) => category === 'All' || t.category === category)
  const added = items.filter((i) => i.section_name === 'tour')
  return (
    <>
      <PageHero eyebrow="Tours" title={hero?.title || title || 'Tour Packages'} subtitle="Discover. Explore. Experience."
        scene="tour" tone="mist" seed={2} image={heroImage(hero)} pending={!content.ready} size="lg" crumbs={[['Home', '/'], [title || 'Tours']]}>
        {paragraphs(hero?.description)[0] && <p className="lux-hero-lead">{paragraphs(hero.description)[0]}</p>}
        <div className="lux-actions">
          <Btn to="#packages" tone="gold" icon="arrow" onClick={(e) => { e.preventDefault(); document.getElementById('packages')?.scrollIntoView?.({ behavior: 'smooth' }) }}>See packages</Btn>
          <Btn to="/request-a-quote?service=tour" tone="ghost">Request a Tour Quote</Btn>
        </div>
      </PageHero>

      <Section id="packages" eyebrow="Popular" title="Popular tour packages">
        <ul className="lux-tabs" aria-label="Tour categories">
          {TOUR_CATEGORIES.map((c) => (
            <li key={c}><button type="button" className={category === c ? 'lux-chipbtn on' : 'lux-chipbtn'} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button></li>
          ))}
        </ul>
        <p className="lux-count" role="status">{shown.length} {shown.length === 1 ? 'package' : 'packages'}{category === 'All' ? '' : ` in ${category}`}</p>
        <CardGrid label="Tour packages" className="lux-grid-4">{shown.map((t) => <TourCard key={t.slug} t={t} />)}</CardGrid>
        <SampleNote>Sample packages and indicative placeholder prices (*). The price is confirmed in your quote.</SampleNote>
      </Section>

      {added.length > 0 && <Section id="tours-added" tone="white" eyebrow="From our team" title="More packages"><ListingGrid items={added} label="Tour packages" /></Section>}

      <Section id="tour-places" tone="white" eyebrow="Destinations" title="Where our tours go">
        <CardGrid label="Tour destinations" className="lux-grid-4 lux-grid-compact">{DESTINATIONS.slice(0, 4).map((d) => <DestinationCard key={d.slug} d={d} />)}</CardGrid>
      </Section>

      <Section id="tour-exp" eyebrow="Travel experiences" title="The kind of trip you can have">
        <ul className="lux-experiences">
          {TOUR_EXPERIENCES.map(([name, text, tone], i) => (
            <li key={name} className="lux-card lux-card-exp">
              <div className="lux-card-media"><Scene name={['shimla', 'delhi', 'beach'][i]} tone={tone} seed={i + 2} /></div>
              <div className="lux-card-body"><h3>{name}</h3><p className="lux-card-text">{text}</p></div>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="tour-gallery" tone="white" eyebrow="Gallery" title="Along the way">
        <Gallery label="Tour gallery" items={[
          { caption: 'Snow peaks', scene: 'shimla', tone: 'mist', seed: 2 }, { caption: 'Heritage evenings', scene: 'delhi', tone: 'dusk', seed: 3 },
          { caption: 'Beach sunsets', scene: 'beach', tone: 'gold', seed: 4 }, { caption: 'Kerala backwaters', scene: 'backwater', tone: 'day', seed: 5 },
          { caption: 'Hill roads', scene: 'selfdrive', tone: 'gold', seed: 6 }, { caption: 'Valley mornings', scene: 'dehradun', tone: 'day', seed: 7 },
        ]} />
      </Section>
      {MORE_BLOCKS(rest)}
      <CtaBand title="Plan your dream trip" text="Let us create unforgettable memories for you." scene="tour" tone="dusk">
        <Btn to="/request-a-quote?service=tour" tone="gold" icon="arrow">Request a Tour Quote</Btn>
        <Btn to="/book-now/tour" tone="ghost">Book a Tour</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ /tours/:slug

export function TourDetail({ tour: t }) {
  const related = TOURS.filter((x) => x.slug !== t.slug && !x.custom).slice(0, 3)
  const book = t.custom ? '/request-a-quote?service=tour&about=Customized+tour' : `/book-now/tour?tour=${t.slug}`
  const quote = `/request-a-quote?${new URLSearchParams({ service: 'tour', about: t.title, destination: t.destination })}`
  return (
    <>
      <PageHero eyebrow={t.category} title={t.title} subtitle={t.summary} scene={t.scene} tone={t.tone} size="lg"
        crumbs={[['Home', '/'], ['Tours', '/tours'], [t.title]]}>
        <ul className="lux-facts lux-facts-hero" aria-label="Tour facts">
          {!t.custom && <Chip icon="clock">{t.days} days / {t.nights} nights</Chip>}
          <Chip icon="pin">{t.destination}</Chip>
          {!t.custom && <Chip icon="tag">From {money(t.from)} per person*</Chip>}
        </ul>
        <div className="lux-actions">
          <Btn to={book} tone="gold" icon="arrow">{t.custom ? 'Request a Quote' : 'Book This Tour'}</Btn>
          {!t.custom && <Btn to={quote} tone="ghost">Request a Tour Quote</Btn>}
        </div>
      </PageHero>

      <Section id="tour-highlights" tone="ivory" eyebrow="Highlights" title="What you will see">
        <ul className="lux-trio lux-highlights">{t.highlights.map((h) => <li key={h} className="lux-feature"><span className="lux-feature-icon"><Ico name="star" size={22} /></span><h3>{h}</h3></li>)}</ul>
      </Section>

      <Section id="tour-plan" tone="white" eyebrow="Itinerary" title={t.custom ? 'How it works' : 'Day by day'}>
        <ol className="lux-timeline">
          {t.itinerary.map(([name, text], i) => (
            <li key={`${name}-${i}`}><span className="lux-num" aria-hidden="true">{t.custom ? i + 1 : `D${i + 1}`}</span><div><h3>{name}</h3><p>{text}</p></div></li>
          ))}
        </ol>
      </Section>

      <Section id="tour-includes" eyebrow="Included" title="What is in the package">
        <ul className="lux-checks lux-checks-lg lux-checks-cols">{t.includes.map((x) => <li key={x}><Ico name="check" size={18} />{x}</li>)}</ul>
        <SampleNote>This is a sample package. Inclusions and the price are confirmed in your quote.</SampleNote>
      </Section>

      <Section id="tour-gallery" tone="white" eyebrow="Gallery" title={`${t.title} in pictures`}>
        <Gallery label={`${t.title} gallery`} items={['mist', 'day', 'gold', 'dusk', 'night', 'day'].map((tone, i) => ({ caption: `${t.destination}, view ${i + 1}`, scene: t.scene, tone, seed: i + 1 }))} />
      </Section>

      {related.length > 0 && (
        <Section id="tour-related" eyebrow="More tours" title="You may also like">
          <CardGrid label="Related tours" className="lux-grid-3">{related.map((x) => <TourCard key={x.slug} t={x} />)}</CardGrid>
        </Section>
      )}
      <CtaBand title={`Travel to ${t.destination}`} text="Pick your dates and we reply with the plan and the price." scene={t.scene} tone="dusk">
        <Btn to={book} tone="gold" icon="arrow">{t.custom ? 'Request a Quote' : 'Book This Tour'}</Btn>
        <Btn to="/tours" tone="ghost">All tours</Btn>
      </CtaBand>
    </>
  )
}

// ------------------------------------------------------------------ /services

export function ServicesLux({ title, content }) {
  const { hero, rest, items } = partsOf(content)
  const added = items.filter((i) => i.section_name === 'services')
  return (
    <>
      <PageHero eyebrow="Services" title={hero?.title || title || 'Our Services'} subtitle="Premium Services for a Perfect Stay"
        scene="villa" tone="dusk" seed={4} image={heroImage(hero)} pending={!content.ready} crumbs={[['Home', '/'], [title || 'Services']]}>
        {paragraphs(hero?.description)[0] && <p className="lux-hero-lead">{paragraphs(hero.description)[0]}</p>}
      </PageHero>
      <Section id="service-list" tone="ivory">
        <CardGrid label="Services" className="lux-grid-4">{SERVICE_LIST.map((s) => <ServiceCard key={s.slug} s={s} />)}</CardGrid>
      </Section>
      {added.length > 0 && <Section id="services-added" tone="white" eyebrow="From our team" title="More services"><ListingGrid items={added} label="More services" /></Section>}
      {MORE_BLOCKS(rest)}
      <CtaBand title="Tell us what you need" text="One request can cover the stay, the car and the tour." scene="villa" tone="night">
        <Btn to="/request-a-quote" tone="gold" icon="arrow">Request a Quote</Btn>
        <Btn to="/book-now" tone="ghost">Book Now</Btn>
      </CtaBand>
    </>
  )
}

export function ServiceDetail({ service: s }) {
  const others = SERVICE_LIST.filter((x) => x.slug !== s.slug).slice(0, 4)
  return (
    <>
      <PageHero eyebrow="Service" title={s.title} subtitle={s.summary} scene={s.scene} tone={s.tone} size="lg"
        crumbs={[['Home', '/'], ['Services', '/services'], [s.short]]}>
        <div className="lux-actions">
          <Btn to={s.cta[1]} tone="gold" icon="arrow">{s.cta[0]}</Btn>
          {s.more.map(([label, to]) => <Btn key={to} to={to} tone="ghost">{label}</Btn>)}
        </div>
      </PageHero>
      <Section id="service-body" tone="ivory">
        <div className="lux-split">
          <div>
            <p className="lux-eyebrow">About this service</p>
            <h2>{s.title}</h2>
            {s.body.map((p) => <p key={p} className="lux-prose">{p}</p>)}
          </div>
          <div className="lux-aside">
            <h3><Ico name={s.icon} size={22} /> What you get</h3>
            <ul className="lux-checks lux-checks-lg">{s.features.map((f) => <li key={f}><Ico name="check" size={18} />{f}</li>)}</ul>
          </div>
        </div>
      </Section>
      <Section id="service-others" tone="white" eyebrow="More" title="Other services">
        <CardGrid label="Other services" className="lux-grid-4">{others.map((x) => <ServiceCard key={x.slug} s={x} />)}</CardGrid>
      </Section>
      <CtaBand title="Ready when you are" text="Send a request and we reply with the details and the price." scene={s.scene} tone="night">
        <Btn to={s.cta[1]} tone="gold" icon="arrow">{s.cta[0]}</Btn>
        <Btn to="/services" tone="ghost">All services</Btn>
      </CtaBand>
    </>
  )
}
