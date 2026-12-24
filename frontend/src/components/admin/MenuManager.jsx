import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '../../api.js'
import { ChevronIcon, EditIcon, ListIcon, PlusIcon, SearchIcon, TrashIcon } from '../../Icons.jsx'
import { announceMenuChange } from '../../menuSync.js'
import { buildTree } from '../../menuTree.js'
import { useLatest } from '../../useLatest.js'
import { STYLES } from '../../menuValidation.js'
import ConfirmDelete from './ConfirmDelete.jsx'
import MenuForm from './MenuForm.jsx'

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]
const styleLabel = (value) => STYLES.find((s) => s.value === value)?.label ?? value
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function StatusBadge({ status }) {
  return (
    <span className={`status-badge status-${status}`}>
      <span className="status-dot" aria-hidden="true" />
      {status === 'active' ? 'Active' : 'Inactive'}
    </span>
  )
}

// One row: a main menu (with a button to fold its submenus) or a submenu (indented under its parent).
function MenuRow({ menu, isSub, open, busy, actions }) {
  const next = menu.status === 'active' ? 'Deactivate' : 'Activate'
  const kids = menu.children?.length ?? 0
  const rowClass = [menu.status === 'inactive' ? 'row-inactive' : '', isSub ? 'row-sub' : 'row-main'].filter(Boolean).join(' ')
  return (
    <tr className={rowClass} data-level={isSub ? 2 : 1}>
      <td className="num-cell">{menu.display_order}</td>
      <td className="name-cell">
        <span className="menu-name-wrap">
          {!isSub && (kids > 0
            ? (
              <button type="button" className={open ? 'fold-btn open' : 'fold-btn'} aria-expanded={open}
                aria-label={`${open ? 'Collapse' : 'Expand'} ${menu.menu_name}`} onClick={() => actions.toggleOpen(menu)}>
                <ChevronIcon size={16} />
              </button>
            )
            : <span className="fold-spacer" aria-hidden="true" />)}
          {isSub && <span className="sub-mark" aria-hidden="true">└</span>}
          <span>{menu.menu_name}</span>
          {!isSub && kids > 0 && <span className="child-count">{plural(kids, 'submenu')}</span>}
        </span>
      </td>
      <td className="url-cell"><code title={menu.menu_url}>{menu.menu_url}</code></td>
      <td>{styleLabel(menu.style)}</td>
      <td><StatusBadge status={menu.status} /></td>
      <td>
        <div className="actions">
          {!isSub && (
            <button type="button" className="btn btn-ghost" onClick={() => actions.addSub(menu)} disabled={busy}
              aria-label={`Add submenu to ${menu.menu_name}`}>
              <PlusIcon size={16} />Submenu
            </button>
          )}
          <button type="button" className="btn btn-edit" onClick={() => actions.edit(menu)} disabled={busy}
            aria-label={`Edit ${menu.menu_name}`}>
            <EditIcon size={16} />Edit
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => actions.toggle(menu)} disabled={busy}
            aria-label={`${next} ${menu.menu_name}`}>
            {next}
          </button>
          <button type="button" className="btn btn-danger" onClick={() => actions.remove(menu)} disabled={busy}
            aria-label={`Delete ${menu.menu_name}`}>
            <TrashIcon size={16} />Delete
          </button>
        </div>
      </td>
    </tr>
  )
}

