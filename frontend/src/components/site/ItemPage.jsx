import { useState } from 'react'
import { routeOf } from '../../menuRoles.js'
import { Link } from '../../router.jsx'
import { isListing, LISTINGS, menuOf, sectionById } from '../../sections.js'
import { BUILT_IN_PAGES } from '../../siteRoutes.js'
import BlockList, { BlockButton, Paragraphs } from './Blocks.jsx'
import RichText from './RichText.jsx'

const enquiry = (page, query) => `${page}?${new URLSearchParams(query)}`

// The buttons that lead to the website's own booking and quote forms, filled in for this item.
function actionsFor(item) {
  const name = item.title
  if (item.section_name === 'location') {
    return [
      [enquiry('/book-now', { destination: name }), `Book a stay in ${name}`, 'primary'],
      [enquiry('/request-a-quote', { destination: name }), 'Request a quote', 'accent'],
    ]
  }
  const service = { car: 'car', tour: 'tour' }[item.section_name]
  if (service) {
    const destination = item.attributes?.destination
    return [
      [enquiry('/request-a-quote', { service, about: name, ...(destination && { destination }) }),
        service === 'car' ? 'Request a car quote' : 'Request a tour quote', 'accent'],
      ['/book-now', 'Book a stay', 'primary'],
    ]
  }
  return [[enquiry('/request-a-quote', { about: name }), 'Request a quote', 'accent'], ['/book-now', 'Book a stay', 'primary']]
}

function Pictures({ item }) {
  const images = item.images.length ? item.images : [item.background_image].filter(Boolean)
  const [index, setIndex] = useState(0)
  const shown = images[index] ?? images[0]
  if (!shown) return null
  return (
    <div className="site-item-pictures">
      <img className="site-item-main" src={shown.url} alt={shown.alt || shown.caption || item.title} />
      {shown.caption && <p className="site-block-sub">{shown.caption}</p>}
      {images.length > 1 && (
        <ul className="site-thumbs" aria-label="Gallery">
          {images.map((image, i) => (
            <li key={image.image_id}>
              <button type="button" className="site-thumb" aria-current={image === shown || undefined}
                aria-label={`Show picture ${i + 1} of ${images.length}`} onClick={() => setIndex(i)}>
                <img src={image.url} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// A location, car, tour or service on its own page. `content`: the section's blocks; those written
// for this page's menu follow (their page heading is replaced by the listing).
export default function ItemPage({ item, content, menus }) {
  const section = sectionById(item.section_name)
  // the section's page: its menu's address ("/Service", say), or the built-in one; none, no link
  const menu = menuOf(section, menus)
  const back = menu ? routeOf(menu) : BUILT_IN_PAGES[section.route] && section.route
  const settings = LISTINGS[item.section_name]
  const facts = [
    ...settings.fields.map((f) => {
      const value = item.attributes?.[f.key]
      return value && [f.label, f.options?.find(([v]) => v === value)?.[1] ?? value]
    }),
    item.price && ['Price', item.price],
  ].filter(Boolean)
  const more = content.pageKey
    ? content.blocks.filter((b) => b.page_key === content.pageKey && !isListing(b) && b.section_type !== 'hero')
    : []
  return (
    <article className="site-page has-blocks site-item" data-content={item.content_id}>
      {back && <p className="site-item-back"><Link to={back}>← All {settings.noun}s</Link></p>}
      <Pictures item={item} />
      <h1>{item.title}</h1>
      {item.subtitle && <p className="site-page-sub">{item.subtitle}</p>}
      {facts.length > 0 && (
        <dl className="site-item-facts">
          {facts.map(([label, value]) => [<dt key={`${label}-t`}>{label}</dt>, <dd key={label}>{value}</dd>])}
        </dl>
      )}
      <Paragraphs text={item.description} />
      <RichText text={item.body} />
      {item.details.length > 0 && (
        <>
          <h2>Features</h2>
          <ul className="site-details">{item.details.map((d, i) => <li key={i}>{d}</li>)}</ul>
        </>
      )}
      <div className="site-page-actions">
        <BlockButton block={item} />
        {actionsFor(item).map(([to, label, style]) => <Link key={to} to={to} className={`site-link site-link-${style}`}>{label}</Link>)}
      </div>
      <BlockList blocks={more} />
    </article>
  )
}
