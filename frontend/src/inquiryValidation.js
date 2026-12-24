// The same rules the server enforces for Book Now and Request a Quote, so mistakes are shown
// before anything is sent.
import { charCount, hasControlChars } from './textRules.js'

export const SERVICES = [
  { value: 'stay', label: 'A stay' },
  { value: 'car', label: 'Car hire' },
  { value: 'tour', label: 'A tour package' },
]

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE = /^(\+|\(\+?)?[0-9 ().-]+$/
const MAX_ADVANCE_DAYS = 730 // same limits as the server
const MAX_STAY_DAYS = 365

// Today's date as the browser's calendar shows it (YYYY-MM-DD).
export function todayISO(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

// ISO date (YYYY-MM-DD) plus a number of days, as an ISO date; calendar maths without time zones.
function addDays(iso, days) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

// values: strings from the form. Returns { errors, data }; `data` is what to send when there are none.
export function validateInquiry(kind, values, today = todayISO()) {
  const errors = {}
  const text = (name) => (values[name] ?? '').trim()
  const name = text('name').replace(/\s+/g, ' ')
  const email = text('email')
  const phone = text('phone')
  const digits = phone.replace(/\D/g, '').length
  const message = text('message')
  const destination = text('destination')
  const guestsText = text('guests')

  if (!name) errors.name = 'Enter your name.'
  else if (charCount(name) > 100) errors.name = 'Use 100 characters or fewer.'
  else if (hasControlChars(name)) errors.name = 'Your name contains characters that are not allowed.'

  if (!EMAIL.test(email) || charCount(email) > 200) errors.email = 'Enter a valid email address.'

  if (!phone || phone.length > 20 || !PHONE.test(phone) || digits < 7 || digits > 15) {
    errors.phone = 'Enter a phone number with 7 to 15 digits.'
  }
  if (charCount(destination) > 100) errors.destination = 'Use 100 characters or fewer.'
  else if (hasControlChars(destination)) errors.destination = 'The destination contains characters that are not allowed.'
  if (charCount(message) > 1000) errors.message = 'Use 1000 characters or fewer.'
  else if (hasControlChars(message)) errors.message = 'The message contains characters that are not allowed.'

  let guests = null
  if (guestsText) {
    guests = Number(guestsText)
    if (!/^\d+$/.test(guestsText) || guests < 1 || guests > 50) errors.guests = 'Enter a number from 1 to 50.'
  }

  const checkIn = text('check_in')
  const checkOut = text('check_out')
  if (kind === 'booking') {
    if (!destination) errors.destination = 'Say where you would like to stay.'
    if (!checkIn) errors.check_in = 'Choose your check-in date.'
    else if (checkIn < today) errors.check_in = 'The check-in date cannot be in the past.'
    if (!checkOut) errors.check_out = 'Choose your check-out date.'
    else if (checkIn && checkOut <= checkIn) errors.check_out = 'Check-out must be after check-in.'
  } else {
    if (!values.service) errors.service = 'Choose what you would like a quote for.'
    if (charCount(message) < 5) errors.message = 'Tell us a little about what you need.'
    if (checkIn && checkOut && checkOut < checkIn) errors.check_out = 'The end date cannot be before the start date.'
  }

  const latest = addDays(today, MAX_ADVANCE_DAYS)
  for (const [field, day] of [['check_in', checkIn], ['check_out', checkOut]]) {
    if (day && day > latest && !errors[field]) errors[field] = 'Choose a date within the next two years.'
  }
  if (checkIn && checkOut && checkOut > checkIn && checkOut > addDays(checkIn, MAX_STAY_DAYS) && !errors.check_out) {
    errors.check_out = 'A stay or period can be at most one year long.'
  }

  return {
    errors,
    data: {
      kind, name, email, phone,
      destination: destination || null,
      service: kind === 'booking' ? 'stay' : values.service || null,
      check_in: checkIn || null,
      check_out: checkOut || null,
      guests,
      message: message || null,
      website: text('website') || null, // the hidden field: stays empty for people
    },
  }
}
