import { useState } from 'react'
import * as api from '../../../api.js'
import { PlusIcon, SearchIcon } from '../../../Icons.jsx'
import { announceMenuChange } from '../../../menuSync.js'
import { Link, navigate } from '../../../router.jsx'
import { groupOf, isCategoryPage, LISTINGS, menuOf } from '../../../sections.js'
import ConfirmDelete from '../ConfirmDelete.jsx'
import ItemEditor from './ItemEditor.jsx'
import { ContentBadges, formatDate, needsPublishing, Pager, pictureOf, plural, Segmented } from './shared.jsx'

const PER_PAGE = 12
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Published' },
  { value: 'draft', label: 'Draft' },
  { value: 'inactive', label: 'Inactive' },
]
const matches = (item, filter) => filter === 'all'
  || (filter === 'live' && item.status === 'published' && item.visible)
  || (filter === 'draft' && needsPublishing(item))
  || (filter === 'inactive' && !item.visible)

const previewPath = (item) => `/admin/content/preview?section=${item.section_name}&item=${item.content_id}`

// The locations, cars, tours or services of one section, as cards.
export default function ListingsView({ section, data, change, addNow, notify, onUnauthorized, reload }) {
  const settings = LISTINGS[section.id]
  const [editing, setEditing] = useState(() => (addNow ? { item: null } : null))
  const [deleting, setDeleting] = useState(null)
  const [withImages, setWithImages] = useState(true)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [group, setGroup] = useState('all') // the city or vehicle subcategory being managed
  const [page, setPage] = useState(1)

  const items = data.content.filter((b) => b.section_name === section.id && b.section_type === 'item')
  const parent = menuOf(section, data.menus)
  const waiting = items.filter(needsPublishing)
  const needle = query.trim().toLowerCase()
  const narrowed = Boolean(needle) || filter !== 'all' || group !== 'all'
  const groups = settings.group
  const inGroup = (i) => group === 'all' || groupOf(section.id, i) === group
  const found = items.filter((i) => matches(i, filter) && inGroup(i) && (!needle
    || [i.title, i.subtitle, i.description, i.slug, i.price, ...Object.values(i.attributes)].join(' ').toLowerCase().includes(needle)))
  const pageCount = Math.max(1, Math.ceil(found.length / PER_PAGE))
  const shownPage = Math.min(page, pageCount)
  const shown = found.slice((shownPage - 1) * PER_PAGE, shownPage * PER_PAGE)

  // a published listing has its entry in the navigation bar, so that is read again too
  const act = async (action, success) => {
    setBusy(true)
    const outcome = await change(action, success)
    setBusy(false)
    announceMenuChange()
    return outcome
  }
  const move = (item, step) => {
    const ids = items.map((i) => i.content_id)
    const from = ids.indexOf(item.content_id)
    ;[ids[from], ids[from + step]] = [ids[from + step], ids[from]]
    return act(() => api.orderContent(ids), `Moved “${item.title}” ${step < 0 ? 'up' : 'down'}.`)
  }
  const closeEditor = () => {
    setEditing(null)
    if (addNow) window.history.replaceState({}, '', window.location.pathname + window.location.search.replace(/&add=1\b/, ''))
  }
  const saved = async (item, what) => {
    closeEditor()
    notify('success', what === 'publish' ? `${item.title} saved and published.` : 'Draft saved. Publish it to show it on the website.')
    announceMenuChange()
    if (what === 'preview') navigate(previewPath(item))
    await change(() => Promise.resolve())
  }
  const askDelete = (item) => { setWithImages(true); setDeleting(item) }
  const confirmDelete = async () => {
    await act(() => api.deleteContent(deleting.content_id, withImages), `${deleting.title} deleted.`)
    setDeleting(null)
  }

  return (
    <>
      {groups && (
        <div className="cms-groups">
          <Segmented label={`${groups.label} of ${section.name}`} value={group} onChange={(v) => { setGroup(v); setPage(1) }}
            options={[{ value: 'all', label: `${groups.all} (${items.length})` },
              ...groups.options.map((o) => ({ value: o, label: `${o} (${items.filter((i) => groupOf(section.id, i) === o).length})` }))]} />
        </div>
      )}
      <div className="menu-toolbar">
        <Segmented label="Filter by status" options={FILTERS} value={filter} onChange={(v) => { setFilter(v); setPage(1) }} />
        <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <SearchIcon size={18} />
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }}
            placeholder={`Search ${settings.noun}s...`} aria-label="Search listings" />
        </form>
      </div>
      <div className="cms-page-actions">
        <button type="button" className="btn btn-save" onClick={() => setEditing({ item: null })}>
          <PlusIcon size={16} />{settings.add}
        </button>
      </div>

      {waiting.length > 0 && (
        <div className="cms-unpublished" role="status">
          <p>
            <strong>{waiting.length === 1 ? '1 change is' : `${waiting.length} changes are`} saved but not on the website yet.</strong>{' '}
            Visitors see a {settings.noun} only after it is published.
          </p>
          <button type="button" className="btn btn-save" disabled={busy}
            onClick={() => act(async () => { for (const item of waiting) await api.publishContent(item.content_id) },
              `${waiting.length === 1 ? 'The change is' : 'All changes are'} published.`)}>
            Publish all changes ({waiting.length})
          </button>
        </div>
      )}

      {!items.length && <p className="list-status">No {settings.noun}s yet. Choose “{settings.add}”.</p>}
      {items.length > 0 && !found.length && <p className="list-status">No {settings.noun}s match.</p>}

      <ul className="cms-listings" aria-label={`${section.name} listings`}>
        {shown.map((item) => {
          const index = items.indexOf(item)
          const name = item.title
          const picture = pictureOf(item)
          return (
            <li key={item.content_id} className="cms-section-card" data-item={item.slug}>
              {picture
                ? <img src={picture.url} alt="" className="cms-section-picture" />
                : <div className="cms-section-picture cms-no-picture" aria-hidden="true">No image</div>}
              <div className="cms-section-body">
                <h3>{name}</h3>
                <ContentBadges block={item} />
                <p className="cms-meta">{item.url}{item.price && <> · {item.price}</>}</p>
                {groups && !isCategoryPage(section.id, item) && (
                  <p className="cms-meta" data-group>
                    {groups.label}: <strong>{groupOf(section.id, item) || 'Not set'}</strong>
                    {section.id === 'location' && item.attributes?.kind === 'attraction' && ' · Attraction'}
                  </p>
                )}
                <p className="cms-meta">
                  {item.in_menu && <>In the menu · </>}{plural(item.images.length, 'image')} · updated {formatDate(item.updated_at)}
                </p>
                <div className="cms-row-actions">
                  <button type="button" className="btn btn-edit" disabled={busy} onClick={() => setEditing({ item })}
                    aria-label={`Edit ${name}`}>Edit</button>
                  <Link to={previewPath(item)} className="btn btn-ghost" aria-label={`Preview ${name}`}>Preview</Link>
                  {needsPublishing(item) && (
                    <button type="button" className="btn btn-save" disabled={busy} aria-label={`Publish ${name}`}
                      onClick={() => act(() => api.publishContent(item.content_id), `“${name}” published.`)}>Publish</button>
                  )}
                  {item.status === 'published' && (
                    <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`Unpublish ${name}`}
                      onClick={() => act(() => api.unpublishContent(item.content_id), `“${name}” is no longer on the website.`)}>Unpublish</button>
                  )}
                  <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${item.visible ? 'Deactivate' : 'Activate'} ${name}`}
                    onClick={() => act(() => api.setContentVisibility(item.content_id, !item.visible),
                      `“${name}” is now ${item.visible ? 'inactive' : 'active'}.`)}>
                    {item.visible ? 'Deactivate' : 'Activate'}
                  </button>
                  <button type="button" className="btn btn-ghost" disabled={busy || narrowed || index === 0}
                    onClick={() => move(item, -1)} aria-label={`Move ${name} up`}>↑</button>
                  <button type="button" className="btn btn-ghost" disabled={busy || narrowed || index === items.length - 1}
                    onClick={() => move(item, 1)} aria-label={`Move ${name} down`}>↓</button>
                  <button type="button" className="btn btn-danger" disabled={busy} onClick={() => askDelete(item)}
                    aria-label={`Delete ${name}`}>Delete</button>
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      <Pager page={shownPage} pages={pageCount} onPage={setPage} />
      <p className="list-footer" aria-live="polite">{plural(items.length, settings.noun)}</p>

      {editing && (
        <ItemEditor item={editing.item} section={section} parent={parent} group={group === 'all' ? '' : group} notify={notify} onUnauthorized={onUnauthorized}
          onSaved={saved} onClose={(stored) => { closeEditor(); if (stored) { announceMenuChange(); reload() } }} />
      )}
      {deleting && (
        <ConfirmDelete title={`Delete ${deleting.title}?`} confirmLabel="Delete" busy={busy}
          onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
          <strong>{deleting.title}</strong> and its page are removed from the website at once
          {deleting.menu_id || deleting.in_menu ? ', and so is its entry in the navigation bar' : ''}. This cannot be undone.
          <label className="cms-check">
            <input type="checkbox" checked={withImages} onChange={(e) => setWithImages(e.target.checked)} />
            Also delete its images that nothing else uses
          </label>
        </ConfirmDelete>
      )}
    </>
  )
}
