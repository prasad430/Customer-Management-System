import { randomBytes } from 'node:crypto'

// Settings shared by the Playwright config and the tests, all for the
// throwaway mock server.
export const UI_PORT = 5199
export const API_PORT = 9300
export const UI_URL = `http://127.0.0.1:${UI_PORT}`
export const API_URL = `http://127.0.0.1:${API_PORT}`

// The administrator of the mock server (backend/tests/conftest.py). Its password is new on every
// run: made here, handed to the server by playwright.config.js, and inherited by the test workers.
export const ADMIN_USER = 'test-admin'
process.env.E2E_ADMIN_PASSWORD ||= randomBytes(18).toString('base64url')
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD

// The website's navigation as the mock server has it: the dropdown menus and what is under them
export const DROPDOWNS = {
  Location: ['Dehradun', 'Chandigarh', 'Shimla', 'Delhi', 'Hyderabad'],
  Car: ['Car Rental', 'Self Drive Cars', 'With Driver', 'Luxury Cars'],
  'Book Now': ['Book a Stay', 'Book a Car', 'Book a Tour'],
}
// every link of the bar, in order (a dropdown's own entry is a button, so its submenus stand in its place)
export const NAV_LINKS = [
  'Home', 'About Us', ...DROPDOWNS.Location, ...DROPDOWNS.Car, 'Tour', 'Services', ...DROPDOWNS['Book Now'], 'Request a Quote', 'Login', 'Register',
]
