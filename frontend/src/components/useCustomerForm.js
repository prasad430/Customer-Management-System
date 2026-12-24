import { useEffect, useRef, useState } from 'react'
import { imageProblem, validators } from '../validation.js'

const FIELD_ORDER = ['id', 'name', 'email', 'mobile']
const INPUT_IDS = { id: 'customer-id', name: 'name', email: 'email', mobile: 'mobile' }
const EMPTY = { id: '', name: '', email: '', mobile: '' }

// The chosen image and its preview.
function useImageChoice() {
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [fileError, setFileError] = useState('')
  const fileInput = useRef(null)

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const clearFile = () => {
    setFile(null); setPreview(null); setFileError('')
    if (fileInput.current) fileInput.current.value = ''
  }

  const handleFile = (e) => {
    const chosen = e.target.files?.[0] || null
    const problem = chosen ? imageProblem(chosen) : ''
    if (!chosen || problem) {
      clearFile()
      setFileError(problem)
      return
    }
    setFileError('')
    setFile(chosen)
    setPreview(URL.createObjectURL(chosen))
  }

  return { file, preview, fileError, fileInput, handleFile, clearFile }
}

export function useCustomerForm({ editing, onSubmit, onUpdate }) {
  const [values, setValues] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const image = useImageChoice()
  const latestEditing = useRef(editing)
  latestEditing.current = editing

  const reset = () => {
    setValues(EMPTY)
    setErrors({})
    image.clearFile()
  }

  // Follow the edit target: load the customer, or empty the form when editing ends.
  useEffect(() => {
    reset()
    if (editing) {
      setValues({ name: editing.name, email: editing.email, mobile: editing.mobile })
    }
  }, [editing]) // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (key) => (e) => {
    setValues((v) => ({ ...v, [key]: e.target.value }))
    if (errors[key]) setErrors((current) => ({ ...current, [key]: '' }))
  }

  const validate = () => {
    const next = {
      id: editing ? '' : validators.id(values.id), // an existing id is locked
      name: validators.name(values.name),
      email: validators.email(values.email),
      mobile: validators.mobile(values.mobile),
    }
    setErrors(next)
    const firstBad = FIELD_ORDER.find((key) => next[key])
    if (firstBad) document.getElementById(INPUT_IDS[firstBad])?.focus() // the person starts at the first mistake
    else if (image.fileError) document.getElementById('image')?.focus()
    return !firstBad && !image.fileError
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    const target = editing
    const payload = {
      name: values.name.trim(),
      email: values.email.trim(),
      mobile: values.mobile.trim(),
    }
    if (!target) payload.id = values.id.trim()
    setSubmitting(true)
    const saved = target
      ? await onUpdate(target.id, payload, image.file)
      : await onSubmit(payload, image.file)
    setSubmitting(false)
    // Keep what was typed if saving failed, or if the user moved on meanwhile.
    if (saved && latestEditing.current === target) reset()
  }

  return { values, errors, submitting, image, setField, handleSubmit, reset }
}
