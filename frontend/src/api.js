// Thin API client for the FastAPI backend.
// The server only answers this computer. Customer, menu-management and enquiry-reading calls
// carry the administrator's token (see auth.js); the public menus, the enquiry form and the
// Register form do not.
import { clearSession, getSession } from './auth.js'

const BASE =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

// How long to wait for the server before giving up. An upload (an image) is allowed longer.
export const TIMEOUT_MS = 30000
export const UPLOAD_TIMEOUT_MS = 120000

const TIMEOUT_MESSAGE = 'The server took too long to answer. Please try again.'

async function request(path, options = {}) {
  const upload = typeof FormData !== 'undefined' && options.body instanceof FormData
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => { timedOut = true; controller.abort() }, upload ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS)
  // a caller may cancel too (options.signal); that is not an error to explain
  const outer = options.signal
  const relay = () => controller.abort()
  if (outer) {
    if (outer.aborted) controller.abort()
    else outer.addEventListener('abort', relay, { once: true })
  }
  try {
    let res
    try {
      res = await fetch(`${BASE}${path}`, { ...options, signal: controller.signal })
    } catch (err) {
      if (timedOut) throw new Error(TIMEOUT_MESSAGE)
      if (outer?.aborted) throw err
      throw new Error('Cannot reach the server. Is the backend running?')
    }
    try {
      return await handle(res)
    } catch (err) {
      if (timedOut && err.status === undefined) throw new Error(TIMEOUT_MESSAGE) // the body never finished arriving
      throw err
    }
  } finally {
    clearTimeout(timer)
    outer?.removeEventListener('abort', relay) // a long-lived signal must not keep a listener per finished request
  }
}

// "check_in" -> "Check in"
const humanise = (field) => {
  const words = String(field).replace(/_/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// One FastAPI 422 entry -> "Field: what is wrong" (pydantic's "Value error, " prefix removed).
function fieldMessage(d) {
  const msg = String(d?.msg ?? 'Invalid value').replace(/^Value error,\s*/i, '')
  const last = Array.isArray(d?.loc) ? d.loc[d.loc.length - 1] : null
  if (typeof last !== 'string' || last === 'body') return msg
  const field = humanise(last)
  return msg.toLowerCase().startsWith(field.toLowerCase()) ? msg : `${field}: ${msg}`
}

// Turn an error response into a readable message.
function errorMessage(body, status) {
  const fallback = `Request failed (${status})`
  const detail = body?.detail
  if (Array.isArray(detail)) {
    // FastAPI 422 field errors -> human-readable ([] has nothing to say: the fallback)
    return detail.map(fieldMessage).join('; ') || fallback
  }
  if (detail && typeof detail === 'object') {
    // never "[object Object]": use its own message when it has one
    const text = [detail.message, detail.msg].find((v) => typeof v === 'string' && v.trim())
    return text || fallback
  }
  if (detail) return String(detail)
  return fallback
}

async function handle(res) {
  if (!res.ok) {
    let body = null
    try {
      body = await res.json()
    } catch {
      /* not JSON: keep the default message */
    }
    const err = new Error(errorMessage(body, res.status))
    err.status = res.status
    throw err
  }
  if (res.status === 204) return null
  try {
    return await res.json()
  } catch (err) {
    if (err?.name === 'AbortError') throw err // the timeout: request() explains it
    throw new Error('The server sent a reply that could not be read. Please try again.')
  }
}

export function buildForm(data, file) {
  const form = new FormData()
  form.append('name', data.name)
  form.append('email', data.email)
  form.append('mobile', data.mobile)
  if (data.id) form.append('id', data.id)
  if (file) form.append('image', file)
  return form
}

// Customer calls are for signed-in administrators: they carry the token (see `authed` below).
export async function getCustomers() {
  // The API is paginated. We page through to the end so the list stays a
  // plain array for the UI (the table is small in practice).
  let all = []
  let nextToken = null
  do {
    const qs = nextToken ? `?limit=1000&next_token=${encodeURIComponent(nextToken)}` : ''
    const body = await authed(`/customers${qs}`)
    all = all.concat(body.customers || [])
    nextToken = body.next_token || null
  } while (nextToken)
  return all
}

export const addCustomer = (data, file) =>
  authed('/customers', { method: 'POST', body: buildForm(data, file) })

export function updateCustomer(id, data, file) {
  // The three editable fields are always sent (the id never changes); the image only when a new one was chosen.
  const form = new FormData()
  if (data.name !== undefined) form.append('name', data.name)
  if (data.email !== undefined) form.append('email', data.email)
  if (data.mobile !== undefined) form.append('mobile', data.mobile)
  if (file) form.append('image', file)
  return authed(`/customers/${encodeURIComponent(id)}`, { method: 'PUT', body: form })
}

export const deleteCustomer = (id) =>
  authed(`/customers/${encodeURIComponent(id)}`, { method: 'DELETE' })


// ---------------------------------------------------------------- website menus

const JSON_HEADERS = { 'Content-Type': 'application/json' }

// A call that needs the administrator's token. A refused token ends the session, so the
// admin page can send the person back to the sign-in form.
async function authed(path, options = {}) {
  const session = getSession()
  const headers = { ...options.headers }
  if (session) headers.Authorization = `Bearer ${session.access_token}`
  try {
    return await request(path, { ...options, headers })
  } catch (err) {
    // only the token that was refused: somebody may have signed in again while this call was on its way
    if (err.status === 401 && getSession()?.access_token === session?.access_token) clearSession()
    throw err
  }
}

const menuPath = (id) => `/api/menus/${encodeURIComponent(id)}`

export const login = (username, password) =>
  request('/api/auth/login', {
    method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ username, password }),
  })

