// Parent menus and submenus, and role-based access: the public dropdown, the admin tree, the Users
// page, and what a regular account is refused. One shared mock server, so every test names its own things.
import { randomBytes } from 'node:crypto'
import { ADMIN_PASSWORD, ADMIN_USER, API_URL } from './env.js'
import { expect, test as base } from './fixtures.js'
import { MenusPage } from './pages/MenusPage.js'

const test = base.extend({
  menusPage: async ({ page }, use) => { await use(new MenusPage(page)) },

  admin: async ({ request }, use) => {
    const login = await request.post(`${API_URL}/api/auth/login`, { data: { username: ADMIN_USER, password: ADMIN_PASSWORD } })
    expect(login.status()).toBe(200)
    const headers = { Authorization: `Bearer ${(await login.json()).access_token}` }
    const create = async (body) => {
      const r = await request.post(`${API_URL}/api/menus`, { headers, data: body })
      expect(r.status(), JSON.stringify(await r.json())).toBe(201)
      return r.json()
    }
    await use({ headers, create })
  },

  // names of this test's own, removed (with their submenus) afterwards
  label: async ({ unique, admin, request }, use) => {
    const mark = unique('').slice(4).trim()
    await use((what = 'Menu') => `Zz ${what} ${mark}`)
    const all = await (await request.get(`${API_URL}/api/menus`, { headers: admin.headers })).json()
    for (const m of all.filter((x) => x.menu_name.startsWith('Zz ') && x.menu_name.endsWith(mark) && !x.parent_menu_id)) {
      await request.delete(`${API_URL}/api/menus/${m.menu_id}?cascade=true`, { headers: admin.headers })
    }
  },

  // an account of this test's own, with a signed-in token
  member: async ({ request }, use) => {
    const token = randomBytes(5).toString('hex')
    const who = { username: `member-${token}`, email: `member-${token}@example.com`, password: `pw-${randomBytes(9).toString('base64url')}` }
    expect((await request.post(`${API_URL}/api/auth/register`, { data: who })).status()).toBe(201)
    const login = await request.post(`${API_URL}/api/auth/login`, { data: { username: who.username, password: who.password } })
    expect(login.status()).toBe(200)
    const body = await login.json()
    await use({ ...who, headers: { Authorization: `Bearer ${body.access_token}` }, roles: body.roles })
  },
})

const opensDropdown = (menusPage, name) => menusPage.openDropdown(name)

