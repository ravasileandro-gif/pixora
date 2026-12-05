import { expect, test } from '@playwright/test'
import { click, composite, drag, historyLabels, layerPixel, redo, setOption, start, tool, undo } from './helpers'

test.describe('herramientas (cada una con su flujo y deshacer)', () => {
  test('pincel: pinta, deshace y rehace', async ({ page }) => {
    await start(page)
    await tool(page, 'Pincel')
    await page.evaluate(() => window.__pigmento.setFg([255, 0, 0]))
    await drag(page, [[50, 100], [350, 100]])
    expect(await composite(page, 200, 100)).toEqual([255, 0, 0, 255])
    expect(await historyLabels(page)).toEqual(['Pincel'])
    await undo(page)
    expect(await composite(page, 200, 100)).toEqual([255, 255, 255, 255])
    await redo(page)
    expect(await composite(page, 200, 100)).toEqual([255, 0, 0, 255])
    await page.screenshot({ path: 'docs/capturas/fase-1-pincel.png' })
  })

  test('pincel: la opacidad del trazo no se acumula al repasar', async ({ page }) => {
    await start(page, 400, 300, 'transparent')
    await tool(page, 'Pincel')
    await setOption(page, 'Opacidad', 50)
    await drag(page, [[100, 100], [300, 100], [100, 100], [300, 100]])
    const a = (await layerPixel(page, 200, 100))[3]!
    expect(a).toBeGreaterThanOrEqual(126)
    expect(a).toBeLessThanOrEqual(129)
  })

  test('lápiz: borde sin antialias y deshacer', async ({ page }) => {
    await start(page, 400, 300, 'transparent')
    await tool(page, 'Pincel')
    await page.keyboard.press('Shift+B')
    await expect(page.getByRole('button', { name: 'Lápiz', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await setOption(page, 'Tamaño', 9)
    await drag(page, [[50, 50], [150, 50]])
    const alphas = new Set<number>()
    for (let y = 40; y < 60; y++) alphas.add((await layerPixel(page, 100, y))[3]!)
    expect([...alphas].sort((a, b) => a - b)).toEqual([0, 255])
    await undo(page)
    expect((await layerPixel(page, 100, 50))[3]).toBe(0)
  })

  test('borrador: deja transparente y se deshace', async ({ page }) => {
    await start(page)
    await page.keyboard.press('e')
    await drag(page, [[50, 150], [350, 150]])
    expect((await composite(page, 200, 150))[3]).toBe(0)
    await undo(page)
    expect(await composite(page, 200, 150)).toEqual([255, 255, 255, 255])
  })

  test('marco rectangular: selecciona, limita el relleno y deshace', async ({ page }) => {
    await start(page)
    await tool(page, 'Marco rectangular')
    await drag(page, [[100, 100], [200, 200]])
    await page.evaluate(() => window.__pigmento.setFg([0, 0, 255]))
    await page.keyboard.press('Alt+Backspace')
    expect(await composite(page, 150, 150)).toEqual([0, 0, 255, 255])
    expect(await composite(page, 250, 150)).toEqual([255, 255, 255, 255])
    expect(await historyLabels(page)).toEqual(['Marco rectangular', 'Rellenar'])
    await page.screenshot({ path: 'docs/capturas/fase-1-seleccion.png' })
    await undo(page); await undo(page)
    expect(await page.evaluate(() => window.__pigmento.doc.selection)).toBeNull()
  })

  test('marco elíptico y modos sumar/restar', async ({ page }) => {
    await start(page)
    await tool(page, 'Marco elíptico')
    await drag(page, [[100, 100], [300, 200]])
    const mask = (x: number, y: number) => page.evaluate(([x, y]) => window.__pigmento.doc.selection?.getPixel(x!, y!)[0] ?? 0, [x, y])
    expect(await mask(200, 150)).toBe(255)
    expect(await mask(105, 105)).toBe(0)
    await drag(page, [[180, 130], [220, 170]], ['Alt']) // restar
    expect(await mask(200, 150)).toBe(0)
    expect(await mask(130, 150)).toBe(255)
    await undo(page)
    expect(await mask(200, 150)).toBe(255)
  })

  test('lazo: selecciona un triángulo y deshace', async ({ page }) => {
    await start(page)
    await tool(page, 'Lazo')
    await drag(page, [[100, 50], [300, 250], [50, 250]])
    const m = await page.evaluate(() => window.__pigmento.doc.selection?.getPixel(150, 200)[0])
    expect(m).toBe(255)
    await undo(page)
    expect(await page.evaluate(() => window.__pigmento.doc.selection)).toBeNull()
  })

  test('mover: desplaza la capa y deshace', async ({ page }) => {
    await start(page, 400, 300, 'transparent')
    await page.evaluate(() => { window.__pigmento.setFg([0, 128, 0]); window.__pigmento.selectAll() })
    await page.keyboard.press('Alt+Backspace')
    await page.keyboard.press('Control+d')
    await tool(page, 'Marco rectangular')
    await drag(page, [[0, 0], [100, 100]])
    await page.keyboard.press('Delete') // deja un hueco de 100×100
    await page.keyboard.press('Control+d')
    await tool(page, 'Mover')
    await drag(page, [[200, 200], [250, 230]])
    expect((await layerPixel(page, 120, 110))[3]).toBe(0)
    expect((await layerPixel(page, 160, 140))[3]).toBe(255)
    await undo(page)
    expect((await layerPixel(page, 120, 110))[3]).toBe(255)
    await page.keyboard.press('ArrowRight')
    expect((await layerPixel(page, 100, 50))[3]).toBe(0)
    await undo(page)
    expect((await layerPixel(page, 100, 50))[3]).toBe(255)
  })

  test('mover con selección: mueve solo lo seleccionado', async ({ page }) => {
    await start(page)
    await page.evaluate(() => window.__pigmento.setFg([255, 0, 0]))
    await tool(page, 'Marco rectangular')
    await drag(page, [[10, 10], [60, 60]])
    await page.keyboard.press('Alt+Backspace')
    await tool(page, 'Mover')
    await drag(page, [[30, 30], [130, 30]])
    expect(await composite(page, 30, 30)).toEqual([0, 0, 0, 0]) // queda transparente en la capa de fondo
    expect(await composite(page, 130, 30)).toEqual([255, 0, 0, 255])
    expect(await page.evaluate(() => window.__pigmento.doc.selection?.getPixel(130, 30)[0])).toBe(255)
    await undo(page)
    expect(await composite(page, 30, 30)).toEqual([255, 0, 0, 255])
  })

  test('recortar: cambia el tamaño del documento y deshace', async ({ page }) => {
    await start(page)
    await tool(page, 'Recortar')
    await drag(page, [[50, 40], [250, 140]])
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height])).toEqual([200, 100])
    expect(await composite(page, 199, 99)).toEqual([255, 255, 255, 255])
    await undo(page)
    expect(await page.evaluate(() => [window.__pigmento.doc.width, window.__pigmento.doc.height])).toEqual([400, 300])
  })

  test('recortar: Escape cancela sin dejar historial', async ({ page }) => {
    await start(page)
    await tool(page, 'Recortar')
    await drag(page, [[50, 40], [250, 140]])
    await page.keyboard.press('Escape')
    await page.keyboard.press('Enter')
    expect(await page.evaluate(() => window.__pigmento.doc.width)).toBe(400)
    expect(await historyLabels(page)).toEqual([])
  })

  test('cuentagotas: toma el color frontal y el de fondo', async ({ page }) => {
    await start(page)
    await page.evaluate(() => window.__pigmento.setFg([10, 200, 30]))
    await page.keyboard.press('Alt+Backspace')
    await page.evaluate(() => window.__pigmento.setFg([0, 0, 0]))
    await tool(page, 'Cuentagotas')
    await click(page, 100, 100)
    expect(await page.evaluate(() => window.__pigmento.fg)).toEqual([10, 200, 30])
    await click(page, 100, 100, ['Alt'])
    expect(await page.evaluate(() => window.__pigmento.bg)).toEqual([10, 200, 30])
    // No modifica el documento: no hay nada que deshacer
    expect(await historyLabels(page)).toEqual(['Rellenar'])
  })

  test('bote de pintura: rellena la región contigua y deshace', async ({ page }) => {
    await start(page)
    await page.evaluate(() => window.__pigmento.setFg([0, 0, 0]))
    await tool(page, 'Lápiz')
    await setOption(page, 'Tamaño', 6)
    await drag(page, [[200, 0], [200, 299]]) // pared vertical
    await page.evaluate(() => window.__pigmento.setFg([255, 200, 0]))
    await tool(page, 'Bote de pintura')
    await click(page, 50, 150)
    expect(await composite(page, 50, 150)).toEqual([255, 200, 0, 255])
    expect(await composite(page, 300, 150)).toEqual([255, 255, 255, 255])
    await undo(page)
    expect(await composite(page, 50, 150)).toEqual([255, 255, 255, 255])
  })

  test('mano y zoom: cambian la vista, no el documento', async ({ page }) => {
    await start(page)
    const view = () => page.evaluate(() => { const v = window.__pigmento.renderer!.view; return { z: v.zoom, x: v.panX } })
    const v0 = await view()
    await tool(page, 'Mano')
    await drag(page, [[100, 100], [150, 100]])
    expect((await view()).x).toBeGreaterThan(v0.x)
    await tool(page, 'Zoom')
    await click(page, 200, 150)
    expect((await view()).z).toBeGreaterThan(v0.z)
    await click(page, 200, 150, ['Alt'])
    expect((await view()).z).toBeCloseTo(v0.z, 5)
    expect(await historyLabels(page)).toEqual([])
  })

  test('barra espaciadora: mano temporal con cualquier herramienta', async ({ page }) => {
    await start(page)
    await tool(page, 'Pincel')
    const x0 = await page.evaluate(() => window.__pigmento.renderer!.view.panX)
    await page.keyboard.down(' ')
    await drag(page, [[100, 100], [200, 100]])
    await page.keyboard.up(' ')
    expect(await page.evaluate(() => window.__pigmento.renderer!.view.panX)).toBeGreaterThan(x0)
    expect(await historyLabels(page)).toEqual([])
  })
})

