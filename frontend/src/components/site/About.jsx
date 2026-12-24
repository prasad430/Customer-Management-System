import { Link } from '../../router.jsx'
import { SITE_NAME } from '../../siteInfo.js'
import villa from '../../assets/hero-villa.jpg'
import beach from '../../assets/about-beach.jpg'
import mountains from '../../assets/about-mountains.jpg'
import { BlockButton, Facts, Gallery, Paragraphs, Picture } from './Blocks.jsx'
import { ICONS } from './icons.jsx'
import RichText from './RichText.jsx'

// The About Us page: a picture header, what the business offers, and its mission and vision.
// The heading and introduction come from the page's published "Page heading" block when there is
// one (`hero`); the text below is shown while there is none. Anything else an administrator
// publishes for this page goes below, in `children`.

const INTRO = `${SITE_NAME} arranges homestays and villa stays for travellers, with car hire and tour arrangements to go with them. Tell us where you are going and when, and we come back with the options and a price.`

const REASONS = [
  { icon: 'home', title: 'Premium Stays', text: 'Comfortable villas & homestays' },
  { icon: 'car', title: 'Car Hire', text: 'Travel with ease' },
  { icon: 'map', title: 'Tour Packages', text: 'Explore more' },
  { icon: 'support', title: '24/7 Support', text: 'Always here for you' },
]

// "About Us" -> About <span>Us</span>: the last word carries the accent colour.
function Heading({ text, pending }) {
  const words = String(text).trim().split(/\s+/)
  const last = words.pop()
  return (
    <h1 className={pending || undefined}>
      {words.length > 0 && `${words.join(' ')} `}<span className="about-accent">{last}</span>
    </h1>
  )
}

export default function About({ title, hero, pending = '', children }) {
  const picture = hero?.background_image
  return (
    <div className="about">
      <section className="about-hero">
        {picture
          ? <Picture image={picture} className="about-hero-art" eager />
          : <img className="about-hero-art" src={villa} alt="" width="1920" height="1280" decoding="async" fetchpriority="high" />}
        <div className="about-hero-text">
          <div className="about-kicker" aria-hidden="true"><i />{ICONS.home}<i /></div>
          <Heading text={hero?.title || title} pending={pending} />
          <div className={pending || undefined}>
            {hero ? (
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
            <Link to="/book-now" className="about-btn about-btn-fill">{ICONS.calendar}Book a Stay</Link>
            <Link to="/request-a-quote" className="about-btn about-btn-ghost">{ICONS.chat}Request a Quote</Link>
            {hero?.button_url && <BlockButton block={hero} className="about-btn about-btn-ghost" />}
          </div>
        </div>
      </section>

      <section className="about-why" aria-labelledby="about-why-title">
        <h2 id="about-why-title"><span>Why Choose <span className="about-accent">{SITE_NAME}</span>?</span></h2>
        <ul className="about-cards">
          {REASONS.map((r) => (
            <li key={r.title} className="about-card">
              <span className="about-card-icon">{ICONS[r.icon]}</span>
              <div><h3>{r.title}</h3><p>{r.text}</p></div>
            </li>
          ))}
        </ul>
      </section>

      <section className="about-band" aria-label="Our mission and vision">
        <div className="about-photos" aria-hidden="true">
          <img className="about-photo about-photo-1" src={beach} alt="" loading="lazy" width="560" height="340" />
          <img className="about-photo about-photo-2" src={villa} alt="" loading="lazy" width="1920" height="1280" />
          <img className="about-photo about-photo-3" src={mountains} alt="" loading="lazy" width="560" height="373" />
          <span className="about-plane">{ICONS.plane}</span>
        </div>
        <div className="about-mv">
          <div className="about-mv-item">
            <span className="about-mv-icon">{ICONS.target}</span>
            <div>
              <h2>Our Mission</h2>
              <p>To provide the best homestay and travel experience with comfort, trust and great service.</p>
            </div>
          </div>
          <div className="about-mv-item">
            <span className="about-mv-icon">{ICONS.eye}</span>
            <div>
              <h2>Our Vision</h2>
              <p>To be the most trusted travel partner for homestays, villas and tours.</p>
            </div>
          </div>
        </div>
      </section>

      {children}
    </div>
  )
}
