import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{js,jsx}'], // e2e/ belongs to Playwright
    setupFiles: ['src/__tests__/setup.js'],
    testTimeout: 20000, // the illustrated pages are large for jsdom's role queries
  },
})
