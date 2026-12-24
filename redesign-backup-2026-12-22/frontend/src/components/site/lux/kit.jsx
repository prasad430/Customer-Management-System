import { useEffect, useRef, useState } from 'react'
import { Link } from '../../../router.jsx'
import { classifyUrl } from '../../../safeUrl.js'
import { money, SAMPLE_NOTICE } from './data.js'
import Scene, { CarArt } from './Scene.jsx'

// ------------------------------------------------------------------ icons

const PATHS = {
  bed: 'M3 19V6 M3 15h18v4 M21 15v-3a3 3 0 0 0-3-3h-7v6 M7.5 12.5a1.7 1.7 0 1 0 0-.01',
  car: 'M5 16l1.4-5.2A2 2 0 0 1 8.3 9.3h7.4a2 2 0 0 1 1.9 1.5L19 16 M3 16h18v3a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-1H6v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z M7.5 13h.01 M16.5 13h.01',
  pin: 'M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z M12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  headset: 'M4 14v-2a8 8 0 0 1 16 0v2 M4 14h3v5H5a1 1 0 0 1-1-1z M20 14h-3v5h2a1 1 0 0 0 1-1z M20 19c0 1.5-2 2.5-5 2.5',
  tag: 'M3 12V4h8l10 10-8 8z M7.5 8h.01',
  key: 'M15 7a4 4 0 1 0-3.9 5L4 19v2h3v-2h2v-2h2l1.9-1.9A4 4 0 0 0 15 7z M16 6.5h.01',
  driver: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M3.5 11h6.5 M14 11h6.5 M12 14v7',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M8 17h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6',
  plane: 'M2 16l8-3V6a2 2 0 0 1 4 0v7l8 3v2l-8-1.5V20l2 1.5V23l-4-1-4 1v-1.5l2-1.5v-3.5L2 18z',
  compass: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M15.5 8.5l-2 5-5 2 2-5z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.500l6.100-.9z',
  users: 'M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1 M9.500 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z M21 19v-1a4 4 0 0 0-3-3.900 M15.500 4.200a3.500 3.500 0 0 1 0 6.600',
  bag: 'M4 8h16v11H4z M9 8V6a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  fuel: 'M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15 M3 20h13 M14 9h2a2 2 0 0 1 2 2v5a1.500 1.500 0 0 0 3 0V8l-3-3 M7 8h5',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.400 13a7.700 7.700 0 0 0 0-2l2-1.500-2-3.400-2.300.9a7.500 7.500 0 0 0-1.700-1L15 3.500h-4l-.4 2.500a7.500 7.500 0 0 0-1.700 1l-2.300-.9-2 3.400 2 1.500a7.700 7.700 0 0 0 0 2l-2 1.500 2 3.400 2.300-.9c.5.4 1.100.7 1.700 1l.4 2.500h4l.4-2.500c.6-.3 1.200-.6 1.700-1l2.300.9 2-3.400z',
  calendar: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z M9 12l2.200 2.200L15.500 10',
  phone: 'M6.600 10.800a15 15 0 0 0 6.600 6.600l2.200-2.200a1 1 0 0 1 1-.25 11.400 11.400 0 0 0 3.600.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.500a1 1 0 0 1 1 1c0 1.250.2 2.450.57 3.600a1 1 0 0 1-.25 1z',
  mail: 'M3 6h18v12H3z M3 7l9 6.500L21 7',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12 M18 6L6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4',
  mountain: 'M3 20l6-11 4 6 3-4 5 9z',
  chat: 'M4 5h16v11H9l-5 4z',
  sliders: 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M16 5v4 M8 15v4',
  image: 'M4 5h16v14H4z M4 16l5-5 4 4 3-3 4 4 M9 9.500h.01',
}

export function Ico({ name, size = 20, className = '' }) {
  return (
    <svg className={`lux-ico ${className}`.trim()} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name] ?? PATHS.compass} />
    </svg>
  )
}

// ------------------------------------------------------------------ pictures