test.describe('public navigation: dropdown', () => {
  test('a menu with active submenus opens a dropdown of them, in order; inactive ones are hidden', async ({ page, menusPage, admin, label }) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    await admin.create({ menu_name: label('Second'), menu_url: '/zz-second', parent_menu_id: main.menu_id, display_order: 2 })
    await admin.create({ menu_name: label('First'), menu_url: '/zz-first', parent_menu_id: main.menu_id, display_order: 1 })
    await admin.create({ menu_name: label('Off'), menu_url: '/zz-off', parent_menu_id: main.menu_id, display_order: 3, status: 'inactive' })

    await menusPage.openWebsite()
    await opensDropdown(menusPage, label('Main'))
    const item = menusPage.nav.locator('li.site-has-sub', { has: page.getByRole('button', { name: `${label('Main')} submenu` }) })
    await expect(item.locator('ul.site-submenu a')).toHaveText([label('First'), label('Second')])
    await expect(menusPage.nav.getByRole('link', { name: label('Off') })).toHaveCount(0)
  })

  test('choosing a submenu opens its page', async ({ page, menusPage, admin, label }) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    await admin.create({ menu_name: label('Kid'), menu_url: '/zz-kid', parent_menu_id: main.menu_id })
    await menusPage.openWebsite()
    await opensDropdown(menusPage, label('Main'))
    await menusPage.nav.getByRole('link', { name: label('Kid'), exact: true }).click()
    await expect(page).toHaveURL(/\/zz-kid$/)
  })

  test('a menu without submenus is a plain link; an inactive parent hides its active submenus', async ({ menusPage, admin, label }) => {
    const plain = await admin.create({ menu_name: label('Plain'), menu_url: '/zz-plain' })
    const closed = await admin.create({ menu_name: label('Closed'), menu_url: '/zz-closed', status: 'inactive' })
    await admin.create({ menu_name: label('Orphan'), menu_url: '/zz-orphan', parent_menu_id: closed.menu_id })
    await menusPage.openWebsite()
    await expect.poll(async () => (await menusPage.navNames()).includes(label('Plain'))).toBe(true)
    const names = await menusPage.navNames()
    expect(names).not.toContain(label('Closed'))
    expect(names).not.toContain(label('Orphan'))
    await expect(menusPage.nav.getByRole('button', { name: `${label('Plain')} submenu` })).toHaveCount(0)
    expect(plain.parent_menu_id ?? null).toBeNull()
  })

  const oneChild = async (admin, label) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    await admin.create({ menu_name: label('Kid'), menu_url: '/zz-kid', parent_menu_id: main.menu_id })
  }

  test('Escape and a click outside close the dropdown', async ({ page, menusPage, admin, label }) => {
    await oneChild(admin, label)
    await menusPage.openWebsite()
    const toggle = menusPage.toggle(label('Main'))
    const kid = menusPage.nav.getByRole('link', { name: label('Kid'), exact: true })
    await toggle.click()
    await expect(kid).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(kid).toBeHidden()
    await toggle.click()
    await page.getByRole('contentinfo').click({ position: { x: 3, y: 3 } })
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(kid).toBeHidden()
  })

  test('the keyboard opens it, moves into it and follows a link', async ({ page, menusPage, admin, label }) => {
    await oneChild(admin, label)
    await menusPage.openWebsite()
    const toggle = menusPage.toggle(label('Main'))
    const kid = menusPage.nav.getByRole('link', { name: label('Kid'), exact: true })
    await toggle.focus()
    await expect(kid).toBeHidden() // focus alone opens nothing
    await page.keyboard.press('ArrowDown')
    await expect(kid).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(toggle).toBeFocused()
    await expect(kid).toBeHidden()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await expect(kid).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/zz-kid$/)
    await expect(kid).toBeHidden()
  })

  test('on a desktop, hovering opens it below its menu and in front of the hero', async ({ page, menusPage, isMobile }) => {
    test.skip(isMobile, 'a phone has no pointer to hover with')
    await menusPage.openWebsite()
    const toggle = menusPage.toggle('Location')
    await toggle.hover()
    const last = menusPage.nav.getByRole('link', { name: 'Hyderabad', exact: true })
    await expect(last).toBeVisible()
    await page.waitForTimeout(300) // the drop-in animation has finished
    const parent = await toggle.boundingBox()
    const list = await menusPage.nav.locator('li.site-has-sub.open ul').boundingBox()
    expect(list.y).toBeGreaterThanOrEqual(parent.y + parent.height)
    expect(Math.abs(list.x - parent.x)).toBeLessThan(40)
    // the last entry hangs over the hero and is what a click there would reach
    const box = await last.boundingBox()
    const onTop = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('a')?.textContent,
      [box.x + box.width / 2, box.y + box.height / 2])
    expect(onTop).toBe('Hyderabad')
    await last.hover() // travelling down to the list keeps it open
    await expect(last).toBeVisible()
    await page.mouse.move(2, 600)
    await expect(last).toBeHidden()
  })

  test('opening one dropdown after another works, and each stays inside the window', async ({ page, menusPage }) => {
    await menusPage.openWebsite()
    for (const name of ['Location', 'Car']) {
      await menusPage.openDropdown(name)
      await page.waitForTimeout(300)
      const list = await menusPage.nav.locator('li.site-has-sub.open ul').boundingBox()
      expect(list.x).toBeGreaterThanOrEqual(0)
      expect(list.x + list.width).toBeLessThanOrEqual(page.viewportSize().width + 1)
    }
  })
})

