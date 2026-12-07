import { defineConfig } from '@playwright/test'

// End-to-end: the packaged renderer (`vite build` → dist/) in the real Electron app, demo mode.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
})