// An administrator's picture (from Content Management) where there is one, otherwise the drawn scene.
export function Visual({ image, scene, tone, seed, car, className = '', eager = false }) {
  if (car) return <CarArt kind={car.kind} color={car.color} className={className} />
  if (image?.url) {
    return <img className={`lux-photo ${className}`.trim()} src={image.url} alt={image.alt || image.caption || ''} loading={eager ? 'eager' : 'lazy'} />
  }
  return <Scene name={scene} tone={tone} seed={seed} className={className} />
}

export const imageOf = (item) => item?.images?.[0] ?? item?.background_image ?? null

// ------------------------------------------------------------------ structure

export function Wrap({ children, className = '' }) {
  return <div className={`lux-wrap ${className}`.trim()}>{children}</div>
}

export function Crumbs({ items }) {
  return (
    <nav className="lux-crumbs" aria-label="Breadcrumb">
      <ol>
        {items.map(([label, to], i) => (
          <li key={label}>{to && i < items.length - 1 ? <Link to={to}>{label}</Link> : <span aria-current={i === items.length - 1 ? 'page' : undefined}>{label}</span>}</li>
        ))}
      </ol>
    </nav>
  )
}

// The banner at the top of every page: a picture (or drawing), a heading and the page's own actions.
export function PageHero({ eyebrow, title, subtitle, scene, tone, seed, image, crumbs, children, size = 'md', pending = false }) {
  return (
    <header className={`lux-hero lux-hero-${size}`}>
      <Visual image={image} scene={scene} tone={tone} seed={seed} className="lux-hero-bg" eager />
      <div className="lux-hero-shade" aria-hidden="true" />
      <Wrap className="lux-hero-inner">
        {crumbs && <Crumbs items={crumbs} />}
        {eyebrow && <p className="lux-eyebrow">{eyebrow}</p>}
        <h1 className={pending ? 'site-pending' : undefined}>{title}</h1>
        {subtitle && <p className="lux-hero-sub">{subtitle}</p>}
        <span className="lux-rule" aria-hidden="true" />
        {children}
      </Wrap>
      <svg className="lux-hero-wave" viewBox="0 0 1440 60" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M0 60V38C240 4 480 0 760 20c280 20 460 22 680-12v52z" fill="var(--lux-ivory)" />
        <path d="M0 40C240 8 480 4 760 24c280 20 460 22 680-12" fill="none" stroke="var(--lux-gold)" strokeWidth="3" />
      </svg>
    </header>
  )
}

export function Section({ id, eyebrow, title, intro, tone = 'ivory', children, className = '', actions }) {
  const heading = id ? `${id}-title` : undefined
  return (
    <section id={id} className={`lux-section lux-${tone} ${className}`.trim()} aria-labelledby={title ? heading : undefined}>
      <Wrap>
        {(title || eyebrow) && (
          <div className="lux-section-head">
            <div>
              {eyebrow && <p className="lux-eyebrow">{eyebrow}</p>}
              {title && <h2 id={heading}>{title}</h2>}
              {intro && <p className="lux-intro">{intro}</p>}
            </div>
            {actions && <div className="lux-section-actions">{actions}</div>}
          </div>
        )}
        {children}
      </Wrap>
    </section>
  )
}

export function Btn({ to, tone = 'gold', size, icon, children, className = '', ...rest }) {
  const cls = `lux-btn lux-btn-${tone}${size ? ` lux-btn-${size}` : ''} ${className}`.trim()
  const body = <>{children}{icon && <Ico name={icon} size={17} />}</>
  if (to === undefined) return <button type="button" className={cls} {...rest}>{body}</button>
  const kind = classifyUrl(to)
  if (kind === 'external') return <a className={cls} href={to} target="_blank" rel="noopener noreferrer" {...rest}>{body}</a>
  return <Link className={cls} to={to} {...rest}>{body}</Link>
}

export function SampleNote({ children = SAMPLE_NOTICE }) {
  return <p className="lux-sample"><Ico name="tag" size={15} /><span>{children}</span></p>
}

export function CtaBand({ title, text, children, scene = 'villa', tone = 'night' }) {
  return (
    <section className="lux-cta" aria-label={title}>
      <Scene name={scene} tone={tone} className="lux-cta-bg" />
      <div className="lux-hero-shade" aria-hidden="true" />
      <Wrap className="lux-cta-inner">
        <div>
          <h2>{title}</h2>
          {text && <p>{text}</p>}
        </div>
        <div className="lux-actions">{children}</div>
      </Wrap>
    </section>
  )
}

