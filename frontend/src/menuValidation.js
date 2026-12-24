// The same rules the server enforces, so mistakes are shown before anything is sent.
import { charCount, isPrintable } from './textRules.js'

export const MAX_NAME = 60
export const MAX_URL = 500
export const MAX_ORDER = 9999

export const STATUSES = [
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

// How the website draws the item.
export const STYLES = [
  { value: 'link', label: 'Link' },
  { value: 'primary', label: 'Dark button' },
  { value: 'accent', label: 'Orange button' },
]

// A route on this site ("/about-us") or a full web address; never "javascript:" and the like.
const URL_PATTERN = /^(\/(?!\/)[^\s<>"'\\]*|https?:\/\/[^\s<>"'\\/]+[^\s<>"'\\]*)$/

// values: { menu_name, menu_url, display_order (text), status, style, parent_menu_id }
// `needsParent`: the form is for a submenu, so a parent must be chosen.
// Returns { errors, data }. `data` is what to send when there are no errors.
export function validateMenu(values, { needsParent = false } = {}) {
  const errors = {}
  const name = values.menu_name.replace(/\s+/g, ' ').trim()
  const url = values.menu_url.trim()
  const orderText = String(values.display_order).trim()

  if (!name) errors.menu_name = 'Enter a menu name.'
  else if (charCount(name) > MAX_NAME) errors.menu_name = `Use ${MAX_NAME} characters or fewer.`
  else if (!isPrintable(name)) errors.menu_name = 'Use printable characters only.'

  if (!url) errors.menu_url = 'Enter a URL or route, for example /about-us.'
  else if (charCount(url) > MAX_URL || !URL_PATTERN.test(url) || !isPrintable(url)) {
    errors.menu_url = 'Start with / (for example /about-us) or use a full http:// or https:// address, without spaces.'
  }

  const parent = (values.parent_menu_id ?? '').trim()
  if (needsParent && !parent) errors.parent_menu_id = 'Choose the menu this submenu belongs under.'

  let order = null // empty: the server puts the menu last
  if (orderText) {
    order = Number(orderText)
    if (!/^\d+$/.test(orderText) || order > MAX_ORDER) {
      errors.display_order = `Use a whole number from 0 to ${MAX_ORDER}.`
    }
  }

  return {
    errors,
    data: {
      menu_name: name, menu_url: url, display_order: order, status: values.status, style: values.style,
      parent_menu_id: parent || null, // null: a main menu (when editing, also moves a submenu back up)
    },
  }
}
