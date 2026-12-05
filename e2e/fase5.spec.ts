import { expect, test, type Page } from '@playwright/test'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { makeDng } from './dng'
import { composite, historyLabels, start, undo } from './helpers'

const menu = async (page: Page, m: string, item: string) => {
  await page.getByRole('button', { name: m, exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const RSWOP = 'C:/Windows/System32/spool/drivers/color/RSWOP.icm'
const SRGB = 'C:/Windows/System32/spool/drivers/color/sRGB Color Space Profile.icm'

/** Imagen de prueba: círculo rojo sobre gris. */
async function circle(page: Page) {
  await page.evaluate(async () => {
    const ed = window.__pigmento
    ed.newDocument(400, 300, 'white')
    const c = new OffscreenCanvas(400, 300), g = c.getContext('2d')!
    g.fillStyle = '#9aa'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#c22'; g.beginPath(); g.arc(200, 150, 80, 0, 7); g.fill()
    const mod = '/src/core/surface.ts'
    const { TileRecorder } = await import(/* @vite-ignore */ mod)
    ;(ed.doc.layers[0] as import('../src/core/document').RasterLayer).pixels.writeRect({ x: 0, y: 0, w: 400, h: 300 }, g.getImageData(0, 0, 400, 300).data, new TileRecorder())
    ed.doc.emit({ all: true })
  })
}

test('plugins: cargar el ejemplo, aplicar su filtro con deshacer y su comando', async ({ page }) => {
  await start(page)
  await page.evaluate(() => window.__pigmento.setFg([10, 20, 30]))
  await page.keyboard.press('Alt+Backspace')
  await menu(page, 'Plugins', 'Cargar plugin…')
  await expect(page.getByRole('dialog', { name: 'Cargar plugin' })).toContainText('mismos permisos')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
  await page.getByTestId('cargar-plugin').setInputFiles('plugins/invertir-colores.js')
  await expect(page.getByRole('contentinfo')).toContainText('Plugin «Invertir colores» 1.0.0 cargado')
  await menu(page, 'Plugins', 'Invertir colores')
  await expect.poll(() => composite(page, 10, 10)).toEqual([245, 235, 225, 255])
  expect(await historyLabels(page)).toEqual(['Rellenar', 'Invertir colores'])
  await undo(page)
  expect(await composite(page, 10, 10)).toEqual([10, 20, 30, 255])
  await menu(page, 'Plugins', 'Contar capas')
  await expect(page.getByRole('contentinfo')).toContainText('El documento tiene 1 capas')
  await page.getByTestId('cargar-plugin').setInputFiles({ name: 'malo.js', mimeType: 'text/javascript', buffer: Buffer.from('export default { hola: 1 }') })
  await expect(page.getByRole('contentinfo')).toContainText('No se pudo cargar el plugin')
})

test('CMYK: perfil ICC, prueba de color y TIFF CMYK con el perfil embebido', async ({ page }) => {
  test.skip(!existsSync(RSWOP), 'Necesita el perfil RSWOP.icm de Windows')
  await start(page)
  await page.getByTestId('cargar-icc').setInputFiles(SRGB)
  await expect(page.getByRole('contentinfo')).toContainText('no de CMYK')
  await page.getByTestId('cargar-icc').setInputFiles(RSWOP)
  await expect(page.getByRole('contentinfo')).toContainText('Perfil CMYK')
  await page.evaluate(() => window.__pigmento.setFg([0, 255, 0]))
  await page.keyboard.press('Alt+Backspace')
  await menu(page, 'Vista', 'Prueba de color CMYK (activar/desactivar)')
  await expect(page.getByRole('contentinfo')).toContainText('CMYK:')
  // El verde sRGB puro está fuera de la gama SWOP: en pantalla se ve más apagado (se lee el lienzo)
  const shown = await page.evaluate(() => {
    const gl = (document.querySelector('[data-testid=lienzo]') as HTMLCanvasElement).getContext('webgl2')!
    const v = window.__pigmento.renderer!.view, [x, y] = v.toScreen(100, 100), px = new Uint8Array(4)
    gl.readPixels(Math.round(x), Math.round(v.height - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px)
    return [...px]
  })
  expect(shown[1]).toBeLessThan(230)
  expect(shown[0]).toBeGreaterThan(20)
  await page.screenshot({ path: 'docs/capturas/fase-5-cmyk.png' })
  const [dl] = await Promise.all([page.waitForEvent('download'), menu(page, 'Archivo', 'Exportar CMYK (TIFF)')])
  const tif = await readFile((await dl.path())!)
  expect(tif.subarray(0, 4).toString('latin1')).toBe('II*\0')
  const n = tif.readUInt16LE(8), tags = new Map<number, [number, number]>()
  for (let i = 0; i < n; i++) { const o = 10 + i * 12; tags.set(tif.readUInt16LE(o), [tif.readUInt32LE(o + 4), tif.readUInt32LE(o + 8)]) }
  expect(tags.get(262)![1] & 0xffff).toBe(5) // separado (CMYK)
  expect(tags.get(277)![1] & 0xffff).toBe(4)
  const icc = tags.get(34675)!
  expect(icc[0]).toBe((await readFile(RSWOP)).length)
  const px = tags.get(273)![1]
  const [c, m, y, k] = [...tif.subarray(px, px + 4)]
  expect(c).toBeGreaterThan(m!) // verde = cian + amarillo
  expect(y).toBeGreaterThan(m!)
  expect(k).toBeLessThan(120)
})

test('selección de sujeto y quitar fondo con el modelo en el navegador; deshacer', async ({ page }) => {
  test.setTimeout(120_000)
  await start(page)
  await circle(page)
  await menu(page, 'Selección', 'Sujeto')
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.selection?.getPixel(200, 150)[0] ?? 0), { timeout: 60_000 }).toBeGreaterThan(200)
  expect(await page.evaluate(() => window.__pigmento.doc.selection!.getPixel(10, 10)[0])).toBeLessThan(50)
  await page.keyboard.press('Control+d')
  await menu(page, 'Capa', 'Quitar fondo')
  await expect.poll(async () => (await composite(page, 10, 10))[3], { timeout: 60_000 }).toBeLessThan(50)
  expect((await composite(page, 200, 150))[3]).toBeGreaterThan(200)
  await page.screenshot({ path: 'docs/capturas/fase-5-quitar-fondo.png' })
  await undo(page)
  expect((await composite(page, 10, 10))[3]).toBe(255)
})

test('RAW: revelar un DNG con vista previa y ajustes', async ({ page }) => {
  test.setTimeout(90_000)
  await start(page)
  await page.getByTestId('abrir').setInputFiles({ name: 'prueba.dng', mimeType: 'image/x-adobe-dng', buffer: makeDng() })
  const dlg = page.getByRole('dialog', { name: /Revelar RAW/ })
  await expect(dlg).toBeVisible()
  await dlg.getByRole('slider', { name: 'Exposición' }).fill('1')
  await page.waitForTimeout(800)
  await page.screenshot({ path: 'docs/capturas/fase-5-raw.png' })
  await dlg.getByRole('button', { name: 'Abrir' }).click()
  await expect.poll(() => page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height]), { timeout: 30_000 }).toEqual([64, 48])
  const left = await composite(page, 10, 20), right = await composite(page, 50, 20)
  expect(left[0]!).toBeGreaterThan(left[2]!)
  expect(right[2]!).toBeGreaterThan(right[0]!)
  await page.getByTestId('abrir').setInputFiles({ name: 'roto.nef', mimeType: 'image/x-nikon-nef', buffer: Buffer.from('no es un raw') })
  await expect(page.getByRole('dialog', { name: /Revelar RAW/ })).toContainText('No se pudo leer el RAW')
})