export function FeatureTile({ icon, title, text, tone = 'light' }) {
  return (
    <li className={`lux-feature lux-feature-${tone}`}>
      <span className="lux-feature-icon"><Ico name={icon} size={26} /></span>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
    </li>
  )
}

export function Chip({ icon, children }) {
  return <li className="lux-chip">{icon && <Ico name={icon} size={15} />}<span>{children}</span></li>
}

// ------------------------------------------------------------------ cards

export function DestinationCard({ d, image, to = `/locations/${d.slug}`, label }) {
  return (
    <li className="lux-card lux-card-dest">
      <Link to={to} className="lux-card-media" tabIndex={-1} aria-hidden="true">
        <Visual image={image} scene={d.scene} tone={d.tone} seed={2} />
      </Link>
      <div className="lux-card-body">
        <h3>{d.name}</h3>
        <p className="lux-card-tag">{d.tagline}</p>
        <p className="lux-card-text">{d.summary}</p>
        <Btn to={to} tone="outline" size="sm" icon="arrow" aria-label={label ?? `Explore ${d.name}`}>Explore</Btn>
      </div>
    </li>
  )
}

export function VehicleCard({ v, mode, bookTo, compact = false }) {
  return (
    <li className="lux-card lux-card-car" data-vehicle={v.id}>
      <div className="lux-card-media"><CarArt kind={v.kind} color={v.color} /></div>
      <div className="lux-card-body">
        <p className="lux-card-tag">{v.label}</p>
        <h3>{v.name}</h3>
        <ul className="lux-specs" aria-label={`${v.name} details`}>
          <Chip icon="users">{v.seats} seats</Chip>
          <Chip icon="bag">{v.bags} bags</Chip>
          <Chip icon="fuel">{v.fuel}</Chip>
          <Chip icon="gear">{v.gear}</Chip>
        </ul>
        {v.spec && !compact && mode === 'luxury' && <ul className="lux-checks">{v.spec.map((s) => <li key={s}><Ico name="check" size={15} />{s}</li>)}</ul>}
        <div className="lux-card-foot">
          <p className="lux-price"><span>From</span> {money(v.perDay)}<small> / day*</small></p>
          <Btn to={bookTo ?? `/book-now/car?mode=${mode ?? 'rental'}&vehicle=${v.id}`} tone="gold" size="sm" aria-label={`Book ${v.name}`}>Book Now</Btn>
        </div>
      </div>
    </li>
  )
}

export function TourCard({ t, image }) {
  return (
    <li className="lux-card lux-card-tour" data-tour={t.slug}>
      <Link to={`/tours/${t.slug}`} className="lux-card-media" tabIndex={-1} aria-hidden="true">
        <Visual image={image} scene={t.scene} tone={t.tone} seed={3} />
        {!t.custom && <span className="lux-badge">{t.days} Days / {t.nights} Nights</span>}
      </Link>
      <div className="lux-card-body">
        <p className="lux-card-tag">{t.category}</p>
        <h3><Link to={`/tours/${t.slug}`}>{t.title}</Link></h3>
        <p className="lux-card-text">{t.summary}</p>
        <div className="lux-card-foot">
          <p className="lux-price">{t.custom ? 'Priced to your plan' : <><span>From</span> {money(t.from)}<small> / person*</small></>}</p>
          <Btn to={t.custom ? '/request-a-quote?service=tour&about=Customized+tour' : `/book-now/tour?tour=${t.slug}`} tone="gold" size="sm" aria-label={`${t.custom ? 'Request a quote for' : 'Book'} ${t.title}`}>
            {t.custom ? 'Get a Quote' : 'Book Tour'}
          </Btn>
        </div>
      </div>
    </li>
  )
}

export function ServiceCard({ s, to = `/services/${s.slug}` }) {
  return (
    <li className="lux-card lux-card-service" data-service={s.slug}>
      <Link to={to} className="lux-card-media" tabIndex={-1} aria-hidden="true">
        <Visual scene={s.scene} tone={s.tone} seed={4} />
        <span className="lux-card-icon"><Ico name={s.icon} size={22} /></span>
      </Link>
      <div className="lux-card-body">
        <h3>{s.title}</h3>
        <p className="lux-card-text">{s.summary}</p>
        <Btn to={to} tone="outline" size="sm" icon="arrow" aria-label={`View details of ${s.title}`}>View Details</Btn>
      </div>
    </li>
  )
}

