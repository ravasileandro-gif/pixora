import { defineConfig } from '@playwright/test'

// Prueba la app de escritorio (Electron) sobre el build: npm run build antes.
export default defineConfig({ testDir: 'e2e-desktop', timeout: 120_000, reporter: [['list']], workers: 1 })