test.describe('admin: main menus and submenus', () => {
  test('adds a submenu with the parent dropdown, shows it indented, and it appears on the website', async ({ page, menusPage, admin, label }) => {
    const mainName = label('Main')
    const kidName = label('Kid')
    await admin.create({ menu_name: mainName, menu_url: '/zz-main' })
    await menusPage.openAdmin()

    await menusPage.page.getByRole('button', { name: 'Add Submenu', exact: true }).click()
    const dialog = menusPage.dialog
    await expect(dialog.getByRole('heading', { name: 'Add submenu' })).toBeVisible()
    await dialog.getByLabel('Submenu name').fill(kidName)
    await dialog.getByLabel('URL or route').fill('/zz-kid')
    await dialog.getByRole('button', { name: 'Add submenu' }).click()
    await expect(dialog.getByText('Choose the menu this submenu belongs under.')).toBeVisible()
    await dialog.getByLabel('Parent menu').selectOption({ label: mainName })
    await dialog.getByRole('button', { name: 'Add submenu' }).click()

    await expect(menusPage.successToast).toContainText(`Submenu '${kidName}' added.`)
    const mainRow = menusPage.table.locator('tbody tr', { hasText: mainName })
    const kidRow = menusPage.table.locator('tbody tr', { hasText: kidName })
    await expect(mainRow).toHaveAttribute('data-level', '1')
    await expect(kidRow).toHaveAttribute('data-level', '2')
    await expect(mainRow).toContainText('1 submenu')

    await menusPage.openWebsite()
    await opensDropdown(menusPage, mainName)
    await expect(menusPage.nav.getByRole('link', { name: kidName, exact: true })).toBeVisible()
  })

  test('a main menu folds and unfolds its submenus', async ({ menusPage, admin, label }) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    const kidName = label('Kid')
    await admin.create({ menu_name: kidName, menu_url: '/zz-kid', parent_menu_id: main.menu_id })
    await menusPage.openAdmin()
    const kid = menusPage.table.locator('tbody tr', { hasText: kidName })
    await expect(kid).toBeVisible()
    await menusPage.page.getByRole('button', { name: `Collapse ${label('Main')}` }).click()
    await expect(kid).toHaveCount(0)
    await menusPage.page.getByRole('button', { name: `Expand ${label('Main')}` }).click()
    await expect(kid).toBeVisible()
  })

  test('deleting a menu with submenus says so and removes them together', async ({ menusPage, admin, label, request }) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    const kid = await admin.create({ menu_name: label('Kid'), menu_url: '/zz-kid', parent_menu_id: main.menu_id })
    await menusPage.openAdmin()
    await menusPage.table.locator('tbody tr', { hasText: label('Main') }).getByRole('button', { name: `Delete ${label('Main')}` }).click()
    await expect(menusPage.confirm).toContainText(label('Kid'))
    await menusPage.confirm.getByRole('button', { name: 'Delete menu' }).click()
    await expect(menusPage.successToast).toContainText('deleted')
    expect((await request.get(`${API_URL}/api/menus/${kid.menu_id}`, { headers: admin.headers })).status()).toBe(404)
  })

  test('the server refuses a delete without cascade, a self-parent, a third level and a missing parent', async ({ request, admin, label }) => {
    const main = await admin.create({ menu_name: label('Main'), menu_url: '/zz-main' })
    const kid = await admin.create({ menu_name: label('Kid'), menu_url: '/zz-kid', parent_menu_id: main.menu_id })
    const base = `${API_URL}/api/menus`
    expect((await request.delete(`${base}/${main.menu_id}`, { headers: admin.headers })).status()).toBe(409)
    expect((await request.put(`${base}/${main.menu_id}`, { headers: admin.headers, data: { parent_menu_id: main.menu_id } })).status()).toBe(422)
    expect((await request.put(`${base}/${main.menu_id}`, { headers: admin.headers, data: { parent_menu_id: kid.menu_id } })).status()).toBe(422)
    expect((await request.post(base, { headers: admin.headers, data: { menu_name: label('Deep'), menu_url: '/zz-deep', parent_menu_id: kid.menu_id } })).status()).toBe(422)
    expect((await request.post(base, { headers: admin.headers, data: { menu_name: label('Lost'), menu_url: '/zz-lost', parent_menu_id: 'no-such-menu' } })).status()).toBe(422)
  })
})

