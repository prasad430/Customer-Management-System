// User Management page (/admin/users) and the menu-tree helpers, against a fake in-memory API.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Root from '../Root.jsx'
import { buildTree, parentChoices } from '../menuTree.js'

const TOKEN = 'admin-token'
const verdict = (pass, text) => ({ pass, message: () => text })
expect.extend({
  toBeInTheDocument: (el) => verdict(Boolean(el?.isConnected), 'expected the element to be in the document'),
  toHaveTextContent: (el, text) => verdict(el.textContent.includes(text), `expected text "${text}" in "${el.textContent}"`),
})

const user = (id, username, roles = ['user'], extra = {}) => ({
  user_id: id, username, email: `${username}@example.com`, status: 'active', roles,
  created_at: '2026-02-01T10:00:00Z', updated_at: '2026-02-01T10:00:00Z', ...extra,
})
const ROLES = [
  { role_id: 'admin', role_name: 'admin', description: 'Full access', created_at: 'x' },
  { role_id: 'user', role_name: 'user', description: 'Regular user', created_at: 'x' },
]

let api
const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status })

async function fakeFetch(url, options = {}) {
  const { pathname } = new URL(url)
  const method = options.method || 'GET'
  const auth = (options.headers || {}).Authorization
  const body = options.body ? JSON.parse(options.body) : null
  api.calls.push({ method, pathname, auth, body })
  if (api.down) throw new TypeError('network down')
  if (pathname === '/api/menus') return reply(200, [])
  if (auth !== `Bearer ${TOKEN}`) return reply(401, { detail: 'Your session has expired. Please sign in again.' })
  if (api.forbidden) return reply(403, { detail: 'Only administrators can do this.' })
  if (pathname === '/api/roles') return reply(200, ROLES)
  if (pathname === '/api/users') return reply(200, api.users)
  const [, , , id, , roleId] = pathname.split('/')
  const found = api.users.find((u) => u.user_id === id)
  if (!found) return reply(404, { detail: 'User not found.' })
  if (api.refuse) return reply(409, { detail: api.refuse })
  if (pathname.endsWith('/status')) { found.status = body.status; return reply(200, found) }
  if (method === 'POST') { found.roles = [...found.roles, body.role_id]; return reply(201, found) }
  found.roles = found.roles.filter((r) => r !== roleId)
  return reply(204)
}

beforeEach(() => {
  api = { calls: [], down: false, forbidden: false, refuse: null, users: [user('u1', 'asha'), user('u2', 'ravi', ['user', 'admin']), user('u3', 'meera', [])] }
  vi.stubGlobal('fetch', fakeFetch)
  sessionStorage.clear()
  sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: TOKEN, username: 'owner', role: 'admin', roles: ['admin'] }))
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const openUsers = async () => {
  window.history.pushState({}, '', '/admin/users')
  render(<Root />)
  return screen.findByRole('region', { name: 'Users' })
}
const rowOf = (name) => screen.getByText(name, { selector: 'td' }).closest('tr')

