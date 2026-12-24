import { ADMIN_PASSWORD, ADMIN_USER, DROPDOWNS } from '../env.js'

// The public navigation bar and the admin menu manager.
export class MenusPage {
  constructor(page) {
    this.page = page
    this.nav = page.getByRole('navigation', { name: 'Main' })

    this.username = page.getByLabel('Email or username')
    this.password = page.getByLabel('Password')
    this.signInButton = page.getByRole('button', { name: 'Sign in' })
    this.signOutButton = page.getByRole('button', { name: 'Sign out' })

    this.table = page.getByRole('region', { name: 'Menus' })
    this.addButton = page.getByRole('button', { name: 'Add Parent Menu' })
    this.dialog = page.getByRole('dialog')
    this.confirm = page.getByRole('alertdialog')
    this.successToast = page.locator('.toast-success')
    this.errorToast = page.locator('.toast-error')
  }

  // On a phone the list sits behind a "Menu" button: open it, so the links can be seen and clicked.
  async showNav() {
    const toggle = this.page.getByRole('button', { name: 'Menu', exact: true })
    if (await toggle.isVisible() && (await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }

  async openWebsite() {
    await this.page.goto('/')
    await this.page.locator('#site-nav a').first().waitFor({ state: 'attached' }) // role queries skip a hidden phone menu
    await this.showNav()
  }

  toggle(name) {
    return this.nav.getByRole('button', { name: `${name} submenu` })
  }

  async openDropdown(name) {
    await this.showNav()
    const toggle = this.toggle(name)
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  }

  // Click a navigation item (on a phone, after opening the Menu button; in a dropdown, after opening it).
  async openMenu(name) {
    await this.showNav()
    const parent = Object.keys(DROPDOWNS).find((key) => DROPDOWNS[key].includes(name))
    if (parent) await this.openDropdown(parent)
    await this.nav.getByRole('link', { name, exact: true }).click()
  }

  // Link texts in the navigation, also while a phone's collapsed menu is hidden.
  async navNames() {
    await this.page.locator('#site-nav a').first().waitFor({ state: 'attached' })
    return (await this.page.locator('#site-nav a').allTextContents()).map((t) => t.trim())
  }

  async signIn(username = ADMIN_USER, password = ADMIN_PASSWORD) {
    await this.username.fill(username)
    await this.password.fill(password)
    await this.signInButton.click()
  }

  async openAdmin() {
    await this.page.goto('/admin')
    await this.signIn()
    await this.table.waitFor()
  }

  row(name) {
    return this.table.locator('tbody tr', { has: this.page.getByRole('cell', { name, exact: true }) })
  }

  async add({ name, url, order, status, style }) {
    await this.addButton.click()
    await this.dialog.getByLabel('Menu name').fill(name)
    await this.dialog.getByLabel('URL or route').fill(url)
    if (order !== undefined) await this.dialog.getByLabel('Display order').fill(String(order))
    if (status) await this.dialog.getByLabel('Status').selectOption(status)
    if (style) await this.dialog.getByLabel('Appearance').selectOption(style)
    await this.dialog.getByRole('button', { name: 'Add menu' }).click()
  }

  async edit(currentName, { name, url, order, status }) {
    await this.row(currentName).getByRole('button', { name: `Edit ${currentName}` }).click()
    if (name !== undefined) await this.dialog.getByLabel('Menu name').fill(name)
    if (url !== undefined) await this.dialog.getByLabel('URL or route').fill(url)
    if (order !== undefined) await this.dialog.getByLabel('Display order').fill(String(order))
    if (status) await this.dialog.getByLabel('Status').selectOption(status)
    await this.dialog.getByRole('button', { name: 'Save changes' }).click()
  }
}
