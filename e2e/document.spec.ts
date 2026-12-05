import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { BLEND_MODES, compositePixel } from '../src/core/blend'
import { composite, drag, historyLabels, start, tool, undo } from './helpers'

test('nuevo documento desde el diálogo', async ({ page }) => {
  await start(page)
  await page.keyboard.press('Control+n')
  const dlg = page.getByRole('dialog', { name: 'Nuevo documento' })
  await dlg.getByLabel('Ancho (px)').fill('640')
  await dlg.getByLabel('Alto (px)').fill('480')
  await dlg.getByLabel('Fondo').selectOption('transparent')
  await dlg.getByRole('button', { name: 'Crear' }).click()
  expect(await page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height, window.__pigmento.doc.layers.length])).toEqual([640, 480, 1])
  expect((await composite(page, 10, 10))[3]).toBe(0)
})

test('capas: crear, duplicar, reordenar, ocultar, opacidad, borrar; todo con deshacer', async ({ page }) => {
  await start(page)
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await page.evaluate(() => window.__pigmento.setFg([255, 0, 0]))
  await page.keyboard.press('Alt+Backspace')
  expect(await composite(page, 5, 5)).toEqual([255, 0, 0, 255])
  await page.getByRole('slider', { name: 'Opacidad de capa' }).fill('50')
  expect((await composite(page, 5, 5))[1]).toBeGreaterThan(120)
  await page.getByRole('button', { name: 'Ocultar capa' }).first().click()
  expect(await composite(page, 5, 5)).toEqual([255, 255, 255, 255])
  await undo(page)
  await page.getByRole('button', { name: 'Duplicar capa' }).click()
  await page.getByRole('button', { name: 'Bajar capa' }).click()
  await page.getByRole('button', { name: 'Eliminar capa' }).click()
  const names = () => page.evaluate(() => window.__pigmento.doc.layers.map(l => l.name))
  expect(await names()).toEqual(['Fondo', 'Capa 2'])
  expect(await historyLabels(page)).toEqual(['Nueva capa', 'Rellenar', 'Opacidad de capa', 'Duplicar capa', 'Reordenar capa', 'Eliminar capa'])
  // El panel de historial salta a cualquier paso
  await page.getByRole('list', { name: 'Pasos del historial' }).getByRole('button', { name: 'Estado inicial' }).click()
  expect(await names()).toEqual(['Fondo'])
  await page.getByRole('list', { name: 'Pasos del historial' }).getByRole('button', { name: 'Eliminar capa' }).click()
  expect(await names()).toEqual(['Fondo', 'Capa 2'])
  await page.screenshot({ path: 'docs/capturas/fase-1-capas.png' })
})

test('renombrar capa con doble clic', async ({ page }) => {
  await start(page)
  await page.getByRole('tree', { name: 'Lista de capas' }).getByText('Fondo').dblclick()
  await page.getByRole('textbox', { name: 'Nombre de capa' }).fill('Cielo')
  await page.keyboard.press('Enter')
  expect(await page.evaluate(() => window.__pigmento.doc.layers[0]!.name)).toBe('Cielo')
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.layers[0]!.name)).toBe('Fondo')
})

