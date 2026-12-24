// What the two content forms (page blocks and listings) have in common.
import { useRef, useState } from 'react'
import RichText from '../../site/RichText.jsx'
import ImagePicker from './ImagePicker.jsx'

export const MAX_IMAGES = 20
export const MAX_DETAILS = 30
export const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean)
export const orderProblem = (order) => (order.trim() && (!/^\d+$/.test(order.trim()) || Number(order) > 9999)
  ? 'Use a whole number from 0 to 9999.' : undefined)

export function Field({ id, label, error, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error && <span className="field-hint" id={`${id}-hint`}>{hint}</span>}
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  )
}

// The buttons above the longer text: they wrap the selected words in the simple formatting marks.
const FORMATS = [
  { label: 'Bold', before: '**', after: '**', sample: 'bold words' },
  { label: 'Italic', before: '*', after: '*', sample: 'italic words' },
  { label: 'Heading', before: '## ', after: '', sample: 'Heading', line: true },
  { label: 'List', before: '- ', after: '', sample: 'List item', line: true },
  { label: 'Link', before: '[', after: '](/book-now)', sample: 'link words' },
]

export function BodyEditor({ value, onChange, label = 'Text (rich text)' }) {
  const area = useRef(null)
  const [preview, setPreview] = useState(false)
  const format = ({ before, after, sample, line }) => {
    const el = area.current
    const [from, to] = el ? [el.selectionStart, el.selectionEnd] : [value.length, value.length]
    const picked = value.slice(from, to) || sample
    const lead = line && from > 0 && value[from - 1] !== '\n' ? '\n' : ''
    onChange(`${value.slice(0, from)}${lead}${before}${picked}${after}${value.slice(to)}`)
    const start = from + lead.length + before.length
    setTimeout(() => { el?.focus(); el?.setSelectionRange(start, start + picked.length) }, 0)
  }
  return (
    <div className="field">
      <label htmlFor="cms-body">{label}</label>
      <div className="cms-toolbar" role="group" aria-label="Formatting">
        {FORMATS.map((f) => (
          <button key={f.label} type="button" className="btn btn-ghost" onClick={() => format(f)} disabled={preview}>{f.label}</button>
        ))}
        <button type="button" className="btn btn-ghost" aria-pressed={preview} onClick={() => setPreview((p) => !p)}>
          {preview ? 'Back to writing' : 'Show result'}
        </button>
      </div>
      {preview
        ? <div className="cms-body-preview"><RichText text={value} />{!value.trim() && <p>Nothing written yet.</p>}</div>
        : <textarea ref={area} id="cms-body" className="cms-input" rows={7} maxLength={20000} value={value}
            onChange={(e) => onChange(e.target.value)} />}
    </div>
  )
}

// A content form: its values, saving it, not losing changes by accident, and choosing pictures.
//   problems(values) -> { field: message }      create/payload: what is sent the first time / later
export function useContentForm({ stored, start, problems, payload, create, update, publish, onSaved, onClose, onUnauthorized }) {
  const [values, setValues] = useState(start)
  const [errors, setErrors] = useState({})
  const [serverError, setServerError] = useState(null)
  const [saving, setSaving] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [picking, setPicking] = useState(null) // { kind: 'add' } | { kind: 'replace', index } | { kind: 'background' }
  const saved = useRef(stored) // after a failed publish, saving again must not add a second one
  const opener = useRef(null) // the button that opened the picker gets the keyboard back

  const openPicker = (what) => { opener.current = document.activeElement; setPicking(what) }
  const closePicker = () => {
    setPicking(null)
    setTimeout(() => opener.current?.isConnected && opener.current.focus(), 0)
  }

  const set = (name, value) => {
    setValues((v) => ({ ...v, [name]: value }))
    setErrors((e) => ({ ...e, [name]: undefined }))
    setDirty(true)
    setLeaving(false)
  }
  const bind = (id, name) => ({
    id, className: 'cms-input', value: values[name], onChange: (e) => set(name, e.target.value),
    'aria-invalid': Boolean(errors[name]),
  })

  const save = async (what) => { // 'draft' | 'publish' | 'preview'
    const found = Object.fromEntries(Object.entries(problems(values)).filter(([, message]) => message))
    setErrors(found)
    if (Object.keys(found).length) return
    setSaving(what)
    setServerError(null)
    try {
      const data = payload(values)
      let result = saved.current
        ? await update(saved.current.content_id, data)
        : await create(data)
      saved.current = result
      if (what === 'publish') result = await publish(result.content_id)
      onSaved(result, what)
    } catch (e) {
      if (e.status === 401 || e.status === 403) return onUnauthorized(e.message)
      setServerError(e.message)
      setSaving(null)
    }
    return undefined
  }

  const close = () => {
    if (saving) return
    if (picking) closePicker()
    else if (dirty && !leaving) setLeaving(true)
    else onClose(Boolean(saved.current))
  }

  // pictures chosen in the picker
  const picked = (images) => {
    const ref = (i) => ({ image_id: i.image_id, url: i.url, caption: '' })
    if (picking.kind === 'background') set('background', images[0])
    else if (picking.kind === 'replace') set('images', values.images.map((x, i) => (i === picking.index ? { ...ref(images[0]), caption: x.caption } : x)))
    else set('images', [...values.images, ...images.map(ref)].slice(0, MAX_IMAGES))
    closePicker()
  }

  return { values, errors, set, bind, save, close, saving, serverError, leaving, picking, picked, openPicker, closePicker }
}

