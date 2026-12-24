import { useState } from 'react'
import * as api from '../../../api.js'
import { GridIcon, PlusIcon, SearchIcon } from '../../../Icons.jsx'
import { routeOf } from '../../../menuRoles.js'
import { announceMenuChange } from '../../../menuSync.js'
import { MAX_NAME } from '../../../menuValidation.js'
import { Link, navigate } from '../../../router.jsx'
import { blockTypeLabel, isListing, listingAt, LISTINGS, menuOf, subPages } from '../../../sections.js'
import { BUILT_IN_PAGES } from '../../../siteRoutes.js'
import ConfirmDelete from '../ConfirmDelete.jsx'
import Modal from '../Modal.jsx'
import BlockEditor from './BlockEditor.jsx'
import ListingsView from './ListingsView.jsx'
import {
  blockName, ContentBadges, formatDate, loadContentAndMenus, LoadState, needsPublishing, PAGE_SIZE, Pager, pictureOf,
  plural, Segmented, useAdminData,
} from './shared.jsx'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'live', label: 'Published' },
  { value: 'waiting', label: 'To publish' },
  { value: 'hidden', label: 'Hidden' },
]
const matchesFilter = (block, filter) => filter === 'all'
  || (filter === 'live' && block.status === 'published')
  || (filter === 'waiting' && needsPublishing(block))
  || (filter === 'hidden' && !block.visible)

function NameDialog({ title, label, start = '', confirm, onSave, onCancel }) {
  const [name, setName] = useState(start)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    const value = name.replace(/\s+/g, ' ').trim()
    if (!value) return setError('Enter a name.')
    setBusy(true)
    const failure = await onSave(value)
    if (failure) { setError(failure); setBusy(false) }
    return undefined
  }
  return (
    <Modal title={title} titleId="cms-name-title" onClose={busy ? () => {} : onCancel}>
      <form onSubmit={submit} noValidate className="menu-form">
        <div className="field">
          <label htmlFor="cms-name">{label}</label>
          <input id="cms-name" type="text" className="cms-input" data-autofocus maxLength={MAX_NAME} value={name}
            onChange={(e) => { setName(e.target.value); setError(null) }} />
          {error && <span className="field-error" role="alert">{error}</span>}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="btn btn-save" disabled={busy}>{busy ? 'Saving…' : confirm}</button>
        </div>
      </form>
    </Modal>
  )
}

const TABS = [{ value: 'listings', label: 'Listings' }, { value: 'content', label: 'Page content' }]