// A visitor makes an account. Nothing secret comes back: the password is only ever hashed on the server.
export const register = (data) =>
  request('/api/auth/register', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data) })

// Forgot Password: ask for a code, check it (the answer is a one-time reset token), then set the new password.
// The answers say the same thing whether or not the email has an account.
export const requestPasswordReset = (email) =>
  request('/api/auth/password-reset/request', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ email }) })
export const verifyPasswordResetCode = (email, code) =>
  request('/api/auth/password-reset/verify', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ email, code }) })
export const resetPassword = (email, resetToken, password, confirm) =>
  request('/api/auth/password-reset/confirm', {
    method: 'POST', headers: JSON_HEADERS,
    body: JSON.stringify({ email, reset_token: resetToken, new_password: password, confirm_password: confirm }),
  })

// Who the stored token belongs to; a refused token ends the session.
export const me = () => authed('/api/auth/me')

// What visitors see: active menus in display order. Never sends the token.
export const getPublicMenus = (options = {}) => request('/api/menus', options)

// What the administrator manages: every menu, active or not.
export const getAdminMenus = () => authed('/api/menus')

export const createMenu = (data) =>
  authed('/api/menus', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data) })

export const updateMenu = (id, data) =>
  authed(menuPath(id), { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(data) })

// A menu with submenus is only deleted together with them, so that has to be asked for.
export const deleteMenu = (id, { cascade = false } = {}) =>
  authed(`${menuPath(id)}${cascade ? '?cascade=true' : ''}`, { method: 'DELETE' })

// ---------------------------------------------------------------- website content and its pictures

const contentPath = (id, action = '') => `/api/content/${encodeURIComponent(id)}${action}`
const json = (method, data) => ({ method, headers: JSON_HEADERS, body: JSON.stringify(data) })

// What visitors see: published, visible blocks. Never sends the token.
export const getPublicContent = (section) => request(`/api/content?section_name=${encodeURIComponent(section)}`)
// The same page with its unpublished changes, for an administrator.
export const getPreviewContent = (section) => authed(`/api/content/preview?section_name=${encodeURIComponent(section)}`)

export const getAdminContent = () => authed('/api/content')
export const getContent = (id) => authed(contentPath(id))
// The published listing at an address (a custom URL that no menu leads to).
export const lookupContent = (path) => request(`/api/content/lookup?path=${encodeURIComponent(path)}`)
export const createContent = (data) => authed('/api/content', json('POST', data))
export const updateContent = (id, data) => authed(contentPath(id), json('PUT', data))
export const deleteContent = (id, deleteImages = false) =>
  authed(contentPath(id, deleteImages ? '?delete_images=true' : ''), { method: 'DELETE' })