export function StayCard({ stay, dest, index }) {
  const query = new URLSearchParams({ destination: dest.name, stay: stay.name }).toString()
  return (
    <li className="lux-card lux-card-stay">
      <div className="lux-card-media"><Scene name="villa" tone={['day', 'dusk', 'gold'][index % 3]} seed={index + 3} /></div>
      <div className="lux-card-body">
        <p className="lux-card-tag">{stay.type} &middot; sleeps {stay.sleeps}</p>
        <h3>{stay.name}</h3>
        <ul className="lux-checks">{stay.features.map((f) => <li key={f}><Ico name="check" size={15} />{f}</li>)}</ul>
        <div className="lux-card-foot">
          <p className="lux-price"><span>From</span> {money(stay.from)}<small> / night*</small></p>
          <Btn to={`/book-now?${query}`} tone="gold" size="sm" aria-label={`Book ${stay.name}`}>Book Stay</Btn>
        </div>
      </div>
    </li>
  )
}

export function CardGrid({ children, label, className = '' }) {
  return <ul className={`lux-grid ${className}`.trim()} aria-label={label}>{children}</ul>
}

// ------------------------------------------------------------------ gallery with a large view

// items: [{ caption, image } or { caption, scene, tone, seed }]
export function Gallery({ items, label = 'Gallery' }) {
  const [open, setOpen] = useState(null)
  const dialog = useRef(null)
  const trigger = useRef(null)
  const count = items.length

  useEffect(() => {
    const el = dialog.current
    if (!el) return
    if (open !== null && !el.open) el.showModal?.()
    if (open === null && el.open) el.close?.()
  }, [open])

  const step = (by) => setOpen((i) => (i + by + count) % count)
  const onKey = (event) => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1) }
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1) }
  }
  const current = open === null ? null : items[open]
  return (
    <>
      <ul className={count === 5 ? 'lux-gallery lux-gallery-mosaic' : 'lux-gallery'} aria-label={label}>
        {items.map((item, i) => (
          <li key={`${item.caption}-${i}`} className={count === 5 && i === 0 ? 'lux-gallery-wide' : undefined}>
            <button type="button" onClick={(e) => { trigger.current = e.currentTarget; setOpen(i) }} aria-label={`Open picture: ${item.caption}`}>
              <Visual image={item.image} scene={item.scene} tone={item.tone} seed={item.seed} car={item.car} />
              <span className="lux-gallery-cap">{item.caption}</span>
            </button>
          </li>
        ))}
      </ul>
      <dialog ref={dialog} className="lux-lightbox" aria-label={`${label} viewer`} onKeyDown={onKey}
        onClose={() => { setOpen(null); trigger.current?.focus?.() }} onClick={(e) => { if (e.target === dialog.current) setOpen(null) }}>
        {current && (
          <div className="lux-lightbox-inner">
            <div className="lux-lightbox-pic"><Visual image={current.image} scene={current.scene} tone={current.tone} seed={current.seed} car={current.car} /></div>
            <p className="lux-lightbox-cap" aria-live="polite">{current.caption} <span>({open + 1} of {count})</span></p>
            <button type="button" className="lux-lightbox-btn lux-lb-prev" onClick={() => step(-1)} aria-label="Previous picture"><Ico name="left" /></button>
            <button type="button" className="lux-lightbox-btn lux-lb-next" onClick={() => step(1)} aria-label="Next picture"><Ico name="right" /></button>
            <button type="button" className="lux-lightbox-btn lux-lb-close" onClick={() => setOpen(null)} aria-label="Close viewer"><Ico name="close" /></button>
          </div>
        )}
      </dialog>
    </>
  )
}

// A line of icon + text, used for the "why choose us" and driver features.
export function IconList({ items, tone = 'light' }) {
  return (
    <ul className="lux-features">
      {items.map(([icon, title, text]) => <FeatureTile key={title} icon={icon} title={title} text={text} tone={tone} />)}
    </ul>
  )
}