test('los 27 modos de fusión del shader coinciden con la referencia en CPU', async ({ page }) => {
  await start(page, 256, 1, 'transparent')
  // Fondo: degradé de colores; arriba: otro degradé semitransparente
  const results = await page.evaluate(async (modes) => {
    const ed = window.__pigmento
    const out: Record<string, number[][]> = {}
    const base = ed.doc.layers[0]! as import('../src/core/document').RasterLayer
    const mk = (f: (x: number) => number[]) => { const d = new Uint8ClampedArray(256 * 4); for (let x = 0; x < 256; x++) d.set(f(x), x * 4); return d }
    const bottom = mk(x => [x, 255 - x, (x * 7) % 256, 255])
    const top = mk(x => [(x * 3) % 256, x, 200 - (x % 200), 128 + (x % 128)])
    const surfaceMod = '/src/core/surface.ts', docMod = '/src/core/document.ts' // módulos servidos por Vite
    const { TileRecorder } = await import(/* @vite-ignore */ surfaceMod)
    const { newRasterLayer } = await import(/* @vite-ignore */ docMod)
    base.pixels.writeRect({ x: 0, y: 0, w: 256, h: 1 }, bottom, new TileRecorder())
    const l = newRasterLayer('arriba')
    l.pixels.writeRect({ x: 0, y: 0, w: 256, h: 1 }, top, new TileRecorder())
    ed.doc.layers.push(l)
    for (const m of modes) {
      l.blendMode = m as typeof l.blendMode
      l.opacity = 0.8
      out[m] = [...ed.renderer!.compositor.readRegion({ x: 0, y: 0, w: 256, h: 1 })].reduce<number[][]>((a, v, i) => { if (i % 4 === 0) a.push([]); a[a.length - 1]!.push(v); return a }, [])
    }
    return { out, bottom: [...bottom], top: [...top] }
  }, BLEND_MODES.map(b => b.id))
  for (const b of BLEND_MODES) {
    let worst = 0
    for (let x = 0; x < 256; x++) {
      const bot = results.bottom.slice(x * 4, x * 4 + 4).map(v => v / 255)
      const tp = results.top.slice(x * 4, x * 4 + 4).map(v => v / 255)
      const ref = compositePixel(bot, tp, b.id, 0.8, x, 0).map(v => v * 255)
      const got = results.out[b.id]![x]!
      for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(ref[c]! - got[c]!))
    }
    // Luz intensa divide por valores cercanos a 0: float32 (GPU) y double (CPU) difieren unos niveles
    expect.soft(worst, `modo ${b.label}`).toBeLessThanOrEqual(b.id === 'vividLight' ? 6 : 2)
  }
})

test('abrir PNG, exportar PNG/JPEG/WebP', async ({ page, browserName }) => {
  await start(page)
  // PNG de 3×2 generado en el navegador
  const png = await page.evaluate(async () => {
    const c = new OffscreenCanvas(3, 2), g = c.getContext('2d')!
    g.fillStyle = '#ff0000'; g.fillRect(0, 0, 1, 2)
    g.fillStyle = '#00ff00'; g.fillRect(1, 0, 1, 2)
    g.fillStyle = '#0000ff'; g.fillRect(2, 0, 1, 2)
    return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())]
  })
  await page.getByTestId('abrir').setInputFiles({ name: 'tri.png', mimeType: 'image/png', buffer: Buffer.from(png) })
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.width)).toBe(3)
  expect(await composite(page, 1, 1)).toEqual([0, 255, 0, 255])
  // Firefox abre los .webp descargados en una pestaña y no emite el evento de descarga: ahí se verifica el blob
  if (browserName === 'firefox') expect(await page.evaluate(async () => (await window.__pigmento.exportBlob('image/webp', 0.9)).type)).toBe('image/webp')
  const formats = [['PNG (con transparencia)', 'png'], ['JPEG (sin transparencia, fondo blanco)', 'jpg'], ...(browserName === 'firefox' ? [] : [['WebP', 'webp']])] as const
  for (const [fmt, ext] of formats) {
    await page.keyboard.press('Control+Shift+E')
    const dlg = page.getByRole('dialog', { name: 'Exportar imagen' })
    await dlg.getByLabel('Formato').selectOption({ label: fmt })
    const [dl] = await Promise.all([page.waitForEvent('download'), dlg.getByRole('button', { name: 'Exportar' }).click()])
    expect(dl.suggestedFilename()).toBe(`tri.${ext}`)
    const bytes = await readFile((await dl.path())!)
    expect(bytes.length).toBeGreaterThan(20)
    if (ext === 'png') expect([...bytes.subarray(1, 4)].map(c => String.fromCharCode(c)).join('')).toBe('PNG')
  }
})

