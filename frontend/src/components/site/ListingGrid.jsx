import { useState } from 'react'
import { Link } from '../../router.jsx'
import { classifyUrl } from '../../safeUrl.js'
import { ICONS } from './icons.jsx'

const PER_PAGE = 12

// The short facts on a card: seats, duration and the like.
export function factsOf(item) {
  const { category, seats, destination, duration } = item.attributes ?? {}
  return [category, seats && `${seats} seats`, destination, duration].filter(Boolean)
}

export function ViewDetails({ item, className, children, ...rest }) {
  const kind = classifyUrl(item.url)
  if (kind === 'external') return <a className={className} href={item.url} target="_blank" rel="noopener noreferrer" {...rest}>{children}</a>
  if (kind === 'internal') return <Link className={className} to={item.url} {...rest}>{children}</Link>
  return null
}

// A tour package, as on the Tour page: the price sits on the picture.
function TourCard({ item }) {
  const image = item.images[0] ?? item.background_image
  const facts = factsOf(item)
  return (
    <li className="site-card tour-card" data-content={item.content_id}>
      <div className="tour-card-media">
        <ViewDetails item={item} className="site-listing-picture" tabIndex={-1} aria-hidden="true">
          {image
            ? <img src={image.url} alt="" loading="lazy" />
            : <span className="site-listing-none">{item.title}</span>}
        </ViewDetails>
        {item.price && <p className="tour-badge">{item.price}</p>}
      </div>
      <div className="site-card-text">
        <h2>{item.title}</h2>
        {item.subtitle && <p className="site-block-sub">{item.subtitle}</p>}
        {item.description && <p className="site-clamp">{item.description}</p>}
        {facts.length > 0 && <ul className="site-facts">{facts.map((f, i) => <li key={i}>{f}</li>)}</ul>}
        <ViewDetails item={item} className="tour-more" aria-label={`View details of ${item.title}`}>View Details{ICONS.arrow}</ViewDetails>
      </div>
    </li>
  )
}

function ListingCard({ item }) {
  const image = item.images[0] ?? item.background_image
  const facts = factsOf(item)
  return (
    <li className="site-card" data-content={item.content_id}>
      {/* the picture leads to the page too; the named link below is the one keyboards and screen readers use */}
      <ViewDetails item={item} className="site-listing-picture" tabIndex={-1} aria-hidden="true">
        {image
          ? <img src={image.url} alt="" loading="lazy" />
          : <span className="site-listing-none">{item.title}</span>}
      </ViewDetails>
      <div className="site-card-text">
        <h2>{item.title}</h2>
        {item.subtitle && <p className="site-block-sub">{item.subtitle}</p>}
        {item.description && <p className="site-clamp">{item.description}</p>}
        {facts.length > 0 && <ul className="site-facts">{facts.map((f, i) => <li key={i}>{f}</li>)}</ul>}
        {item.price && <p className="site-price">{item.price}</p>}
        {item.attributes?.availability === 'unavailable' && <p><span className="site-unavailable">Currently unavailable</span></p>}
        <ViewDetails item={item} className="site-link site-link-accent" aria-label={`View details of ${item.title}`}>View Details</ViewDetails>
      </div>
    </li>
  )
}

// The listings of a section as cards, in the order the administrator chose.
export default function ListingGrid({ items, label, variant }) {
  const [shown, setShown] = useState(PER_PAGE)
  const Card = variant === 'tour' ? TourCard : ListingCard
  return (
    <section className="site-listings" aria-label={`${label} listings`}>
      <ul className={variant === 'tour' ? 'site-cards tour-cards' : 'site-cards'}>
        {items.slice(0, shown).map((item) => <Card key={item.content_id} item={item} />)}
      </ul>
      {items.length > shown && (
        <p className="site-more">
          <button type="button" className="site-link site-link-primary" onClick={() => setShown((n) => n + PER_PAGE)}>
            Show more ({items.length - shown})
          </button>
        </p>
      )}
    </section>
  )
}