test('presión de lápiz (eventos sintéticos de tipo pen): menos presión, trazo más fino', async ({ page }) => {
  await start(page, 400, 300, 'transparent')
  await tool(page, 'Pincel')
  await setOption(page, 'Tamaño', 40)
  const strokeAt = (y: number, pressure: number) => page.evaluate(async ([y, pressure]) => {
    const ed = window.__pigmento, el = document.querySelector('[data-testid=lienzo-entrada]')!
    const r = el.getBoundingClientRect(), dpr = ed.renderer!.view.width / r.width
    const at = (x: number) => { const [sx, sy] = ed.renderer!.view.toScreen(x, y!); return { clientX: r.left + sx / dpr, clientY: r.top + sy / dpr } }
    const ev = (type: string, x: number, buttons: number) => el.dispatchEvent(new PointerEvent(type, { ...at(x), pointerType: 'pen', pointerId: 7, pressure: pressure!, buttons, button: 0, bubbles: true }))
    ev('pointerdown', 50, 1)
    for (let x = 60; x <= 350; x += 10) ev('pointermove', x, 1)
    ev('pointerup', 350, 0)
  }, [y, pressure])
  await strokeAt(80, 1)
  await strokeAt(220, 0.2)
  const width = async (y0: number) => { let n = 0; for (let y = y0 - 25; y <= y0 + 25; y++) if ((await layerPixel(page, 200, y))[3]! > 128) n++; return n }
  const full = await width(80), light = await width(220)
  expect(full).toBeGreaterThan(30)
  expect(light).toBeLessThan(12)
  expect(light).toBeGreaterThan(2)
  expect(await historyLabels(page)).toEqual(['Pincel', 'Pincel'])
  await undo(page)
  expect(await width(220)).toBe(0)
})
