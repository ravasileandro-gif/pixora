// Captura de la app en Edge con GPU real. Uso: node scripts/captura.mjs <url> <salida.png> [js a evaluar antes]
import { chromium } from '@playwright/test'
const [url, out, script] = process.argv.slice(2)
const browser = await chromium.launch({ channel: process.env.CANAL ?? 'msedge', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push(e.message))
await page.goto(url)
await page.waitForTimeout(800)
if (script) await page.evaluate(script)
await page.waitForTimeout(500)
await page.screenshot({ path: out })
console.log(errors.length ? 'ERRORES:\n' + errors.join('\n') : 'sin errores de consola')
await browser.close()
