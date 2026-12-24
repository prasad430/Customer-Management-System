import { useState } from 'react'
import { useSession } from '../../auth.js'
import { SearchIcon } from '../../Icons.jsx'
import { isHeroButton, isSignInMenu } from '../../menuRoles.js'
import { navigate } from '../../router.jsx'
import { classifyUrl } from '../../safeUrl.js'
import { SITE_NAME } from '../../siteInfo.js'
import BlockList, { BlockButton, Facts, Paragraphs, Slides } from './Blocks.jsx'
import RichText from './RichText.jsx'
import { MenuLink } from './SiteHeader.jsx'
import SiteArt from './SiteArt.jsx'

// Search finds a place by its menu entry (Shimla, Delhi, ...) and goes there.
function useDestinationSearch(menus) {
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('')

  const submit = (event) => {
    event.preventDefault()
    const needle = query.trim().toLowerCase()
    if (!needle) return setMessage('Type a place to look for.')
    const found = menus.find((m) => m.style === 'link' && classifyUrl(m.menu_url) !== 'unsafe'
      && m.menu_name.toLowerCase().includes(needle))
    if (!found) return setMessage(`Nothing found for “${query.trim()}”.`)
    setMessage('')
    if (classifyUrl(found.menu_url) === 'internal') navigate(found.menu_url)
    else window.location.assign(found.menu_url)
  }
  const change = (value) => { setQuery(value); setMessage('') }
  return { query, message, submit, change }
}

export default function Hero({ menus, content = { blocks: [], ready: true } }) {
  const search = useDestinationSearch(menus)
  const signedIn = Boolean(useSession()) // then Login and Register are not offered
  // the menus the bar shows as buttons, and About; one the bar shows as a plain link is an orange button here
  const buttons = menus.filter((m) => isHeroButton(m) && !(signedIn && isSignInMenu(m))).map((m) => (m.style === 'link' ? { ...m, style: 'accent' } : m))

  // the published "Page heading" block of the home page; without one, the built-in heading and drawing
  const here = content.blocks.filter((b) => !b.page_key)
  const hero = here.find((b) => b.section_type === 'hero')
  const rest = here.filter((b) => b !== hero)
  const slides = hero ? [hero.background_image, ...hero.images].filter(Boolean) : []
  const pending = content.ready ? '' : ' site-pending'
  const title = hero?.title || SITE_NAME // the site name gets its first word in the accent colour
  const kicker = hero ? hero.subtitle : 'Introducing'
  const more = hero && (hero.body || hero.price || hero.details.length > 0)

  return (
    <>
    <section className="site-hero" aria-labelledby="site-hero-title">
      <SiteArt />
      {slides.length > 0 && <Slides images={slides} />}
      <div className="site-hero-card">
        {kicker && <p className={`site-hero-kicker${pending}`}>{kicker}</p>}
        <h1 id="site-hero-title" className={pending.trim() || undefined}>
          {title === SITE_NAME ? <><span className="site-hero-accent">{SITE_NAME.split(' ')[0]}</span> {SITE_NAME.split(' ').slice(1).join(' ')}</> : title}
        </h1>
        {hero?.description && <Paragraphs text={hero.description} className="site-hero-text" />}
        <form className="site-search" role="search" onSubmit={search.submit}>
          <input
            type="search" value={search.query} onChange={(e) => search.change(e.target.value)}
            placeholder="Search villas, locations..." aria-label="Search villas and locations"
          />
          <button type="submit"><SearchIcon size={16} />Search</button>
        </form>
        {search.message && <p className="site-search-note" role="status">{search.message}</p>}
        {(buttons.length > 0 || hero?.button_url) && (
          <div className="site-hero-actions">
            {hero?.button_url && <BlockButton block={hero} />}
            {buttons.map((m) => <MenuLink key={m.menu_id} menu={m} path="/" />)}
          </div>
        )}
      </div>
    </section>
    {(more || rest.length > 0) && (
      <div className="site-page site-home-blocks has-blocks">
        {more && <div className="site-block"><RichText text={hero.body} /><Facts block={hero} /></div>}
        <BlockList blocks={rest} />
      </div>
    )}
    </>
  )
}
