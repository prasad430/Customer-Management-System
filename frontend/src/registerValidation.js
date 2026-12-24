// The same rules the server enforces for Register, so mistakes are shown before anything is sent.
import { charCount } from './textRules.js'

export const MIN_PASSWORD = 12
export const MAX_PASSWORD = 128
export const MIN_USERNAME = 3
export const MAX_USERNAME = 32
export const MAX_EMAIL = 200

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const USERNAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/ // no "@": a username is never mistaken for an email

// values: strings from the form (username, email, password, confirm, website).
// Returns { errors, data }; `data` is what to send when there are no errors.
export function validateRegister(values) {
  const errors = {}
  const username = (values.username ?? '').trim()
  const email = (values.email ?? '').trim().toLowerCase()
  const password = values.password ?? '' // never trimmed: spaces are part of a password
  const confirm = values.confirm ?? ''

  if (!username) errors.username = 'Choose a username.'
  else if (charCount(username) < MIN_USERNAME || charCount(username) > MAX_USERNAME || !USERNAME.test(username)) {
    errors.username = `Use ${MIN_USERNAME}-${MAX_USERNAME} characters: letters, digits, dot, underscore or dash, starting with a letter or digit.`
  }

  if (!email) errors.email = 'Enter your email.'
  else if (!EMAIL.test(email) || charCount(email) > MAX_EMAIL) errors.email = 'Enter a valid email address.'

  const same = (other) => password.trim().toLowerCase() === other.toLowerCase()
  if (!password) errors.password = 'Choose a password.'
  else if (charCount(password) < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`
  else if (charCount(password) > MAX_PASSWORD) errors.password = `Use ${MAX_PASSWORD} characters or fewer.`
  else if (new Set(password).size < 4 || same(email) || same(username)) {
    errors.password = 'Choose a password that is not your username or email and not a repeated character.'
  }

  if (!errors.password && password !== confirm) errors.confirm = 'The two passwords do not match.'

  return { errors, data: { username, email, password, website: values.website ?? '' } }
}
