import { expect, test, type Page } from '@playwright/test'
import { composite, drag, historyLabels, layerPixel, setOption, start, toClient, tool, undo } from './helpers'

const menu = async (page: Page, m: string, item: string) => {
  await page.getByRole('button', { name: m, exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

test('dinámicas: flujo bajo acumula y el panel Pincel cambia la punta; deshacer', async ({ page }) => {
  await start(page, 400, 300, 'transparent')
  await tool(page, 'Pincel')
  await setOption(page, 'Flujo', 20)
  await drag(page, [[100, 100], [101, 100]])
  const a = (await layerPixel(page, 100, 100))[3]!
  expect(a).toBeGreaterThan(0); expect(a).toBeLessThan(200)
  await page.getByRole('slider', { name: 'Redondez' }).fill('20')
  await setOption(page, 'Flujo', 100)
  await drag(page, [[200, 200], [201, 200]])
  expect((await layerPixel(page, 208, 200))[3]).toBe(255) // radio 15 a lo ancho
  expect((await layerPixel(page, 200, 212))[3]).toBe(0)
  await undo(page); await undo(page)
  expect((await layerPixel(page, 100, 100))[3]).toBe(0)
})

test('paneles: plegar, cerrar, reabrir desde Ventana, reordenar y recordar la disposición', async ({ page }) => {
  await start(page)
  await page.getByRole('button', { name: 'Plegar Capas' }).click()
  await expect(page.getByRole('tree', { name: 'Lista de capas' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Desplegar Capas' }).click()
  await page.getByRole('button', { name: 'Cerrar panel Historial' }).click()
  await expect(page.getByRole('region', { name: 'Historial' })).toHaveCount(0)
  await menu(page, 'Ventana', 'Mostrar/ocultar Historial')
  await expect(page.getByRole('region', { name: 'Historial' })).toBeVisible()
  await page.getByRole('region', { name: 'Historial' }).locator('h2').dragTo(page.getByRole('region', { name: 'Pincel' }).locator('h2'))
  const order = () => page.getByRole('complementary', { name: 'Paneles' }).locator('section > h2 span').allInnerTexts()
  expect((await order()).map(t => t.toLowerCase())).toEqual(['historial', 'pincel', 'capas'])
  await page.reload()
  expect((await order()).map(t => t.toLowerCase())).toEqual(['historial', 'pincel', 'capas'])
  await page.screenshot({ path: 'docs/capturas/fase-4-paneles.png' })
  await menu(page, 'Ventana', 'Restablecer paneles')
  expect((await order()).map(t => t.toLowerCase())).toEqual(['pincel', 'capas', 'historial'])
})

test('reglas y guías: arrastrar desde la regla, mover, borrar; ajuste magnético; deshacer', async ({ page }) => {
  await start(page)
  const ruler = page.getByRole('img', { name: /Regla vertical/ }).or(page.locator('canvas[aria-label^="Regla vertical"]'))
  const target = await toClient(page, 200, 150)
  const box = await ruler.boundingBox()
  await page.mouse.move(box!.x + 10, box!.y + 200)
  await page.mouse.down()
  await page.mouse.move(target.x, target.y, { steps: 10 })
  await page.mouse.up()
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.guides.x)).toEqual([200])
  // Ajuste magnético: el marco empieza en la guía aunque se empiece 3 px antes
  await tool(page, 'Marco rectangular')
  await drag(page, [[197, 50], [300, 120]])
  expect(await page.evaluate(() => [window.__pigmento.doc.selection!.getPixel(199, 80)[0], window.__pigmento.doc.selection!.getPixel(200, 80)[0]])).toEqual([0, 255])
  await page.keyboard.press('Control+d')
  // Mover la guía con la herramienta Mover y después sacarla a la regla para borrarla
  await tool(page, 'Mover')
  await drag(page, [[200, 250], [260, 250]])
  expect(await page.evaluate(() => window.__pigmento.doc.guides.x)).toEqual([260])
  const g = await toClient(page, 260, 250)
  await page.mouse.move(g.x, g.y); await page.mouse.down()
  await page.mouse.move(box!.x + 10, box!.y + 250, { steps: 10 }); await page.mouse.up()
  expect(await page.evaluate(() => window.__pigmento.doc.guides.x)).toEqual([])
  expect(await historyLabels(page)).toEqual(expect.arrayContaining(['Nueva guía', 'Mover guía', 'Borrar guía']))
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.guides.x)).toEqual([260])
  await page.keyboard.press('Control+r')
  await expect(page.locator('canvas[aria-label^="Regla"]')).toHaveCount(0)
})

test('tamaño de imagen y de lienzo, acoplar; con deshacer', async ({ page }) => {
  await start(page)
  await page.evaluate(() => window.__pigmento.setFg([255, 0, 0]))
  await tool(page, 'Marco rectangular')
  await drag(page, [[0, 0], [200, 150]])
  await page.keyboard.press('Alt+Backspace')
  await page.keyboard.press('Control+d')
  await menu(page, 'Imagen', 'Tamaño de imagen…')
  await page.getByRole('dialog').getByLabel('Ancho (px)').fill('200')
  await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click()
  await expect.poll(() => page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height])).toEqual([200, 150])
  expect(await composite(page, 50, 30)).toEqual([255, 0, 0, 255])
  expect(await composite(page, 150, 100)).toEqual([255, 255, 255, 255])
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.width)).toBe(400)
  await menu(page, 'Imagen', 'Tamaño de lienzo…')
  await page.getByRole('dialog').getByLabel('Ancho (px)').fill('600')
  await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click()
  expect(await page.evaluate(() => window.__pigmento.doc.width)).toBe(600)
  expect((await composite(page, 50, 50))[3]).toBe(0) // el contenido quedó centrado: borde nuevo transparente
  expect(await composite(page, 150, 50)).toEqual([255, 0, 0, 255])
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await menu(page, 'Imagen', 'Acoplar imagen')
  expect(await page.evaluate(() => window.__pigmento.doc.allLayers().length)).toBe(1)
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.allLayers().length)).toBe(2)
})

