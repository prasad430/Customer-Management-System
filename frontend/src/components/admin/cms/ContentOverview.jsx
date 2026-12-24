import { useState } from 'react'
import * as api from '../../../api.js'
import { GridIcon, SearchIcon } from '../../../Icons.jsx'
import { Link } from '../../../router.jsx'
import { isListing, LISTINGS, SECTIONS } from '../../../sections.js'
import ConfirmDelete from '../ConfirmDelete.jsx'
import {
  formatDate, lastUpdated, loadContentAndMenus, LoadState, needsPublishing, pictureOf, plural, Segmented, useAdminData,
} from './shared.jsx'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Published' },
  { value: 'waiting', label: 'To publish' },
  { value: 'empty', label: 'No content' },
]

function describe(blocks) {
  if (!blocks.length) return { key: 'empty', label: 'No content yet (built-in text shows)', tone: 'hidden' }
  const waiting = blocks.filter(needsPublishing).length
  if (waiting) return { key: 'waiting', label: `${plural(waiting, 'change')} to publish`, tone: 'changed' }
  return { key: 'live', label: 'Published', tone: 'live' }
}

// Every section of the website, with what is in it.
export default function ContentOverview({ notify, onUnauthorized }) {
  const { data, error, reload, change } = useAdminData(loadContentAndMenus, notify, onUnauthorized)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [deleting, setDeleting] = useState(null)
  const [busy, setBusy] = useState(false)

  const needle = query.trim().toLowerCase()
  const sections = SECTIONS.map((section) => {
    const blocks = (data?.content ?? []).filter((b) => b.section_name === section.id)
    return { section, blocks, state: describe(blocks) }
  })
  const shown = sections.filter(({ section, blocks, state }) => (filter === 'all' || state.key === filter
    || (filter === 'live' && blocks.some((b) => b.status === 'published') && state.key !== 'empty'))
    && (!needle || [section.name, ...blocks.flatMap((b) => [b.title, b.subtitle, b.description])].join(' ').toLowerCase().includes(needle)))

  const removeAll = async () => {
    setBusy(true)
    await change(async () => {
      for (const block of deleting.blocks) await api.deleteContent(block.content_id)
    }, `All page content of ${deleting.section.name} deleted.`)
    setBusy(false)
    setDeleting(null)
  }

  return (
    <section className="glass panel list-card cms" aria-labelledby="cms-title">
      <div className="list-header menu-header">
        <span className="list-header-icon"><GridIcon size={30} /></span>
        <h2 id="cms-title" tabIndex={-1}>Content Management</h2>
        <div className="menu-header-actions">
          <Link to="/admin/content/images" className="btn btn-add">Image library</Link>
        </div>
      </div>

      <div className="menu-toolbar">
        <Segmented label="Filter sections" options={FILTERS} value={filter} onChange={setFilter} />
        <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <SearchIcon size={18} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sections..." aria-label="Search sections" />
        </form>
      </div>

      <LoadState data={data} error={error} reload={reload} what="content" />
      {data && !shown.length && <p className="list-status">No sections match.</p>}

      {data && (
        <ul className="cms-sections">
          {shown.map(({ section, blocks, state }) => {
            const picture = blocks.map(pictureOf).find(Boolean)
            const settings = LISTINGS[section.id]
            const pageBlocks = blocks.filter((b) => !isListing(b))
            return (
              <li key={section.id} className="cms-section-card" data-section={section.id}>
                {picture
                  ? <img src={picture.url} alt="" className="cms-section-picture" />
                  : <div className="cms-section-picture cms-no-picture" aria-hidden="true">No image</div>}
                <div className="cms-section-body">
                  <h3>{section.name}</h3>
                  <span className={`cms-badge cms-badge-${state.tone}`}>{state.label}</span>
                  <p className="cms-meta">
                    {settings && <>{plural(blocks.length - pageBlocks.length, settings.noun)} · </>}
                    {plural(pageBlocks.length, 'block')}
                    {blocks.length > 0 && <> · updated {formatDate(lastUpdated(blocks))}</>}
                  </p>
                  <div className="cms-row-actions">
                    <Link to={`/admin/content?section=${section.id}`} className="btn btn-edit" aria-label={`Edit ${section.name}`}>Edit</Link>
                    <Link to={`/admin/content?section=${section.id}&add=1`} className="btn btn-ghost" aria-label={settings ? `${settings.add} (${section.name})` : `Add content to ${section.name}`}>
                      {settings ? settings.add : 'Add content'}
                    </Link>
                    <Link to={`/admin/content/images?section=${section.id}`} className="btn btn-ghost" aria-label={`Manage images of ${section.name}`}>Manage images</Link>
                    {pageBlocks.length > 0 && (
                      <button type="button" className="btn btn-danger" onClick={() => setDeleting({ section, blocks: pageBlocks })}
                        aria-label={`Delete all content of ${section.name}`}>Delete</button>
                    )}
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {deleting && (
        <ConfirmDelete title={`Delete all content of ${deleting.section.name}?`} confirmLabel="Delete content" busy={busy}
          onConfirm={removeAll} onCancel={() => setDeleting(null)}>
          {plural(deleting.blocks.length, 'content block')} will be removed, published ones included, and the
          website’s built-in text shows again. {LISTINGS[deleting.section.id] ? 'Listings, menus' : 'Menus'} and images are kept.
          This cannot be undone.
        </ConfirmDelete>
      )}
    </section>
  )
}