// notify(type, message) shows a toast; onUnauthorized(message) sends the person back to sign in.
export default function MenuManager({ notify, onUnauthorized }) {
  const [menus, setMenus] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  // null, { kind: 'main' }, { kind: 'sub', parentId }, or { menu } to edit
  const [form, setForm] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [folded, setFolded] = useState(() => new Set()) // main menus whose submenus are hidden
  const alive = useRef(true)
  const failedStatus = useRef(null) // the HTTP status of the last failed change
  const latest = useLatest()

  // set again on every mount: React's development double-mount runs the cleanup once first
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  // A refused token means the session is over: say so and show the sign-in form.
  const handleFailure = useCallback((e) => {
    if (e.status === 401 || e.status === 403) {
      onUnauthorized(e.status === 401 ? e.message : 'Only administrators can manage menus.')
      return true
    }
    return false
  }, [onUnauthorized])

  const refresh = useCallback(async () => {
    const current = latest() // only the newest request's answer is shown
    setLoadError(null)
    try {
      const list = await api.getAdminMenus()
      if (current()) setMenus(list)
    } catch (e) {
      if (!handleFailure(e) && current()) setLoadError(e.message)
    } finally {
      if (current()) setLoading(false)
    }
  }, [handleFailure, latest])

  useEffect(() => { refresh() }, [refresh])

  // Runs one change. Returns an error message, or null after success (the list is reloaded).
  const change = async (action, success) => {
    failedStatus.current = null
    try {
      await action()
    } catch (e) {
      failedStatus.current = e.status ?? null
      if (handleFailure(e)) return e.message
      notify('error', e.message)
      return e.message
    }
    notify('success', success)
    announceMenuChange() // an open website tab updates at once
    await refresh()
    return null
  }

  const save = (data) => {
    const editing = form.menu
    const sub = data.parent_menu_id ? 'Submenu' : 'Menu'
    return change(
      () => (editing ? api.updateMenu(editing.menu_id, data) : api.createMenu(data)),
      `${sub} '${data.menu_name}' ${editing ? 'updated' : 'added'}.`,
    ).then((failure) => {
      if (!failure) setForm(null)
      return failure
    })
  }

  const toggle = async (menu) => {
    const status = menu.status === 'active' ? 'inactive' : 'active'
    setBusyId(menu.menu_id)
    await change(
      () => api.updateMenu(menu.menu_id, { status }),
      `${menu.parent_menu_id ? 'Submenu' : 'Menu'} '${menu.menu_name}' is now ${status}.`,
    )
    if (alive.current) setBusyId(null)
  }

  const confirmDelete = async () => {
    const menu = deleting
    const withSubmenus = menus.some((m) => m.parent_menu_id === menu.menu_id)
    setBusyId(menu.menu_id)
    const failure = await change(
      () => api.deleteMenu(menu.menu_id, { cascade: withSubmenus }),
      `${menu.parent_menu_id ? 'Submenu' : 'Menu'} '${menu.menu_name}' deleted.`,
    )
    if (!alive.current) return
    setBusyId(null)
    if (!failure || failedStatus.current === 404 || (failedStatus.current === null && failure.includes('not found'))) setDeleting(null) // already gone elsewhere: nothing to confirm
  }

  const toggleOpen = (menu) => setFolded((set) => {
    const next = new Set(set)
    if (next.has(menu.menu_id)) next.delete(menu.menu_id)
    else next.add(menu.menu_id)
    return next
  })

  const tree = useMemo(() => buildTree(menus), [menus])
  const needle = query.trim().toLowerCase()
  const searching = filter !== 'all' || Boolean(needle) // while narrowing the list nothing stays folded
  const matches = (m) => (filter === 'all' || m.status === filter)
    && (!needle || m.menu_name.toLowerCase().includes(needle) || m.menu_url.toLowerCase().includes(needle))
  const rows = useMemo(() => {
    const out = []
    for (const main of tree) {
      const kids = main.children.filter(matches)
      if (!matches(main) && !kids.length) continue
      const open = searching || !folded.has(main.menu_id)
      out.push({ menu: main, isSub: false, open })
      if (open) kids.forEach((kid) => out.push({ menu: kid, isSub: true, open: false }))
    }
    return out
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, filter, needle, folded])

  const mains = menus.filter((m) => !m.parent_menu_id)
  const activeCount = menus.filter((m) => m.status === 'active').length
  const subCount = menus.length - mains.length
  const anyFoldable = tree.some((m) => m.children.length)
  const allFolded = anyFoldable && tree.filter((m) => m.children.length).every((m) => folded.has(m.menu_id))
  const deletingKids = deleting ? menus.filter((m) => m.parent_menu_id === deleting.menu_id) : []
  const actions = {
    edit: (menu) => setForm({ menu }),
    addSub: (menu) => setForm({ kind: 'sub', parentId: menu.menu_id }),
    toggle, toggleOpen, remove: setDeleting,
  }

  return (
    <section className="glass panel list-card" aria-labelledby="menus-title">
      <div className="list-header menu-header">
        <span className="list-header-icon"><ListIcon size={30} /></span>
        <h2 id="menus-title" tabIndex={-1}>Menu Management</h2>
        <div className="menu-header-actions">
          <button type="button" className="btn btn-add" onClick={() => setForm({ kind: 'main' })}>
            <PlusIcon size={16} />Add Parent Menu
          </button>
          <button type="button" className="btn btn-add" onClick={() => setForm({ kind: 'sub', parentId: '' })}
            disabled={!mains.length} title={mains.length ? undefined : 'Add a parent menu first'}>
            <PlusIcon size={16} />Add Submenu
          </button>
        </div>
      </div>

      <div className="menu-toolbar">
        <div className="segmented" role="group" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" aria-pressed={filter === f.value}
              className={filter === f.value ? 'segment on' : 'segment'} onClick={() => setFilter(f.value)}>
              {f.label}
            </button>
          ))}
        </div>
        {anyFoldable && (
          <button type="button" className="btn btn-ghost fold-all"
            onClick={() => setFolded(allFolded ? new Set() : new Set(tree.filter((m) => m.children.length).map((m) => m.menu_id)))}>
            {allFolded ? 'Expand all' : 'Collapse all'}
          </button>
        )}
        <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <SearchIcon size={18} />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or URL..." aria-label="Search menus" />
        </form>
      </div>

      {loading && <div className="list-status" role="status"><span className="spinner" aria-hidden="true" />Loading menus…</div>}

      {!loading && loadError && (
        <div className="list-status" role="alert">
          <p className="field-error">{loadError}</p>
          <button type="button" className="btn btn-ghost" onClick={refresh}>Retry</button>
        </div>
      )}

      {!loading && !loadError && !menus.length && (
        <p className="list-status">No menus yet. Choose “Add Parent Menu” to create the first one.</p>
      )}

      {!loading && !loadError && menus.length > 0 && (
        <>
          <div className="table-wrap" role="region" aria-label="Menus" tabIndex={0}>
            <table className="customer-table menu-table">
              <thead>
                <tr>
                  <th scope="col"><span className="th">Order</span></th>
                  <th scope="col"><span className="th">Name</span></th>
                  <th scope="col"><span className="th">URL</span></th>
                  <th scope="col"><span className="th">Appearance</span></th>
                  <th scope="col"><span className="th">Status</span></th>
                  <th scope="col"><span className="th">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ menu, isSub, open }) => (
                  <MenuRow key={menu.menu_id} menu={menu} isSub={isSub} open={open}
                    busy={busyId === menu.menu_id} actions={actions} />
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <p className="list-status">No menus match this filter.</p>}
          <div className="list-footer">
            <span aria-live="polite">
              {plural(mains.length, 'main menu')} · {plural(subCount, 'submenu')} · {activeCount} active
            </span>
          </div>
        </>
      )}

      {form && (
        <MenuForm menu={form.menu} kind={form.kind} parentId={form.parentId} menus={menus}
          onSave={save} onCancel={() => setForm(null)} />
      )}
      {deleting && (
        <ConfirmDelete title={deleting.parent_menu_id ? 'Delete this submenu?' : 'Delete this menu?'}
          confirmLabel={deleting.parent_menu_id ? 'Delete submenu' : 'Delete menu'}
          busy={busyId === deleting.menu_id} onConfirm={confirmDelete} onCancel={() => setDeleting(null)}>
          <strong>{deleting.menu_name}</strong> ({deleting.menu_url}) will be removed from the database and
          disappear from the website.
          {deletingKids.length > 0 && (
            <> Its {plural(deletingKids.length, 'submenu')} ({deletingKids.map((k) => k.menu_name).join(', ')}) will be deleted with it.</>
          )}{' '}
          This cannot be undone.
        </ConfirmDelete>
      )}
    </section>
  )
}
