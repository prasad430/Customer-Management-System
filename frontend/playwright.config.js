import { defineConfig, devices } from '@playwright/test'
import { ADMIN_PASSWORD, API_URL, UI_PORT, UI_URL, API_PORT } from './e2e/env.js'

// The suite always starts its own servers: the real API on an in-memory AWS
// (backend/tests/e2e_server.py) and a Vite dev server pointed at it.
// reuseExistingServer stays false so a test can never reach a server that is
// connected to real data.
const python = process.env.E2E_PYTHON ||
  (process.platform === 'win32' ? '.venv\\Scripts\\python.exe' : '.venv/bin/python')

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : 4,
  reporter: [['list'], ['html', { open: 'never' }]],
  // The mock API makes its AWS calls one at a time (see backend/tests/e2e_server.py), so while several
  // workers are running, a page's data, an upload or a delete can queue behind the others: one request
  // idle takes 50-250 ms, and the traces of failed runs showed it waiting 2-5 s at four workers. Waits
  // that were sized for an idle server (5 s to see something, 10 s to click) therefore get headroom. They
  // still end the moment the condition is true, so passing tests are not slower; only a real failure
  // takes the full time to be reported.
  expect: { timeout: 15000 },
  use: {
    baseURL: UI_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    actionTimeout: 20000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 5'] } },
  ],
  webServer: [
    {
      command: `${python} tests/e2e_server.py --port ${API_PORT} --origin ${UI_URL}`,
      cwd: '../backend',
      url: `${API_URL}/health`,
      env: { E2E_ADMIN_PASSWORD: ADMIN_PASSWORD },
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${UI_PORT} --strictPort`,
      url: UI_URL,
      env: { VITE_API_BASE_URL: API_URL },
      reuseExistingServer: false,
      timeout: 60000,
    },
  ],
})
