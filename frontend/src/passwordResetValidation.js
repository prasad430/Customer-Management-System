// The checks of the Forgot Password screens. The password rules are the server's (and Register's), so a
// mistake is shown before anything is sent; the server checks everything again.
import { MAX_EMAIL, MAX_PASSWORD, MIN_PASSWORD } from './registerValidation.js'
import { charCount } from './textRules.js'

export const CODE_LENGTH = 6
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// '' when the email looks like an email.
export function emailProblem(value) {
  const email = (value ?? '').trim()
  if (!email) return 'Enter the email address of your account.'
  if (!EMAIL.test(email) || charCount(email) > MAX_EMAIL) return 'Enter a valid email address.'
  return ''
}

// Only digits, at most six, whatever was typed or pasted ("123 456", "123-456").
export const digitsOf = (text) => (text ?? '').replace(/\D/g, '').slice(0, CODE_LENGTH)

const sameAs = (password, other) => Boolean(other) && password.trim().toLowerCase() === other.trim().toLowerCase()

// What the strength meter says. `rules` are the ones the server enforces ("required") and one
// recommendation. level: 0 nothing typed, 1 too short, 2 fair, 3 good, 4 strong.
export function passwordStrength(password, email = '') {
  const length = charCount(password)
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(password)).length
  const distinct = new Set(password).size >= 4 && !sameAs(password, email)
  const rules = [
    { id: 'length', text: `At least ${MIN_PASSWORD} characters`, ok: length >= MIN_PASSWORD, required: true },
    { id: 'different', text: 'Not your email, and not one character repeated', ok: length > 0 && distinct, required: true },
    { id: 'mix', text: 'Letters, numbers and symbols mixed (recommended)', ok: classes >= 3, required: false },
  ]
  let level = 0
  if (length) {
    level = length < MIN_PASSWORD ? 1 : 2
    if (level === 2 && distinct && (classes >= 3 || length >= 16)) level = 3
    if (level === 3 && length >= 16 && classes >= 3) level = 4
    if (level >= 2 && !distinct) level = 1
  }
  return { level, label: ['', 'Too weak', 'Fair', 'Good', 'Strong'][level], rules }
}

// { password?, confirm? } messages for the new password, or {} when it can be sent.
export function newPasswordProblems(password, confirm, email = '') {
  const errors = {}
  if (!password) errors.password = 'Choose a new password.'
  else if (charCount(password) < MIN_PASSWORD) errors.password = `Use at least ${MIN_PASSWORD} characters.`
  else if (charCount(password) > MAX_PASSWORD) errors.password = `Use ${MAX_PASSWORD} characters or fewer.`
  else if (new Set(password).size < 4 || sameAs(password, email)) {
    errors.password = 'Choose a password that is not your email and not a repeated character.'
  }
  if (!errors.password && password !== confirm) errors.confirm = 'The two passwords do not match.'
  return errors
}