test('acciones: grabar, reproducir en otro documento, exportar e importar', async ({ page }) => {
  await start(page)
  await menu(page, 'Ventana', 'Mostrar/ocultar Acciones')
  await page.getByLabel('Nombre de la acción').fill('Azul y achicar')
  await page.getByRole('button', { name: 'Grabar' }).click()
  await page.evaluate(() => window.__pigmento.setFg([0, 0, 255]))
  await page.keyboard.press('Alt+Backspace')
  await menu(page, 'Imagen', 'Tamaño de imagen…')
  await page.getByRole('dialog').getByLabel('Ancho (px)').fill('100')
  await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click()
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.width)).toBe(100)
  await page.getByRole('button', { name: 'Detener' }).click()
  await page.evaluate(() => window.__pigmento.newDocument(800, 400, 'white'))
  await page.getByRole('list', { name: 'Acciones guardadas' }).getByRole('button', { name: 'Azul y achicar' }).click()
  await page.getByRole('button', { name: 'Reproducir' }).click()
  await expect.poll(() => page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height])).toEqual([100, 50])
  expect(await composite(page, 50, 25)).toEqual([0, 0, 255, 255])
  await page.screenshot({ path: 'docs/capturas/fase-4-acciones.png' })
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar', exact: true }).click()])
  const json = await (await import('node:fs/promises')).readFile((await dl.path())!, 'utf8')
  expect(JSON.parse(json)[0].steps.map((s: { op: string }) => s.op)).toEqual(['fill', 'imageSize'])
  await page.getByTestId('importar-acciones').setInputFiles({ name: 'a.json', mimeType: 'application/json', buffer: Buffer.from(json) })
  await expect(page.getByRole('list', { name: 'Acciones guardadas' }).getByRole('button', { name: 'Azul y achicar' })).toHaveCount(2)
  await page.getByTestId('importar-acciones').setInputFiles({ name: 'mal.json', mimeType: 'application/json', buffer: Buffer.from('[{"name":"x","steps":[{"op":"rm -rf"}]}]') })
  await expect(page.getByRole('contentinfo')).toContainText('Paso de acción inválido')
})

test('procesar por lotes: aplica la acción a varias imágenes y las exporta', async ({ page }) => {
  await start(page)
  await page.evaluate(() => {
    localStorage.setItem('pigmento:acciones', JSON.stringify([{ id: 'w', name: 'Mitad', steps: [{ op: 'imageSize', w: 20, h: 1, keep: true }] }]))
  })
  await page.reload()
  const pngs = await page.evaluate(async () => {
    const out: number[][] = []
    for (const c of ['#f00', '#0f0']) {
      const cv = new OffscreenCanvas(40, 30), g = cv.getContext('2d')!
      g.fillStyle = c; g.fillRect(0, 0, 40, 30)
      out.push([...new Uint8Array(await (await cv.convertToBlob()).arrayBuffer())])
    }
    return out
  })
  await menu(page, 'Archivo', 'Procesar por lotes…')
  const dlg = page.getByRole('dialog', { name: 'Procesar por lotes' })
  await dlg.getByTestId('lote-archivos').setInputFiles(pngs.map((b, i) => ({ name: `foto${i}.png`, mimeType: 'image/png', buffer: Buffer.from(b) })))
  const downloads: string[] = []
  page.on('download', d => downloads.push(d.suggestedFilename()))
  await dlg.getByRole('button', { name: 'Procesar' }).click()
  await expect(dlg).toContainText('Listo: 2 de 2', { timeout: 20_000 })
  await expect.poll(() => downloads.sort()).toEqual(['foto0.png', 'foto1.png'])
  // El documento abierto vuelve a ser el de antes
  expect(await page.evaluate(() => window.__pigmento.doc.width)).toBe(1920)
})
