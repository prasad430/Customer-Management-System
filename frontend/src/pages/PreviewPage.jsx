import { useCallback, useEffect, useState } from 'react'
import * as api from '../api.js'
import AdminGate from '../components/admin/AdminGate.jsx'
import { useMenus } from '../components/site/useMenus.js'
import { Toast, useToast } from '../components/Toast.jsx'
import { announceContentChange, announceMenuChange } from '../menuSync.js'
import { Link } from '../router.jsx'
import { LISTINGS, pageOf, pathOf, sectionById } from '../sections.js'
import SitePage from './SitePage.jsx'
import '../components/admin/cms/cms.css'

function Preview({ search, signOut }) {
  const query = new URLSearchParams(search)
  const section = sectionById(query.get('section'))?.id ?? 'home'
  const pageKey = query.get('page') ?? ''
  const { menus, loading } = useMenus()
  const { toast, notify, clear } = useToast()
  const [busy, setBusy] = useState(false)
  const itemId = query.get('item') // the preview of one listing's page
  const [item, setItem] = useState(null)
  const [missing, setMissing] = useState(null)
  const back = itemId
    ? `/admin/content?section=${section}`
    : `/admin/content?section=${section}${LISTINGS[section] ? '&tab=content' : ''}${pageKey ? `&page=${encodeURIComponent(pageKey)}` : ''}`

  const loadItem = useCallback(async () => {
    if (!itemId) return
    try {
      setItem(await api.getContent(itemId))
      setMissing(null)
    } catch (e) {
      if (e.status === 401 || e.status === 403) signOut(e.message)
      else setMissing(e.message)
    }
  }, [itemId, signOut])
  useEffect(() => { loadItem() }, [loadItem])
  // the address the listing's page will have (a link elsewhere is previewed at its own page here)
  const itemPath = item && (item.url.startsWith('/') ? item.url : `/${LISTINGS[item.section_name].prefix}/${item.slug}`)

  const publish = async () => {
    setBusy(true)
    try {
      if (itemId) await api.publishContent(itemId)
      const { published } = itemId ? { published: 1 } : await api.publishPage(section, pageKey)
      announceContentChange()
      announceMenuChange()
      await loadItem()
      notify('success', published ? 'Published. Visitors see this page now.' : 'Everything here was already published.')
    } catch (e) {
      if (e.status === 401 || e.status === 403) signOut(e.message)
      else notify('error', e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Toast toast={toast} onClose={clear} />
      <div className="cms-preview-bar" role="region" aria-label="Preview">
        <strong>Preview — includes changes that are not published yet</strong>
        <span className="cms-row-actions">
          <Link to={back} className="btn btn-ghost">Back to editing</Link>
          <button type="button" className="btn btn-save" onClick={publish} disabled={busy}>
            {busy ? 'Publishing…' : 'Publish this page'}
          </button>
        </span>
      </div>
      {missing && <p role="alert">{missing}</p>}
      {(loading && !menus.length) || (itemId && !item)
        ? !missing && <p role="status">Loading…</p>
        : itemId
          ? <SitePage path={itemPath} preview={{ section, pageKey: pageOf(itemPath, menus)?.pageKey ?? '', item }} />
          : <SitePage path={pathOf(section, pageKey, menus)} preview={{ section, pageKey }} />}
    </>
  )
}

// /admin/content/preview?section=...&page=...   a page of the website with its drafts, for administrators
export default function PreviewPage({ search }) {
  return <AdminGate>{({ signOut }) => <Preview search={search} signOut={signOut} />}</AdminGate>
}