test.describe('admin changes reach the website', () => {
  test('create a parent and a child, move the child, switch it off and on', async ({ page, menusPage, admin, label, request }) => {
    const first = label('First')
    const second = label('Second')
    const kid = label('Kid')
    await admin.create({ menu_name: second, menu_url: '/zz-second' })
    const holder = await admin.create({ menu_name: label('Holder'), menu_url: '/zz-holder' })
    await admin.create({ menu_name: label('Other'), menu_url: '/zz-other', parent_menu_id: holder.menu_id })
    await menusPage.openAdmin()

    await menusPage.add({ name: first, url: '/zz-first' })
    await expect(menusPage.successToast).toContainText(`Menu '${first}' added.`)
    await menusPage.row(first).getByRole('button', { name: `Add submenu to ${first}` }).click()
    await menusPage.dialog.getByLabel('Submenu name').fill(kid)
    await menusPage.dialog.getByLabel('URL or route').fill('/zz-kid')
    await menusPage.dialog.getByRole('button', { name: 'Add submenu' }).click()
    await expect(menusPage.successToast).toContainText(`Submenu '${kid}' added.`)

    const row = menusPage.table.locator('tbody tr', { hasText: kid })
    await row.getByRole('button', { name: `Edit ${kid}` }).click()
    await menusPage.dialog.getByLabel('Parent menu').selectOption({ label: second })
    await menusPage.dialog.getByRole('button', { name: 'Save changes' }).click()
    await expect(menusPage.successToast).toContainText(`Submenu '${kid}' updated.`)

    const all = await (await request.get(`${API_URL}/api/menus`, { headers: admin.headers })).json()
    expect(all.find((m) => m.menu_name === kid).parent_menu_id).toBe(all.find((m) => m.menu_name === second).menu_id)

    await menusPage.openWebsite()
    await opensDropdown(menusPage, second)
    await expect(menusPage.nav.getByRole('link', { name: kid, exact: true })).toBeVisible()
    await expect(menusPage.toggle(first)).toHaveCount(0) // left without submenus: a plain link again

    await page.goto('/admin')
    await row.getByRole('button', { name: `Deactivate ${kid}` }).click()
    await expect(row).toContainText('Inactive')
    await menusPage.openWebsite()
    await expect(menusPage.toggle(second)).toHaveCount(0)
    expect(await menusPage.navNames()).not.toContain(kid)

    await page.goto('/admin')
    await row.getByRole('button', { name: `Activate ${kid}` }).click()
    await expect(row.getByRole('button', { name: `Deactivate ${kid}` })).toBeVisible()
    await menusPage.openWebsite()
    await opensDropdown(menusPage, second)
    await expect(menusPage.nav.getByRole('link', { name: kid, exact: true })).toBeVisible()
  })
})

