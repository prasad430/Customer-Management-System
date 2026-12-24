// Client-side mirrors of the backend rules (defense in depth; backend re-validates).
import { charCount } from './textRules.js'

export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
export const MAX_MB = 5 // must match backend MAX_IMAGE_SIZE_MB
const MAX_MOBILE_LENGTH = 20
const MOBILE_PATTERN = /^(\+|\(\+?)?[0-9 ().-]+$/

export const validators = {
  // optional: the server generates one when this is left empty
  id: (v) =>
    v.trim() && !/^[A-Za-z0-9_-]{1,64}$/.test(v.trim())
      ? 'Use letters, digits, - and _ only (64 at most).' : '',
  name: (v) =>
    v.trim().length === 0 ? 'Name is required.' :
    charCount(v.trim()) > 200 ? 'Name must be at most 200 characters.' : '',
  email: (v) =>
    !v.trim() ? 'Email is required.' :
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? 'Enter a valid email address.' :
    charCount(v.trim()) > 200 ? 'Email must be at most 200 characters.' : '',
  mobile: (v) => {
    const value = v.trim()
    const digits = value.replace(/[^0-9]/g, '')
    if (value && (value.length > MAX_MOBILE_LENGTH || !MOBILE_PATTERN.test(value))) {
      return 'Use digits, spaces and + ( ) . - only (20 characters at most).'
    }
    if (digits.length < 7 || digits.length > 15) return 'Mobile must have 7-15 digits.'
    return ''
  },
}

// '' when the chosen file can be uploaded, otherwise the reason it cannot.
export function imageProblem(file) {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Unsupported type. Use JPEG, PNG, WebP or GIF.'
  if (file.size > MAX_MB * 1024 * 1024) return `Image exceeds ${MAX_MB} MB.`
  return ''
}
