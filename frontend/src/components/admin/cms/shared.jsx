// What the Content Management screens have in common.
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../../api.js'
import { announceContentChange } from '../../../menuSync.js'
import { useLatest } from '../../../useLatest.js'

export const PAGE_SIZE = 10
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export const formatDate = (iso) => (iso
  ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—')

export const lastUpdated = (items) => items.reduce((latest, i) => (i.updated_at > latest ? i.updated_at : latest), '')

// The words a block is known by in lists and messages.
export function blockName(block) {
  const text = block.title || block.description || block.body || block.subtitle || block.button_text
  if (!text) return block.images?.length ? 'Pictures' : 'Untitled'
  return text.length > 60 ? `${text.slice(0, 57)}…` : text
}

export const needsPublishing = (block) => block.status === 'draft' || block.has_changes
export const pictureOf = (block) => block.background_image ?? block.images[0]

export function ContentBadges({ block }) {
  const [tone, label] = block.status === 'draft' ? ['draft', 'Draft']
    : block.has_changes ? ['changed', 'Unpublished changes'] : ['live', 'Published']
  return (
    <span className="cms-badges">
      <span className={`cms-badge cms-badge-${tone}`}>{label}</span>
      {!block.visible && <span className="cms-badge cms-badge-hidden">{block.section_type === 'item' ? 'Inactive' : 'Hidden'}</span>}
    </span>
  )
}

// Loads something from the server, and runs changes to it. A refused token ends the session.
//   const { data, error, reload, change } = useAdminData(load, notify, onUnauthorized)
// change(action, success message) -> { ok, result, error }; the data is loaded again afterwards.
export function useAdminData(load, notify, onUnauthorized) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const latest = useLatest()
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const refused = useCallback((e) => {
    if (e.status !== 401 && e.status !== 403) return false
    onUnauthorized(e.status === 401 ? e.message : 'Only administrators can manage the website content.')
    return true
  }, [onUnauthorized])

  const reload = useCallback(async () => {
    const current = latest()
    try {
      const next = await load()
      if (current()) { setData(next); setError(null) }
    } catch (e) {
      if (!refused(e) && current()) setError(e.message)
    }
  }, [load, latest, refused])

  useEffect(() => { reload() }, [reload])

  const change = useCallback(async (action, success) => {
    let result
    try {
      result = await action()
    } catch (e) {
      if (!refused(e)) {
        notify('error', e.message)
        if (alive.current) reload() // part of it may have happened, or the list was out of date
      }
      return { ok: false, error: e.message }
    }
    if (success) notify('success', success)
    announceContentChange() // an open website tab updates at once
    await reload()
    return { ok: true, result }
  }, [notify, refused, reload])

  return { data, error, reload, change, refused }
}

export const loadContentAndMenus = async () => {
  const [content, menus] = await Promise.all([api.getAdminContent(), api.getAdminMenus()])
  return { content, menus }
}

export function LoadState({ data, error, reload, what }) {
  if (data) return null
  if (error) {
    return (
      <div className="list-status" role="alert">
        <p className="field-error">{error}</p>
        <button type="button" className="btn btn-ghost" onClick={reload}>Retry</button>
      </div>
    )
  }
  return <div className="list-status" role="status"><span className="spinner" aria-hidden="true" />Loading {what}…</div>
}

export function Pager({ page, pages, onPage }) {
  if (pages <= 1) return null
  return (
    <nav className="cms-pager" aria-label="Pages">
      <button type="button" className="btn btn-ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page} of {pages}</span>
      <button type="button" className="btn btn-ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  )
}

export function Segmented({ label, options, value, onChange }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value}
          className={value === o.value ? 'segment on' : 'segment'} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