describe('User Management page', () => {
  test('lists every account with its status and roles, sent with the token', async () => {
    await openUsers()
    expect(within(rowOf('asha')).getByText('asha@example.com')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Roles of ravi' })).getAllByRole('listitem').map((li) => li.textContent.replace('×', '')))
      .toEqual(['user', 'admin'])
    expect(within(screen.getByRole('list', { name: 'Roles of meera' })).getByText('No roles')).toBeInTheDocument()
    expect(screen.getByText('3 users · 1 administrator')).toBeInTheDocument()
    expect(api.calls.filter((c) => c.pathname === '/api/users' || c.pathname === '/api/roles').every((c) => c.auth === `Bearer ${TOKEN}`)).toBe(true)
  })

  test('gives a role: only roles the person does not have are offered', async () => {
    const u = userEvent.setup()
    await openUsers()
    const pick = within(rowOf('asha')).getByLabelText('Role to give asha')
    expect([...pick.options].map((o) => o.value)).toEqual(['admin'])
    await u.click(within(rowOf('asha')).getByRole('button', { name: 'Add role to asha' }))
    expect(await screen.findByText('Gave the admin role to asha.')).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'POST')).toMatchObject({ pathname: '/api/users/u1/roles', body: { role_id: 'admin' } })
    await waitFor(() => expect(screen.getByText('3 users · 2 administrators')).toBeInTheDocument())
  })

  test('removing a role asks first; Cancel changes nothing, Remove does it at once', async () => {
    const u = userEvent.setup()
    await openUsers()
    await u.click(screen.getByRole('button', { name: 'Remove role admin from ravi' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Remove this role?' })
    expect(dialog).toHaveTextContent('can no longer manage menus, users or customers')
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.calls.some((c) => c.method === 'DELETE')).toBe(false)

    await u.click(screen.getByRole('button', { name: 'Remove role admin from ravi' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove role' }))
    expect(await screen.findByText('Removed the admin role from ravi.')).toBeInTheDocument()
    expect(api.users[1].roles).toEqual(['user'])
    expect(api.calls.find((c) => c.method === 'DELETE').pathname).toBe('/api/users/u2/roles/admin')
  })

  test('shows the server\'s refusal (for example, removing your own admin role)', async () => {
    const u = userEvent.setup()
    await openUsers()
    api.refuse = 'You cannot remove your own admin role.'
    await u.click(screen.getByRole('button', { name: 'Remove role admin from ravi' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Remove role' }))
    expect(await screen.findByText('You cannot remove your own admin role.')).toBeInTheDocument()
    expect(api.users[1].roles).toEqual(['user', 'admin'])
  })

  test('shows each account\'s status with a button to change it', async () => {
    api.users[2].status = 'disabled'
    await openUsers()
    expect(within(rowOf('asha')).getByText('Active')).toBeInTheDocument()
    expect(within(rowOf('asha')).getByRole('button', { name: 'Deactivate asha' })).toBeInTheDocument()
    expect(within(rowOf('meera')).getByText('Deactivated')).toBeInTheDocument()
    expect(within(rowOf('meera')).getByRole('button', { name: 'Activate meera' })).toBeInTheDocument()
    expect(screen.getByText('3 users · 1 administrator · 1 deactivated')).toBeInTheDocument()
  })

  test('deactivating asks first; Cancel changes nothing, Deactivate does it and updates the row', async () => {
    const u = userEvent.setup()
    await openUsers()
    await u.click(screen.getByRole('button', { name: 'Deactivate asha' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Deactivate this account?' })
    expect(dialog).toHaveTextContent('signed out at once')
    expect(dialog).toHaveTextContent('Their roles are kept')
    await u.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false)
    expect(screen.queryByRole('alertdialog')).toBeNull()

    await u.click(screen.getByRole('button', { name: 'Deactivate asha' }))
    expect(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }).className).toContain('btn-danger')
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText('Deactivated asha.')).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'PUT')).toMatchObject({ pathname: '/api/users/u1/status', auth: `Bearer ${TOKEN}`, body: { status: 'disabled' } })
    await waitFor(() => expect(within(rowOf('asha')).getByText('Deactivated')).toBeInTheDocument())
    expect(within(rowOf('asha')).getByRole('button', { name: 'Activate asha' })).toBeInTheDocument()
    expect(rowOf('asha').className).toContain('row-inactive')
    expect(screen.getByText('3 users · 1 administrator · 1 deactivated')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  test('activating asks first, says old sessions stay closed, and activates', async () => {
    const u = userEvent.setup()
    api.users[2].status = 'disabled'
    await openUsers()
    await u.click(screen.getByRole('button', { name: 'Activate meera' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Activate this account?' })
    expect(dialog).toHaveTextContent('will be able to sign in again')
    expect(dialog).toHaveTextContent('stay closed')
    expect(within(dialog).getByRole('button', { name: 'Activate' }).className).not.toContain('btn-danger')
    await u.click(within(dialog).getByRole('button', { name: 'Activate' }))
    expect(await screen.findByText('Activated meera.')).toBeInTheDocument()
    expect(api.calls.find((c) => c.method === 'PUT')).toMatchObject({ pathname: '/api/users/u3/status', body: { status: 'active' } })
    await waitFor(() => expect(within(rowOf('meera')).getByText('Active')).toBeInTheDocument())
    expect(screen.getByText('3 users · 1 administrator')).toBeInTheDocument()
  })

  test('shows the server\'s refusal (the last administrator, your own account) and changes nothing', async () => {
    const u = userEvent.setup()
    await openUsers()
    api.refuse = 'This is the last active administrator. Give another account the admin role first.'
    await u.click(screen.getByRole('button', { name: 'Deactivate ravi' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText(/last active administrator/)).toBeInTheDocument()
    expect(within(rowOf('ravi')).getByText('Active')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  test('a session that ended while deciding (401) goes back to the sign-in form', async () => {
    const u = userEvent.setup()
    await openUsers()
    sessionStorage.setItem('ssHomeStayAdminSession', JSON.stringify({ access_token: 'stale', username: 'owner', role: 'admin', roles: ['admin'] }))
    await u.click(screen.getByRole('button', { name: 'Deactivate asha' }))
    await u.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
  })

  test('searches by username or email', async () => {
    const u = userEvent.setup()
    await openUsers()
    await u.type(screen.getByRole('searchbox', { name: 'Search users' }), 'rav')
    expect(screen.queryByText('asha', { selector: 'td' })).toBeNull()
    expect(screen.getByText('ravi', { selector: 'td' })).toBeInTheDocument()
    await u.clear(screen.getByRole('searchbox', { name: 'Search users' }))
    await u.type(screen.getByRole('searchbox', { name: 'Search users' }), 'nobody')
    expect(screen.getByText('No users match this search.')).toBeInTheDocument()
  })

  test('says so when there are no accounts, and when the list cannot be loaded (with Retry)', async () => {
    api.users = []
    window.history.pushState({}, '', '/admin/users')
    const { unmount } = render(<Root />)
    expect(await screen.findByText(/No accounts yet/)).toBeInTheDocument()
    unmount()

    api.down = true
    window.history.pushState({}, '', '/admin/users')
    render(<Root />)
    expect(await screen.findByText('Cannot reach the server. Is the backend running?')).toBeInTheDocument()
    api.down = false
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText(/No accounts yet/)).toBeInTheDocument()
  })

  test('a refusal (403) means the session is no longer an administrator\'s', async () => {
    api.forbidden = true
    window.history.pushState({}, '', '/admin/users')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(sessionStorage.getItem('ssHomeStayAdminSession')).toBeNull()
  })

  test('is reachable from the admin navigation, and a stranger sees only the sign-in form', async () => {
    const u = userEvent.setup()
    window.history.pushState({}, '', '/admin')
    render(<Root />)
    await u.click(await screen.findByRole('link', { name: 'Users' }))
    expect(await screen.findByRole('region', { name: 'Users' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin/users')

    cleanup()
    sessionStorage.clear()
    api.calls = []
    window.history.pushState({}, '', '/admin/users')
    render(<Root />)
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument()
    expect(api.calls.some((c) => c.pathname === '/api/users')).toBe(false)
  })
})

describe('menu tree helpers', () => {
  const m = (id, order, parent = null, extra = {}) => ({ menu_id: id, menu_name: id, display_order: order, parent_menu_id: parent, created_at: '2026-01-01', ...extra })

  test('buildTree puts submenus under their parent, each level by display order', () => {
    const tree = buildTree([m('b', 2), m('a1', 2, 'a'), m('a', 1), m('a0', 1, 'a'), m('c', 3)])
    expect(tree.map((n) => n.menu_id)).toEqual(['a', 'b', 'c'])
    expect(tree[0].children.map((n) => n.menu_id)).toEqual(['a0', 'a1'])
  })

  test('breaks ties by creation time, then id', () => {
    const tree = buildTree([m('y', 1, null, { created_at: '2026-01-02' }), m('x', 1, null, { created_at: '2026-01-02' }), m('z', 1, null, { created_at: '2026-01-01' })])
    expect(tree.map((n) => n.menu_id)).toEqual(['z', 'x', 'y'])
  })

  test('a submenu whose parent is missing (or itself) still shows, as a main menu', () => {
    expect(buildTree([m('orphan', 1, 'gone'), m('loop', 2, 'loop')]).map((n) => n.menu_id)).toEqual(['orphan', 'loop'])
  })

  test('does not change its input', () => {
    const list = [m('a', 1), m('b', 2, 'a')]
    const copy = JSON.parse(JSON.stringify(list))
    buildTree(list)
    expect(list).toEqual(copy)
  })

  test('parentChoices: main menus only, never itself, none when it has submenus', () => {
    const list = [m('a', 1), m('b', 2), m('c', 3, 'a')]
    expect(parentChoices(list).map((n) => n.menu_id)).toEqual(['a', 'b'])
    expect(parentChoices(list, list[2]).map((n) => n.menu_id)).toEqual(['a', 'b'])
    expect(parentChoices(list, list[1]).map((n) => n.menu_id)).toEqual(['a'])
    expect(parentChoices(list, list[0])).toEqual([])
  })
})
