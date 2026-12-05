import { defineConfig, devices } from '@playwright/test'

// Prueba la app construida (npm run build) como PWA: service worker, manifiesto y uso sin conexión.
const PORT = 4173
export default defineConfig({
  testDir: 'e2e-pwa',
  timeout: 120_000,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1440, height: 900 } },
  webServer: { command: `npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false },
  projects: [
    { name: 'edge', use: { ...devices['Desktop Edge'], channel: 'msedge', viewport: { width: 1440, height: 900 } } },
    ...(process.env.CHROME ? [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome', viewport: { width: 1440, height: 900 } } }] : []),
    ...(process.env.FIREFOX ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1440, height: 900 } } }] : []),
  ],
})
