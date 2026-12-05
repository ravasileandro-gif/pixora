import { expect, test } from '@playwright/test'
import { makeDng } from '../e2e/dng'

test('PWA: manifiesto instalable y la app entera funciona sin conexión', async ({ page, context }) => {
  await page.goto('/')
  // Manifiesto con lo que piden los navegadores para instalar
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest).toMatchObject({ name: expect.any(String), short_name: 'Pigmento', display: 'standalone', start_url: './' })
  for (const icon of manifest.icons as { src: string; sizes: string }[]) expect((await page.request.get('/' + icon.src)).ok(), icon.src).toBe(true)
  expect(manifest.icons.some((i: { sizes: string }) => i.sizes === '512x512')).toBe(true)
  // Esperar a que el service worker termine de precachear y controle la página
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).some(k => k.startsWith('pigmento-'))), { timeout: 60_000 }).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Archivo', exact: true })).toBeVisible()
  // Filtro en worker
  await page.evaluate(() => { const ed = window.__pigmento; ed.newDocument(200, 100, 'white'); ed.setFg([0, 0, 0]); ed.selectAll() })
  await page.evaluate(() => { const ed = window.__pigmento; ed.doc.selection = null; ed.fill('fg') })
  await page.getByRole('button', { name: 'Filtro', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Añadir ruido…' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Aplicar' }).click()
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.history.stack.map(c => c.label))).toContain('Añadir ruido')
  // Modelo de sujeto (ONNX + WASM) desde el caché
  await page.evaluate(() => window.__pigmento.selectSubject())
  expect(await page.evaluate(() => window.__pigmento.message)).not.toContain('No se pudo')
  // RAW (LibRaw WASM) desde el caché
  {
    await page.getByTestId('abrir').setInputFiles({ name: 'p.dng', mimeType: 'image/x-adobe-dng', buffer: makeDng() })
    await page.getByRole('dialog', { name: /Revelar RAW/ }).getByRole('button', { name: 'Abrir' }).click()
    await expect.poll(() => page.evaluate(() => window.__pigmento.doc.width), { timeout: 30_000 }).toBe(64)
  }
  await page.screenshot({ path: 'docs/capturas/fase-6-sin-conexion.png' })
  await context.setOffline(false)
})
