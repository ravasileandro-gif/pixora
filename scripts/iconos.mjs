// Genera los íconos PNG de la PWA a partir de public/logo.svg (render en el navegador). Uso: node scripts/iconos.mjs
import { chromium } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
const svg = readFileSync('public/logo.svg', 'utf8')
const b = await chromium.launch({ channel: process.env.CANAL ?? 'msedge' })
const p = await b.newPage()
for (const [name, size, pad] of [['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['icon-maskable-512.png', 512, 0.18]]) {
  const data = await p.evaluate(async ([svg, size, pad]) => {
    const img = new Image()
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)))
    await img.decode()
    const c = document.createElement('canvas'); c.width = c.height = size
    const g = c.getContext('2d')
    if (pad) { g.fillStyle = '#1b1d22'; g.fillRect(0, 0, size, size) } // maskable: fondo a sangre y zona segura
    const inset = size * pad
    g.drawImage(img, inset, inset, size - 2 * inset, size - 2 * inset)
    return c.toDataURL('image/png').split(',')[1]
  }, [svg, size, pad])
  writeFileSync('public/' + name, Buffer.from(data, 'base64'))
  console.log('public/' + name)
}
await b.close()