test('guardar proyecto y reabrirlo conserva capas, modos y selección', async ({ page }) => {
  await start(page)
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await page.evaluate(() => {
    const ed = window.__pigmento
    ed.setFg([0, 0, 200]); ed.fill('fg')
    ed.setLayer(ed.doc.activeLayerId!, { blendMode: 'multiply', opacity: 0.6, name: 'Azul' })
  })
  await tool(page, 'Marco rectangular')
  await drag(page, [[10, 10], [50, 50]])
  const before = await composite(page, 20, 20)
  const [dl] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+s')])
  expect(dl.suggestedFilename()).toBe('Sin título.pigmento')
  const buf = await readFile((await dl.path())!)
  await page.evaluate(() => window.__pigmento.newDocument(100, 100, 'white'))
  await page.getByTestId('abrir').setInputFiles({ name: 'p.pigmento', mimeType: 'application/octet-stream', buffer: buf })
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.layers.map(l => `${l.name}/${l.blendMode}/${l.opacity}`))).toEqual(['Fondo/normal/1', 'Azul/multiply/0.6'])
  expect(await composite(page, 20, 20)).toEqual(before)
  expect(await page.evaluate(() => window.__pigmento.doc.selection?.getPixel(20, 20)[0])).toBe(255)
})

test('un archivo .pigmento dañado se rechaza con un mensaje claro', async ({ page }) => {
  await start(page)
  await page.getByTestId('abrir').setInputFiles({ name: 'malo.pigmento', mimeType: 'application/octet-stream', buffer: Buffer.from('PIGMENTO basura') })
  await expect(page.getByRole('contentinfo')).toContainText(/Archivo de proyecto|No es un archivo/)
  expect(await page.evaluate(() => window.__pigmento.doc.width)).toBe(400)
})

test('autoguardado: tras recargar ofrece recuperar el trabajo', async ({ page }) => {
  await start(page)
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await page.evaluate(() => { window.__pigmento.setFg([9, 99, 199]); window.__pigmento.fill('fg') })
  await expect(page.getByRole('contentinfo')).toContainText('Autoguardado', { timeout: 10_000 })
  await page.reload()
  const dlg = page.getByRole('dialog', { name: 'Recuperar trabajo' })
  await dlg.getByRole('button', { name: 'Recuperar' }).click()
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.layers.length)).toBe(2)
  expect(await composite(page, 5, 5)).toEqual([9, 99, 199, 255])
})

test('atajos de herramientas y colores', async ({ page }) => {
  await start(page)
  const cur = () => page.evaluate(() => window.__pigmento.toolId)
  for (const [k, id] of [['v', 'move'], ['m', 'marquee-rect'], ['Shift+M', 'marquee-ellipse'], ['l', 'lasso'], ['Shift+L', 'polygon-lasso'], ['c', 'crop'], ['i', 'eyedropper'], ['b', 'brush'], ['Shift+B', 'pencil'], ['e', 'eraser'], ['g', 'gradient'], ['Shift+G', 'bucket'], ['w', 'quick-selection'], ['Shift+W', 'magic-wand'], ['t', 'text'], ['h', 'hand'], ['z', 'zoom']] as const) {
    await page.keyboard.press(k)
    expect(await cur(), k).toBe(id)
  }
  await page.evaluate(() => window.__pigmento.setFg([1, 2, 3]))
  await page.keyboard.press('x')
  expect(await page.evaluate(() => window.__pigmento.bg)).toEqual([1, 2, 3])
  await page.keyboard.press('d')
  expect(await page.evaluate(() => [window.__pigmento.fg, window.__pigmento.bg])).toEqual([[0, 0, 0], [255, 255, 255]])
  await page.keyboard.press('b')
  await page.keyboard.press(']')
  expect(await page.evaluate(() => window.__pigmento.options.brush!.size)).toBe(35)
})