test.describe('roles', () => {
  test('a new account is a regular user and is refused every administrator API', async ({ request, member }) => {
    expect(member.roles).toEqual(['user'])
    for (const [method, path] of [['get', '/api/users'], ['get', '/api/roles'], ['get', '/customers'], ['get', '/api/inquiries']]) {
      expect((await request[method](`${API_URL}${path}`, { headers: member.headers })).status(), path).toBe(403)
    }
    const b = `${API_URL}/api/menus`
    expect((await request.post(b, { headers: member.headers, data: { menu_name: 'X', menu_url: '/x' } })).status()).toBe(403)
    expect((await request.put(`${b}/whatever`, { headers: member.headers, data: { menu_name: 'X' } })).status()).toBe(403)
    expect((await request.delete(`${b}/whatever`, { headers: member.headers })).status()).toBe(403)
    expect((await request.get(`${API_URL}/api/users`)).status()).toBe(401)
  })

  test('the administrator gives a role in the Users page and takes it away; the effect is immediate', async ({ page, menusPage, request, member }) => {
    await menusPage.openAdmin()
    await page.getByRole('link', { name: 'Users', exact: true }).click()
    await expect(page).toHaveURL(/\/admin\/users$/)
    const row = page.getByRole('region', { name: 'Users' }).locator('tbody tr', { hasText: member.username })
    await expect(row).toContainText(member.email)

    expect((await request.get(`${API_URL}/api/users`, { headers: member.headers })).status()).toBe(403)
    await row.getByLabel(`Role to give ${member.username}`).selectOption('admin')
    await row.getByRole('button', { name: `Add role to ${member.username}` }).click()
    await expect(menusPage.successToast).toContainText(`Gave the admin role to ${member.username}.`)
    expect((await request.get(`${API_URL}/api/users`, { headers: member.headers })).status()).toBe(200) // same token, new role

    await row.getByRole('button', { name: `Remove role admin from ${member.username}` }).click()
    await menusPage.confirm.getByRole('button', { name: 'Remove role' }).click()
    await expect(menusPage.successToast).toContainText(`Removed the admin role from ${member.username}.`)
    expect((await request.get(`${API_URL}/api/users`, { headers: member.headers })).status()).toBe(403) // and it ends at once
  })

  test('a person who becomes an administrator can open the dashboard without signing in again', async ({ page, menusPage, request, admin, member }) => {
    await page.goto('/admin')
    await menusPage.signIn(member.username, member.password)
    await expect(page).toHaveURL(/\/account$/)
    const users = await (await request.get(`${API_URL}/api/users`, { headers: admin.headers })).json()
    const mine = users.find((u) => u.username === member.username)
    expect((await request.post(`${API_URL}/api/users/${mine.user_id}/roles`, { headers: admin.headers, data: { role_id: 'admin' } })).status()).toBe(201)
    await page.goto('/admin')
    await expect(menusPage.table).toBeVisible()
    expect((await request.delete(`${API_URL}/api/users/${mine.user_id}/roles/admin`, { headers: admin.headers })).status()).toBe(204)
  })

  test('the same role cannot be given twice, and an unknown role or user is refused', async ({ request, admin, member }) => {
    const users = await (await request.get(`${API_URL}/api/users`, { headers: admin.headers })).json()
    const mine = users.find((u) => u.username === member.username)
    const post = (id, role) => request.post(`${API_URL}/api/users/${id}/roles`, { headers: admin.headers, data: { role_id: role } })
    expect((await post(mine.user_id, 'user')).status()).toBe(409)
    expect((await post(mine.user_id, 'nope')).status()).toBe(404)
    expect((await post('no-such-user', 'admin')).status()).toBe(404)
  })

  test('usernames and emails are unique, whatever their capitals', async ({ request, member }) => {
    const again = (extra) => request.post(`${API_URL}/api/auth/register`, {
      data: { username: member.username, email: member.email, password: member.password, ...extra } })
    expect((await again({ username: member.username.toUpperCase(), email: 'other-' + member.email })).status()).toBe(409)
    expect((await again({ username: 'other-' + member.username, email: member.email.toUpperCase() })).status()).toBe(409)
  })
})

