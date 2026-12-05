// Abre una página de medición en Chromium con la GPU real (ANGLE/D3D11) y devuelve el texto de #out.
// Uso: node scripts/medir.mjs <url> [timeoutMs]
import { chromium } from '@playwright/test'
const [url, timeout = '180000'] = process.argv.slice(2)
const browser = await chromium.launch({
  channel: process.env.CANAL ?? 'msedge',
  headless: process.env.HEADED ? false : true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } })
page.on('console', m => { if (m.type() === 'error') console.error('[consola]', m.text()) })
await page.goto(url)
await page.waitForFunction(() => window.__done || /ERROR/.test(document.getElementById('out')?.textContent ?? ''), null, { timeout: Number(timeout) })
console.log(await page.locator('#out').textContent())
if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
await browser.close()
