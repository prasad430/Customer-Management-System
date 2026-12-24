import { useEffect, useState } from 'react'
import { Link } from '../../router.jsx'
import { classifyUrl } from '../../safeUrl.js'
import RichText from './RichText.jsx'

// How the content an administrator manages is drawn on the public pages.

export function Picture({ image, className, eager = false }) {
  return <img className={className} src={image.url} alt={image.alt || image.caption || ''} loading={eager ? 'eager' : 'lazy'} />
}

export function Gallery({ images }) {
  if (!images?.length) return null
  return (
    <div className={images.length === 1 ? 'site-gallery single' : 'site-gallery'}>
      {images.map((image) => (
        <figure key={image.image_id}>
          <Picture image={image} />
          {image.caption && <figcaption>{image.caption}</figcaption>}
        </figure>
      ))}
    </div>
  )
}

export function BlockButton({ block, className = 'site-link site-link-accent' }) {
  const { button_text: text, button_url: url } = block
  const kind = classifyUrl(url)
  if (!text || kind === 'unsafe') return null
  if (kind === 'external') return <a className={className} href={url} target="_blank" rel="noopener noreferrer">{text}</a>
  return <Link className={className} to={url}>{text}</Link>
}

// The paragraphs of a plain description (a blank line starts a new one).
export function Paragraphs({ text, className }) {
  return String(text ?? '').split(/\n\s*\n/).filter((p) => p.trim())
    .map((p, i) => <p key={i} className={className}>{p}</p>)
}

// Price and the list of what is included.
export function Facts({ block }) {
  if (!block.price && !block.details?.length) return null
  return (
    <>
      {block.price && <p className="site-price">{block.price}</p>}
      {block.details?.length > 0 && <ul className="site-details">{block.details.map((d, i) => <li key={i}>{d}</li>)}</ul>}
    </>
  )
}

function TextBlock({ block }) {
  return (
    <section className="site-block" data-content={block.content_id}>
      {block.background_image && <Picture image={block.background_image} className="site-block-cover" />}
      {block.title && <h2>{block.title}</h2>}
      {block.subtitle && <p className="site-block-sub">{block.subtitle}</p>}
      <Paragraphs text={block.description} />
      <RichText text={block.body} />
      <Facts block={block} />
      <Gallery images={block.images} />
      <div className="site-page-actions"><BlockButton block={block} /></div>
    </section>
  )
}

function Banner({ block }) {
  const picture = block.background_image ?? block.images[0]
  return (
    <section className={picture ? 'site-banner with-picture' : 'site-banner'} data-content={block.content_id}>
      {picture && <Picture image={picture} className="site-banner-picture" />}
      <div className="site-banner-text">
        {block.title && <h2>{block.title}</h2>}
        {block.subtitle && <p className="site-block-sub">{block.subtitle}</p>}
        <Paragraphs text={block.description} />
        <RichText text={block.body} />
        <Facts block={block} />
        <BlockButton block={block} />
      </div>
    </section>
  )
}

function Card({ block }) {
  const picture = block.images[0] ?? block.background_image
  return (
    <li className="site-card" data-content={block.content_id}>
      {picture && <Picture image={picture} className="site-card-picture" />}
      <div className="site-card-text">
        {block.title && <h2>{block.title}</h2>}
        {block.subtitle && <p className="site-block-sub">{block.subtitle}</p>}
        <Paragraphs text={block.description} />
        <RichText text={block.body} />
        <Facts block={block} />
        {picture && block.images.length > 1 && <Gallery images={block.images.slice(1)} />}
        <BlockButton block={block} />
      </div>
    </li>
  )
}

// The blocks of a page in their order; cards that follow one another form one grid.
export default function BlockList({ blocks }) {
  const groups = []
  for (const block of blocks) {
    if (block.section_type === 'card' && groups.at(-1)?.cards) groups.at(-1).cards.push(block)
    else groups.push(block.section_type === 'card' ? { cards: [block] } : { block })
  }
  return groups.map(({ block, cards }) => {
    if (cards) return <ul key={cards[0].content_id} className="site-cards">{cards.map((c) => <Card key={c.content_id} block={c} />)}</ul>
    if (block.section_type === 'banner') return <Banner key={block.content_id} block={block} />
    return <TextBlock key={block.content_id} block={block} />
  })
}

const SLIDE_MS = 6000

// The pictures behind the home page's heading. More than one take turns, with a button to stop them.
export function Slides({ images }) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(() => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  const shown = index % images.length

  useEffect(() => {
    if (paused || images.length < 2) return undefined
    const timer = setInterval(() => setIndex((i) => (i + 1) % images.length), SLIDE_MS)
    return () => clearInterval(timer)
  }, [paused, images.length])

  return (
    <>
      {images.map((image, i) => (
        <img key={image.image_id} className={i === shown ? 'site-slide on' : 'site-slide'} src={image.url}
          alt={i === shown ? image.alt || image.caption || '' : ''} aria-hidden={i !== shown || undefined} />
      ))}
      {images.length > 1 && (
        <div className="site-slide-controls">
          {images.map((image, i) => (
            <button key={image.image_id} type="button" className={i === shown ? 'site-dot on' : 'site-dot'}
              aria-label={`Show picture ${i + 1} of ${images.length}`} aria-current={i === shown || undefined}
              onClick={() => { setIndex(i); setPaused(true) }} />
          ))}
          <button type="button" className="site-slide-pause" onClick={() => setPaused((p) => !p)}>
            {paused ? 'Play' : 'Pause'}
          </button>
        </div>
      )}
    </>
  )
}
