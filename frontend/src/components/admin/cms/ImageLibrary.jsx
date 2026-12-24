import { useCallback, useState } from 'react'
import * as api from '../../../api.js'
import { GridIcon, SearchIcon } from '../../../Icons.jsx'
import { Link, navigate } from '../../../router.jsx'
import { SECTIONS, sectionById } from '../../../sections.js'
import { ALLOWED_TYPES, imageProblem } from '../../../validation.js'
import ConfirmDelete from '../ConfirmDelete.jsx'
import Modal from '../Modal.jsx'
import { LoadState, Pager, plural, Segmented, useAdminData } from './shared.jsx'
import Uploader from './Uploader.jsx'

const PER_PAGE = 12
const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'used', label: 'In use' },
  { value: 'unused', label: 'Unused' },
]
const size = (bytes) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`)
const usedAt = (use) => `${sectionById(use.section_name)?.name ?? use.section_name}${use.title ? ` – ${use.title}` : ''}`

function ImageCard({ image, busy, onOpen, onReplace, onDescribe, onDelete }) {
  const [alt, setAlt] = useState(image.alt)
  const name = image.alt || image.filename
  const used = image.used_in.length > 0
  return (
    <li className="cms-library-card">
      <button type="button" className="cms-library-picture" onClick={onOpen} aria-label={`View ${name}`}>
        <img src={image.url} alt="" loading="lazy" />
      </button>
      <p className="cms-meta">{image.filename} · {size(image.size)}</p>
      <p className="cms-meta">{used ? `Used in: ${image.used_in.map(usedAt).join(', ')}` : 'Not used'}</p>
      <form className="cms-alt" onSubmit={(e) => { e.preventDefault(); onDescribe(alt) }}>
        <input type="text" className="cms-input" maxLength={200} value={alt} onChange={(e) => setAlt(e.target.value)}
          placeholder="Description of the picture" aria-label={`Description of ${image.filename}`} />
        <button type="submit" className="btn btn-ghost" disabled={busy || alt.trim() === image.alt}>Save</button>
      </form>
      <span className="cms-row-actions">
        <label className={busy ? 'btn btn-ghost cms-replace off' : 'btn btn-ghost cms-replace'}>
          Replace
          <input type="file" accept={ALLOWED_TYPES.join(',')} disabled={busy} aria-label={`Replace ${name}`}
            onChange={(e) => { const [file] = e.target.files; e.target.value = ''; if (file) onReplace(file) }} />
        </label>
        <button type="button" className="btn btn-danger" disabled={busy || used} onClick={onDelete} aria-label={`Delete ${name}`}
          title={used ? 'Remove it from the content that uses it first' : undefined}>Delete</button>
      </span>
    </li>
  )
}

// The central library: every picture uploaded for the website.
export default function ImageLibrary({ sectionId, notify, onUnauthorized }) {
  const load = useCallback(() => api.getImages(), [])
  const { data, error, reload, change } = useAdminData(load, notify, onUnauthorized)
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [viewing, setViewing] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const [replacing, setReplacing] = useState(null) // { image, file }
  const [busy, setBusy] = useState(false)
  const section = sectionById(sectionId)

  const needle = query.trim().toLowerCase()
  const found = (data ?? []).filter((i) => (filter === 'all' || (filter === 'used') === i.used_in.length > 0)
    && (!section || i.used_in.some((u) => u.section_name === section.id))
    && (!needle || `${i.filename} ${i.alt}`.toLowerCase().includes(needle)))
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE))
  const current = Math.min(page, pages)

  const act = async (action, success) => {
    setBusy(true)
    await change(action, success)
    setBusy(false)
  }
  const replace = (image, file) => act(() => api.replaceImage(image.image_id, file), 'Image replaced.')
  const chooseReplacement = (image, file) => {
    const problem = imageProblem(file)
    if (problem) notify('error', problem)
    else if (image.used_in.length) setReplacing({ image, file }) // it changes the live website at once
    else replace(image, file)
  }

  return (
    <section className="glass panel list-card cms" aria-labelledby="cms-title">
      <p className="cms-back"><Link to="/admin/content">← All sections</Link></p>
      <div className="list-header menu-header">
        <span className="list-header-icon"><GridIcon size={30} /></span>
        <h2 id="cms-title" tabIndex={-1}>Image library</h2>
      </div>

      <div className="cms-library-upload">
        <Uploader notify={notify} onUploaded={() => { reload(); setPage(1) }} />
      </div>

      <div className="menu-toolbar">
        <Segmented label="Filter images" options={FILTERS} value={filter} onChange={(v) => { setFilter(v); setPage(1) }} />
        <label className="cms-pages">
          Section
          <select className="cms-input" value={section?.id ?? ''}
            onChange={(e) => { setPage(1); navigate(`/admin/content/images${e.target.value ? `?section=${e.target.value}` : ''}`) }}>
            <option value="">All sections</option>
            {SECTIONS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <form className="search menu-search" role="search" onSubmit={(e) => e.preventDefault()}>
          <SearchIcon size={18} />
          <input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }}
            placeholder="Search images..." aria-label="Search images" />
        </form>
      </div>

      <LoadState data={data} error={error} reload={reload} what="images" />
      {data && !found.length && (
        <p className="list-status">{data.length ? 'No images match.' : 'No images yet. Choose files above to upload the first one.'}</p>
      )}
      <ul className="cms-library">
        {found.slice((current - 1) * PER_PAGE, current * PER_PAGE).map((image) => (
          <ImageCard key={`${image.image_id}-${image.updated_at}`} image={image} busy={busy}
            onOpen={() => setViewing(image)}
            onReplace={(file) => chooseReplacement(image, file)}
            onDescribe={(alt) => act(() => api.describeImage(image.image_id, alt), 'Description saved.')}
            onDelete={() => setDeleting(image)} />
        ))}
      </ul>
      <Pager page={current} pages={pages} onPage={setPage} />
      {data && <p className="list-footer" aria-live="polite">{plural(found.length, 'image')}</p>}

      {viewing && (
        <Modal title={viewing.alt || viewing.filename} titleId="cms-view-title" onClose={() => setViewing(null)} className="cms-modal">
          <img className="cms-view" src={viewing.url} alt={viewing.alt || viewing.filename} />
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" data-autofocus onClick={() => setViewing(null)}>Close</button>
          </div>
        </Modal>
      )}
      {deleting && (
        <ConfirmDelete title="Delete this image?" confirmLabel="Delete image" busy={busy} onCancel={() => setDeleting(null)}
          onConfirm={async () => { await act(() => api.deleteImage(deleting.image_id), 'Image deleted.'); setDeleting(null) }}>
          <strong>{deleting.alt || deleting.filename}</strong> will be removed from the library. This cannot be undone.
        </ConfirmDelete>
      )}
      {replacing && (
        <ConfirmDelete title="Replace this image?" confirmLabel="Replace" busyLabel="Replacing…" danger={false} busy={busy}
          onCancel={() => setReplacing(null)}
          onConfirm={async () => { await replace(replacing.image, replacing.file); setReplacing(null) }}>
          It is used in {plural(replacing.image.used_in.length, 'content block')}. The new picture shows there
          immediately, on published pages too.
        </ConfirmDelete>
      )}
    </section>
  )
}