test.describe('account status', () => {
  const rowOf = (page, name) => page.getByRole('region', { name: 'Users' }).locator('tbody tr', { hasText: name })

  test('the administrator deactivates an account in the Users page: sign-in and open sessions stop at once, and stay stopped', async ({ page, menusPage, request, member }) => {
    await menusPage.openAdmin()
    await page.getByRole('link', { name: 'Users', exact: true }).click()
    const row = rowOf(page, member.username)
    await expect(row.getByText('Active', { exact: true })).toBeVisible()
    expect((await request.get(`${API_URL}/api/auth/me`, { headers: member.headers })).status()).toBe(200)

    await row.getByRole('button', { name: `Deactivate ${member.username}` }).click()
    await expect(menusPage.confirm).toContainText('signed out at once')
    await menusPage.confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(row.getByText('Active', { exact: true })).toBeVisible()
    expect((await request.get(`${API_URL}/api/auth/me`, { headers: member.headers })).status()).toBe(200)

    await row.getByRole('button', { name: `Deactivate ${member.username}` }).click()
    await menusPage.confirm.getByRole('button', { name: 'Deactivate', exact: true }).click()
    await expect(menusPage.successToast).toContainText(`Deactivated ${member.username}.`)
    await expect(row.getByText('Deactivated', { exact: true })).toBeVisible()
    expect((await request.get(`${API_URL}/api/auth/me`, { headers: member.headers })).status()).toBe(401) // the open session ended
    const attempt = await request.post(`${API_URL}/api/auth/login`, { data: { username: member.username, password: member.password } })
    expect(attempt.status()).toBe(403)

    await row.getByRole('button', { name: `Activate ${member.username}` }).click()
    await expect(menusPage.confirm).toContainText('will be able to sign in again')
    await menusPage.confirm.getByRole('button', { name: 'Activate', exact: true }).click()
    await expect(menusPage.successToast).toContainText(`Activated ${member.username}.`)
    await expect(row.getByText('Active', { exact: true })).toBeVisible()
    expect((await request.get(`${API_URL}/api/auth/me`, { headers: member.headers })).status()).toBe(401) // the old session stays closed
    const again = await request.post(`${API_URL}/api/auth/login`, { data: { username: member.username, password: member.password } })
    expect(again.status()).toBe(200)
  })

  test('a deactivated account is told so on the sign-in form, and can sign in once it is activated', async ({ page, menusPage, request, admin, member }) => {
    const users = await (await request.get(`${API_URL}/api/users`, { headers: admin.headers })).json()
    const id = users.find((u) => u.username === member.username).user_id
    const put = (status) => request.put(`${API_URL}/api/users/${id}/status`, { headers: admin.headers, data: { status } })
    expect((await put('disabled')).status()).toBe(200)
    await page.goto('/admin')
    await menusPage.signIn(member.username, member.password)
    await expect(page.getByRole('alert').filter({ hasText: /disabled/i })).toBeVisible()
    await expect(page).toHaveURL(/\/admin$/)
    expect((await put('active')).status()).toBe(200)
    await menusPage.signIn(member.username, member.password)
    await expect(page).toHaveURL(/\/account$/)
  })

  test('only an administrator can change a status; an administrator cannot deactivate their own account', async ({ page, menusPage, request, admin, member }) => {
    const users = await (await request.get(`${API_URL}/api/users`, { headers: admin.headers })).json()
    const id = users.find((u) => u.username === member.username).user_id
    const url = `${API_URL}/api/users/${id}/status`
    expect((await request.put(url, { headers: member.headers, data: { status: 'disabled' } })).status()).toBe(403)
    expect((await request.put(url, { data: { status: 'disabled' } })).status()).toBe(401)
    expect((await request.put(url, { headers: admin.headers, data: { status: 'inactive' } })).status()).toBe(422)

    expect((await request.post(`${API_URL}/api/users/${id}/roles`, { headers: admin.headers, data: { role_id: 'admin' } })).status()).toBe(201)
    await page.goto('/admin')
    await menusPage.signIn(member.username, member.password)
    await expect(menusPage.table).toBeVisible()
    await page.getByRole('link', { name: 'Users', exact: true }).click()
    await rowOf(page, member.username).getByRole('button', { name: `Deactivate ${member.username}` }).click()
    await menusPage.confirm.getByRole('button', { name: 'Deactivate', exact: true }).click()
    await expect(menusPage.errorToast).toContainText('You cannot deactivate your own account.')
    await expect(rowOf(page, member.username).getByText('Active', { exact: true })).toBeVisible()
    expect((await request.delete(`${API_URL}/api/users/${id}/roles/admin`, { headers: admin.headers })).status()).toBe(204)
  })
})