export function Picker({ form, notify, onUnauthorized }) {
  const { picking, values, picked, closePicker } = form
  if (!picking) return null
  return (
    <ImagePicker multiple={picking.kind === 'add'} notify={notify} onUnauthorized={onUnauthorized}
      exclude={picking.kind === 'background' ? [] : values.images.map((i) => i.image_id)}
      onDone={picked} onCancel={closePicker} />
  )
}

// The chosen pictures, in order. `featured`: the first one is the main picture, and can be chosen.
export function ImageList({ form, featured }) {
  const { values: { images }, set, openPicker } = form
  const move = (index, step) => {
    const next = [...images]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    set('images', next)
  }
  return (
    <fieldset className="cms-fieldset">
      <legend>{featured ? 'Images: the main image and the gallery' : 'Images'}</legend>
      <ul className="cms-image-list">
        {images.map((image, i) => (
          <li key={image.image_id}>
            <img src={image.url} alt="" />
            <span className="cms-image-caption">
              {featured && i === 0 && <span className="cms-badge cms-badge-live">Main image</span>}
              <input type="text" className="cms-input" maxLength={200} value={image.caption} placeholder="Caption (optional)"
                aria-label={`Caption of image ${i + 1}`}
                onChange={(e) => set('images', images.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />
            </span>
            <span className="cms-row-actions">
              {featured && i > 0 && (
                <button type="button" className="btn btn-ghost" onClick={() => set('images', [image, ...images.filter((_, j) => j !== i)])}
                  aria-label={`Set image ${i + 1} as the main image`}>Set as main</button>
              )}
              <button type="button" className="btn btn-ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move image ${i + 1} up`}>↑</button>
              <button type="button" className="btn btn-ghost" disabled={i === images.length - 1} onClick={() => move(i, 1)} aria-label={`Move image ${i + 1} down`}>↓</button>
              <button type="button" className="btn btn-ghost" onClick={() => openPicker({ kind: 'replace', index: i })} aria-label={`Replace image ${i + 1}`}>Replace</button>
              <button type="button" className="btn btn-danger" onClick={() => set('images', images.filter((_, j) => j !== i))} aria-label={`Remove image ${i + 1}`}>Remove</button>
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn btn-ghost" disabled={images.length >= MAX_IMAGES}
        onClick={() => openPicker({ kind: 'add' })}>Add images</button>
    </fieldset>
  )
}

export function SaveBar({ form }) {
  const { saving, serverError, leaving, save, close } = form
  return (
    <>
      {serverError && <p className="form-error" role="alert">{serverError}</p>}
      {leaving && <p className="form-error" role="alert">You have unsaved changes. Choose Cancel again to discard them.</p>}
      <div className="modal-actions cms-editor-actions">
        <button type="button" className="btn btn-ghost" onClick={close} disabled={Boolean(saving)}>
          {leaving ? 'Discard changes' : 'Cancel'}
        </button>
        <button type="submit" className="btn btn-ghost" disabled={Boolean(saving)}>
          {saving === 'draft' ? 'Saving…' : 'Save draft'}
        </button>
        <button type="button" className="btn btn-ghost" disabled={Boolean(saving)} onClick={() => save('preview')}>
          {saving === 'preview' ? 'Saving…' : 'Save & preview'}
        </button>
        <button type="button" className="btn btn-save" disabled={Boolean(saving)} onClick={() => save('publish')}>
          {saving === 'publish' ? 'Publishing…' : 'Save & publish'}
        </button>
      </div>
    </>
  )
}