export const setContentVisibility = (id, visible) => authed(contentPath(id, '/visibility'), json('PUT', { visible }))
export const orderContent = (ids) => authed('/api/content/order', json('PUT', { ids }))
export const publishContent = (id) => authed(contentPath(id, '/publish'), { method: 'POST' })
export const unpublishContent = (id) => authed(contentPath(id, '/unpublish'), { method: 'POST' })
export const publishPage = (section, pageKey) =>
  authed('/api/content/publish', json('POST', { section_name: section, page_key: pageKey }))

const imagePath = (id) => `/api/images/${encodeURIComponent(id)}`
function imageForm(file, alt) {
  const form = new FormData()
  if (file) form.append('image', file)
  if (alt !== undefined) form.append('alt', alt)
  return form
}
export const getImages = () => authed('/api/images')
// XMLHttpRequest rather than fetch: only it can say how much of a file has been sent.
export function uploadImage(file, alt = '', onProgress = () => {}) {
  const session = getSession()
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', `${BASE}/api/images`)
    if (session) xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`)
    xhr.timeout = UPLOAD_TIMEOUT_MS
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(event.loaded / event.total) }
    xhr.onerror = () => reject(new Error('Cannot reach the server. Is the backend running?'))
    xhr.ontimeout = () => reject(new Error(TIMEOUT_MESSAGE))
    xhr.onload = () => {
      let body = null
      try { body = JSON.parse(xhr.responseText) } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && body) return resolve(body)
      const error = new Error(xhr.status < 300 ? 'The server sent a reply that could not be read. Please try again.'
        : errorMessage(body, xhr.status))
      error.status = xhr.status
      if (xhr.status === 401 && getSession()?.access_token === session?.access_token) clearSession()
      return reject(error)
    }
    xhr.send(imageForm(file, alt))
  })
}
export const replaceImage = (id, file) => authed(imagePath(id), { method: 'PUT', body: imageForm(file) })
export const describeImage = (id, alt) => authed(imagePath(id), { method: 'PUT', body: imageForm(null, alt) })
export const deleteImage = (id) => authed(imagePath(id), { method: 'DELETE' })

// ---------------------------------------------------------------- users and roles (administrators)

export const getUsers = () => authed('/api/users')
export const getRoles = () => authed('/api/roles')

export const assignRole = (userId, roleId) =>
  authed(`/api/users/${encodeURIComponent(userId)}/roles`, {
    method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ role_id: roleId }),
  })

export const removeRole = (userId, roleId) =>
  authed(`/api/users/${encodeURIComponent(userId)}/roles/${encodeURIComponent(roleId)}`, { method: 'DELETE' })

// status: 'active' or 'disabled'. A deactivated account cannot sign in and its open sessions end at once.
export const setUserStatus = (userId, status) =>
  authed(`/api/users/${encodeURIComponent(userId)}/status`, {
    method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ status }),
  })

// The one way to sign out (it also revokes the token on the server, so a copy of it stops working): forget the session here, then (best effort) revoke its token on the server.
// Nothing is sent when there is no session any more, e.g. the server already refused it with a 401.
export function endSession() {
  const session = getSession()
  if (!session) return
  clearSession()
  request('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${session.access_token}` } })
    .catch(() => {}) // the token also expires by itself
}

// ---------------------------------------------------------------- Book Now / Request a Quote

// Sent by any visitor; nothing personal comes back, only a reference.
export const sendInquiry = (data) =>
  request('/api/inquiries', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(data) })

export const getInquiries = () => authed('/api/inquiries')

export const setInquiryStatus = (id, status) =>
  authed(`/api/inquiries/${encodeURIComponent(id)}`, {
    method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify({ status }),
  })

export const deleteInquiry = (id) =>
  authed(`/api/inquiries/${encodeURIComponent(id)}`, { method: 'DELETE' })
