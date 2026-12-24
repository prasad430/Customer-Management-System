import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../../../api.js'
import { LoadState, useAdminData } from './shared.jsx'
import Uploader from './Uploader.jsx'

// Choose pictures from the library, or upload new ones (they are chosen at once).
// `multiple`: several may be chosen. onDone(images) / onCancel().
export default function ImagePicker({ multiple, exclude = [], notify, onUnauthorized, onDone, onCancel }) {
  const load = useCallback(() => api.getImages(), [])
  const { data, error, reload } = useAdminData(load, notify, onUnauthorized)
  const [chosen, setChosen] = useState([])
  const [query, setQuery] = useState('')
  const box = useRef(null)
  useEffect(() => { box.current.querySelector('input')?.focus() }, []) // the button that opened this is now hidden

  const toggle = (image) => setChosen((list) => {
    if (list.some((i) => i.image_id === image.image_id)) return list.filter((i) => i.image_id !== image.image_id)
    return multiple ? [...list, image] : [image]
  })
  const uploaded = (images) => {
    setChosen((list) => (multiple ? [...list, ...images] : images.slice(0, 1)))
    reload()
  }
  const needle = query.trim().toLowerCase()
  const shown = (data ?? []).filter((i) => !exclude.includes(i.image_id)
    && (!needle || `${i.filename} ${i.alt}`.toLowerCase().includes(needle)))

  return (
    <div className="cms-picker" ref={box}>
      <Uploader onUploaded={uploaded} notify={notify} />
      <h3>Or choose from the library</h3>
      <input type="search" className="cms-input" value={query} onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name or description…" aria-label="Search images" />
      <LoadState data={data} error={error} reload={reload} what="images" />
      {data && !shown.length && <p className="list-status">No images to choose from.</p>}
      <ul className="cms-pick-grid">
        {shown.map((image) => {
          const on = chosen.some((i) => i.image_id === image.image_id)
          return (
            <li key={image.image_id}>
              <button type="button" className={on ? 'cms-pick on' : 'cms-pick'} aria-pressed={on} onClick={() => toggle(image)}>
                <img src={image.url} alt="" loading="lazy" />
                <span>{image.alt || image.filename}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <div className="modal-actions">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Back</button>
        <button type="button" className="btn btn-save" disabled={!chosen.length} onClick={() => onDone(chosen)}>
          {chosen.length > 1 ? `Use ${chosen.length} images` : 'Use this image'}
        </button>
      </div>
    </div>
  )
}