// The content of one section: its listings (Location, Car, Tour, Services), and its pages with the
// blocks of the chosen one.
export default function SectionView({ section, pageKey, tab, addNow, notify, onUnauthorized }) {
  const { data, error, reload, change } = useAdminData(loadContentAndMenus, notify, onUnauthorized)
  const listed = Boolean(LISTINGS[section.id])
  const listings = listed && tab !== 'content'
  const [editing, setEditing] = useState(() => (addNow && !listings ? { block: null } : null))
  const [deleting, setDeleting] = useState(null) // a block, or 'page'
  const [renaming, setRenaming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(1)

  const menus = data?.menus ?? []
  const inSection = (data?.content ?? []).filter((b) => b.section_name === section.id)
  const content = inSection.filter((b) => !isListing(b))
  const pages = subPages(section.id, menus)
  // content of a page whose menu was deleted: still listed, so it can be removed
  const orphans = data
    ? [...new Set(content.map((b) => b.page_key))].filter((key) => key && !pages.some((m) => m.menu_id === key))
    : []
  const current = pages.find((m) => m.menu_id === pageKey)
  const parent = menuOf(section, menus)
  // Services opens without a menu, but only the navigation bar leads visitors to it, so it is offered like a page that needs one
  const needsMenu = data && !parent && (!BUILT_IN_PAGES[section.route] || section.id === 'services')
  const pageName = current ? current.menu_name : pageKey ? 'Page without a menu' : `${section.name} (main page)`
  // a menu page that is a listing's page: its name, pictures and text are edited with the listing
  const listing = current ? listingAt(routeOf(current), inSection) : null

  const blocks = content.filter((b) => b.page_key === pageKey)
  const needle = query.trim().toLowerCase()
  const narrowed = Boolean(needle) || filter !== 'all'
  const found = blocks.filter((b) => matchesFilter(b, filter) && (!needle
    || [b.title, b.subtitle, b.description, b.body, blockTypeLabel(b.section_type)].join(' ').toLowerCase().includes(needle)))
  const pageCount = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  const shownPage = Math.min(page, pageCount)
  const rows = found.slice((shownPage - 1) * PAGE_SIZE, shownPage * PAGE_SIZE)
  const waiting = blocks.filter(needsPublishing).length
  const hasHero = blocks.some((b) => b.section_type === 'hero')
  const defaultType = listing ? 'text' : !hasHero ? 'hero' : ['tour', 'services'].includes(section.id) && !pageKey ? 'card' : 'text'

  const address = `/admin/content?section=${section.id}${listed ? '&tab=content' : ''}`
  const goTo = (key) => navigate(`${address}${key ? `&page=${encodeURIComponent(key)}` : ''}`)
  const closeEditor = () => {
    setEditing(null)
    if (addNow) window.history.replaceState({}, '', window.location.pathname + window.location.search.replace(/&add=1\b/, ''))
  }
  const previewPath = (key) => `/admin/content/preview?section=${section.id}&page=${encodeURIComponent(key)}`

  const act = async (action, success) => {
    setBusy(true)
    const outcome = await change(action, success)
    setBusy(false)
    return outcome
  }
  const move = (block, step) => {
    const ids = blocks.map((b) => b.content_id)
    const from = ids.indexOf(block.content_id)
    ;[ids[from], ids[from + step]] = [ids[from + step], ids[from]]
    return act(() => api.orderContent(ids), `Moved “${blockName(block)}” ${step < 0 ? 'up' : 'down'}.`)
  }
  const saved = async (block, what) => {
    closeEditor()
    notify('success', what === 'publish' ? 'Saved and published.' : 'Draft saved. Publish it to show it on the website.')
    if (what === 'preview') navigate(previewPath(block.page_key))
    await change(() => Promise.resolve())
  }

  const confirmDelete = async () => {
    if (deleting === 'page') {
      const outcome = await act(async () => {
        // the menu first: if the server refuses it, no content is lost
        if (current) await api.deleteMenu(current.menu_id)
        for (const block of blocks) await api.deleteContent(block.content_id)
      }, `${current ? current.menu_name : 'The page’s content'} deleted.`)
      setDeleting(null)
      if (outcome.ok) { announceMenuChange(); goTo('') }
      return
    }
    await act(() => api.deleteContent(deleting.content_id), `“${blockName(deleting)}” deleted.`)
    setDeleting(null)
  }

  const saveName = async (name) => {
    const outcome = await change(() => api.updateMenu(current.menu_id, { menu_name: name }), `Renamed to ${name}.`)
    if (!outcome.ok) return outcome.error
    announceMenuChange()
    setRenaming(false)
    return null
  }

  return (
    <section className="glass panel list-card cms" aria-labelledby="cms-title">
      <p className="cms-back"><Link to="/admin/content">← All sections</Link></p>
      <div className="list-header menu-header">
        <span className="list-header-icon"><GridIcon size={30} /></span>
        <h2 id="cms-title" tabIndex={-1}>{section.name} content</h2>
        <div className="menu-header-actions">
          <Link to={`/admin/content/images?section=${section.id}`} className="btn btn-add">Manage images</Link>
          {!listings && (
            <button type="button" className="btn btn-add" onClick={() => setEditing({ block: null })} disabled={!data}>
              <PlusIcon size={16} />Add content
            </button>
          )}
        </div>
      </div>

      {listed && (
        <div className="cms-tabs">
          <Segmented label={`${section.name} screens`} options={TABS} value={listings ? 'listings' : 'content'}
            onChange={(v) => navigate(v === 'content' ? address : `/admin/content?section=${section.id}`)} />
        </div>
      )}
      <LoadState data={data} error={error} reload={reload} what="content" />

      {needsMenu && (
        <div className="cms-note" role="note">
          No menu leads to {section.route} yet, so visitors cannot reach this page.
          <button type="button" className="btn btn-ghost" disabled={busy}
            onClick={async () => {
              const outcome = await act(() => api.createMenu({ menu_name: section.name, menu_url: section.route, status: 'active', style: 'link' }),
                `${section.name} added to the navigation bar.`)
              if (outcome.ok) announceMenuChange()
            }}>
            Add the {section.name} menu
          </button>
        </div>
      )}
      {data && listings && (
        <ListingsView section={section} data={data} change={change} reload={reload} addNow={addNow}
          notify={notify} onUnauthorized={onUnauthorized} />
      )}

      {data && !listings && (
        <>
          {(pages.length > 0 || orphans.length > 0) && (
            <div className="cms-pages">
              <label htmlFor="cms-page">Page</label>
              <select id="cms-page" className="cms-input" value={pageKey} onChange={(e) => { setPage(1); goTo(e.target.value) }}>
                <option value="">{section.name} (main page)</option>
                {pages.map((m) => <option key={m.menu_id} value={m.menu_id}>{m.menu_name}{m.status === 'inactive' ? ' (inactive menu)' : ''}</option>)}
                {orphans.map((key, i) => <option key={key} value={key}>Page without a menu {orphans.length > 1 ? i + 1 : ''}</option>)}
              </select>
              {current && !listing && <button type="button" className="btn btn-ghost" onClick={() => setRenaming(true)}>Rename</button>}
              {pageKey && !listing && (
                <button type="button" className="btn btn-danger" onClick={() => setDeleting('page')}>
                  Delete {section.item ?? 'page'}
                </button>
              )}
            </div>
          )}

          {listing && (
            <p className="cms-note" role="note">
              This page belongs to the listing “{listing.title}”. Edit its name, pictures and text under Listings; what
              you add here is shown below them.
            </p>
          )}

          <div className="menu-toolbar">
            <Segmented label="Filter content" options={FILTERS} value={filter} onChange={(v) => { setFilter(v); setPage(1) }} />
            <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
              <SearchIcon size={18} />
              <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }}
                placeholder="Search content..." aria-label="Search content" />
            </form>
          </div>

          <div className="cms-page-actions">
            <Link to={previewPath(pageKey)} className="btn btn-ghost">Preview page</Link>
            <button type="button" className="btn btn-save" disabled={busy || !waiting}
              onClick={() => act(() => api.publishPage(section.id, pageKey), `${pageName} published.`)}>
              Publish all changes{waiting ? ` (${waiting})` : ''}
            </button>
          </div>

          {!blocks.length && !listing && (
            <p className="list-status">
              Nothing here yet, so the website shows its built-in text. Choose “Add content” to replace it.
            </p>
          )}
          {blocks.length > 0 && !found.length && <p className="list-status">No content matches.</p>}

          <ul className="cms-blocks" aria-label={`Content of ${pageName}`}>
            {rows.map((block) => {
              const index = blocks.indexOf(block)
              const name = blockName(block)
              const picture = pictureOf(block)
              return (
                <li key={block.content_id} className="cms-block">
                  {picture
                    ? <img src={picture.url} alt="" className="cms-thumb" />
                    : <div className="cms-thumb cms-no-picture" aria-hidden="true">No image</div>}
                  <div className="cms-block-text">
                    <h3>{name}</h3>
                    <p className="cms-meta">{blockTypeLabel(block.section_type)} · updated {formatDate(block.updated_at)}</p>
                    <ContentBadges block={block} />
                  </div>
                  <div className="cms-row-actions">
                    <button type="button" className="btn btn-ghost" disabled={busy || narrowed || index === 0}
                      onClick={() => move(block, -1)} aria-label={`Move ${name} up`}>↑</button>
                    <button type="button" className="btn btn-ghost" disabled={busy || narrowed || index === blocks.length - 1}
                      onClick={() => move(block, 1)} aria-label={`Move ${name} down`}>↓</button>
                    <button type="button" className="btn btn-edit" disabled={busy} onClick={() => setEditing({ block })}
                      aria-label={`Edit ${name}`}>Edit</button>
                    <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`${block.visible ? 'Hide' : 'Show'} ${name}`}
                      onClick={() => act(() => api.setContentVisibility(block.content_id, !block.visible),
                        `“${name}” is now ${block.visible ? 'hidden' : 'visible'}.`)}>
                      {block.visible ? 'Hide' : 'Show'}
                    </button>
                    {needsPublishing(block) && (
                      <button type="button" className="btn btn-save" disabled={busy} aria-label={`Publish ${name}`}
                        onClick={() => act(() => api.publishContent(block.content_id), `“${name}” published.`)}>Publish</button>
                    )}
                    {block.status === 'published' && (
                      <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`Unpublish ${name}`}
                        onClick={() => act(() => api.unpublishContent(block.content_id), `“${name}” is no longer on the website.`)}>Unpublish</button>
                    )}
                    <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setDeleting(block)}
                      aria-label={`Delete ${name}`}>Delete</button>
                  </div>
                </li>
              )
            })}
          </ul>
          <Pager page={shownPage} pages={pageCount} onPage={setPage} />
          <p className="list-footer" aria-live="polite">{plural(blocks.length, 'block')} on this page</p>
        </>
      )}

      {editing && data && (
        <BlockEditor block={editing.block} section={section.id} pageKey={pageKey} pageName={pageName} defaultType={defaultType}
          notify={notify} onUnauthorized={onUnauthorized} onSaved={saved}
          onClose={(stored) => { closeEditor(); if (stored) reload() }} />
      )}
      {deleting && (
        <ConfirmDelete
          title={deleting === 'page' ? `Delete ${current ? current.menu_name : 'this content'}?` : 'Delete this content?'}
          confirmLabel="Delete" busy={busy} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
          {deleting === 'page'
            ? <>{current ? <><strong>{current.menu_name}</strong> is removed from the navigation bar, and </> : null}
                {plural(blocks.length, 'content block')} {blocks.length === 1 ? 'is' : 'are'} deleted. Images are kept. This cannot be undone.</>
            : <><strong>{blockName(deleting)}</strong> will be removed from the website at once. Its images stay in the
                library. This cannot be undone.</>}
        </ConfirmDelete>
      )}
      {renaming && (
        <NameDialog title={`Rename ${current.menu_name}`} label="Name" start={current.menu_name} confirm="Save"
          onSave={saveName} onCancel={() => setRenaming(false)} />
      )}
    </section>
  )
}
