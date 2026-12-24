import { useEffect, useRef, useState } from 'react'
import * as api from '../../../api.js'
import { announceContentChange } from '../../../menuSync.js'
import { ALLOWED_TYPES, imageProblem, MAX_MB } from '../../../validation.js'

// Choose image files, see them, describe them, then upload. Nothing is sent before "Upload".
// onUploaded(images) receives the pictures that were stored.
export default function Uploader({ onUploaded, notify }) {
  const [files, setFiles] = useState([]) // { key, file, preview, alt, error }
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState({}) // key -> the part of the file the server has received, 0..1
  const input = useRef(null)
  const previews = useRef(new Set())

  // the temporary preview addresses are released when the uploader goes away
  useEffect(() => () => previews.current.forEach((url) => URL.revokeObjectURL?.(url)), [])

  const choose = (event) => {
    const chosen = [...event.target.files].map((file, i) => {
      const error = imageProblem(file)
      const preview = error ? null : URL.createObjectURL?.(file) ?? null
      if (preview) previews.current.add(preview)
      return { key: `${Date.now()}-${i}-${file.name}`, file, preview, alt: '', error }
    })
    setFiles(chosen)
    event.target.value = '' // the same file can be chosen again
  }

  const upload = async () => {
    setBusy(true)
    setSent({})
    const stored = []
    const failed = []
    for (const entry of files.filter((f) => !f.error || f.retry)) {
      try {
        setSent((s) => ({ ...s, [entry.key]: 0 }))
        stored.push(await api.uploadImage(entry.file, entry.alt.trim(), (part) => setSent((s) => ({ ...s, [entry.key]: part }))))
      } catch (e) {
        failed.push({ ...entry, error: e.message, retry: true })
      }
    }
    setBusy(false)
    setFiles(failed)
    if (stored.length) {
      announceContentChange()
      notify('success', stored.length === 1 ? 'Image uploaded.' : `${stored.length} images uploaded.`)
      onUploaded(stored)
    }
    if (failed.length) notify('error', `Could not upload ${failed.map((f) => f.file.name).join(', ')}: ${failed[0].error}`)
  }

  const ready = files.filter((f) => !f.error || f.retry).length
  return (
    <div className="cms-uploader">
      <label className="cms-file">
        <span>Choose image files</span>
        <input ref={input} type="file" multiple accept={ALLOWED_TYPES.join(',')} onChange={choose} disabled={busy} />
      </label>
      <span className="field-hint">JPEG, PNG, WebP or GIF, up to {MAX_MB} MB each.</span>
      {files.length > 0 && (
        <>
          <ul className="cms-upload-list">
            {files.map((f, i) => (
              <li key={f.key}>
                {f.preview && <img src={f.preview} alt={`Preview of ${f.file.name}`} />}
                <span className="cms-upload-name">{f.file.name}</span>
                {f.error
                  ? <span className="field-error" role="alert">{f.error}</span>
                  : (
                    <input type="text" maxLength={200} value={f.alt} aria-label={`Describe ${f.file.name}`}
                      placeholder="Describe the picture (read aloud to blind visitors)"
                      onChange={(e) => setFiles((list) => list.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)))} />
                  )}
                {busy && sent[f.key] !== undefined && (
                  <span className="cms-progress">
                    <progress max="1" value={sent[f.key]} aria-label={`Uploading ${f.file.name}`} />
                    <span>{Math.round(sent[f.key] * 100)}%</span>
                  </span>
                )}
                <button type="button" className="btn btn-ghost" disabled={busy} aria-label={`Do not upload ${f.file.name}`}
                  onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-save" onClick={upload} disabled={busy || !ready}>
            {busy ? 'Uploading…' : `Upload ${ready} image${ready === 1 ? '' : 's'}`}
          </button>
        </>
      )}
    </div>
  )
}
