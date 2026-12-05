import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { click, composite, drag, historyLabels, layerPixel, setOption, start, tool, undo } from './helpers'

const menu = async (page: Page, m: string, item: string) => {
  await page.getByRole('button', { name: m, exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
/** Rellena un rectángulo de la capa activa con un color (vía selección + Alt+Retroceso) y deselecciona. */
async function rect(page: Page, x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) {
  await page.evaluate(([a, b, c, d, col]) => {
    const ed = window.__pigmento
    ed.setFg(col as [number, number, number])
    const mod = '/src/core/selection.ts'
    return (import(/* @vite-ignore */ mod) as Promise<typeof import('../src/core/selection')>).then(m => {
      const sel = m.polygonMask(m.rectPoints(a as number, b as number, c as number, d as number), ed.doc.bounds)
      ed.doc.selection = sel; ed.fill('fg'); ed.doc.selection = null; ed.doc.emit({ selection: true })
    })
  }, [x0, y0, x1, y1, rgb] as const)
}
const lumAt = async (page: Page, x: number, y: number) => { const c = await layerPixel(page, x, y); return 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]! }

test.describe('retoque', () => {
  test('tampón de clonar: Alt+clic define el origen y copia; deshacer', async ({ page }) => {
    await start(page)
    await rect(page, 0, 0, 100, 300, [220, 0, 0])
    await tool(page, 'Tampón de clonar')
    await click(page, 50, 150, ['Alt'])
    await drag(page, [[250, 150], [300, 150]])
    expect(await composite(page, 270, 150)).toEqual([220, 0, 0, 255])
    expect(await historyLabels(page)).toContain('Tampón de clonar')
    await undo(page)
    expect(await composite(page, 270, 150)).toEqual([255, 255, 255, 255])
  })

  test('pincel corrector: trae la textura del origen con el color del destino', async ({ page }) => {
    await start(page)
    await page.evaluate(() => { // origen con rayas, destino gris oscuro liso
      const ed = window.__pigmento, l = ed.doc.activeLayer as import('../src/core/document').RasterLayer
      const d = new Uint8ClampedArray(400 * 300 * 4)
      for (let y = 0; y < 300; y++) for (let x = 0; x < 400; x++) { const v = x < 200 ? (x % 8 < 4 ? 160 : 100) : 60; d.set([v, v, v, 255], (y * 400 + x) * 4) }
      const mod = '/src/core/surface.ts'
      return (import(/* @vite-ignore */ mod) as Promise<typeof import('../src/core/surface')>).then(m => { l.pixels.writeRect({ x: 0, y: 0, w: 400, h: 300 }, d, new m.TileRecorder()); ed.doc.emit({ all: true }) })
    })
    await tool(page, 'Pincel corrector')
    await click(page, 100, 150, ['Alt'])
    await drag(page, [[300, 150], [301, 150]])
    const vals = await Promise.all([296, 297, 298, 299, 300, 301, 302, 303].map(x => lumAt(page, x, 150)))
    const mean = vals.reduce((a, b) => a + b) / vals.length
    expect(Math.max(...vals) - Math.min(...vals)).toBeGreaterThan(20) // hay textura
    expect(Math.abs(mean - 60)).toBeLessThan(15) // con el tono del destino
    await undo(page)
    expect(await lumAt(page, 300, 150)).toBeCloseTo(60, 0)
  })

  test('parche: reemplaza lo seleccionado con otra zona ajustando el color', async ({ page }) => {
    await start(page)
    await rect(page, 0, 0, 400, 300, [120, 120, 120])
    await rect(page, 280, 140, 300, 160, [0, 0, 0]) // mancha
    await tool(page, 'Marco rectangular')
    await drag(page, [[270, 130], [310, 170]])
    await tool(page, 'Parche')
    await drag(page, [[290, 150], [100, 150]])
    await expect.poll(() => lumAt(page, 290, 150), { timeout: 10_000 }).toBeGreaterThan(100)
    await undo(page)
    expect(await lumAt(page, 290, 150)).toBe(0)
  })

  for (const [label, setup, check] of [
    ['Desenfocar', 'edge', (a: number) => a > 10 && a < 245],
    ['Enfocar', 'soft', (a: number) => a < 100],
    ['Dedo', 'edge', (a: number) => a < 245], // al 100 % arrastra el negro entero
  ] as const) {
    test(`${label}: modifica y se deshace`, async ({ page }) => {
      await start(page)
      if (setup === 'edge') await rect(page, 0, 0, 200, 300, [0, 0, 0])
      else { await rect(page, 0, 0, 200, 300, [100, 100, 100]); await rect(page, 200, 0, 400, 300, [140, 140, 140]) }
      await tool(page, label)
      await setOption(page, 'Intensidad', 100)
      for (let i = 0; i < 4; i++) await drag(page, setup === 'edge' && label === 'Dedo' ? [[180, 150], [215, 150]] : [[200, 100], [200, 200]])
      const at = label === 'Enfocar' ? 199 : label === 'Dedo' ? 212 : 201
      const got = await lumAt(page, at, 150)
      expect(check(got), `${label}: ${got}`).toBe(true)
      for (let i = 0; i < 4; i++) await undo(page)
      expect(await lumAt(page, at, 150)).toBe(label === 'Enfocar' ? 100 : 255)
    })
  }

  for (const [label, check] of [
    ['Sobreexponer', (c: number[]) => c[0]! > 140],
    ['Subexponer', (c: number[]) => c[0]! < 110],
    ['Esponja', (c: number[]) => Math.abs(c[0]! - c[1]!) < 120],
  ] as const) {
    test(`${label}: modifica y se deshace`, async ({ page }) => {
      await start(page)
      await rect(page, 0, 0, 400, 300, label === 'Esponja' ? [200, 40, 40] : [128, 128, 128])
      await tool(page, label)
      await setOption(page, 'Intensidad', 100)
      for (let i = 0; i < 3; i++) await drag(page, [[100, 150], [300, 150]])
      expect(check(await layerPixel(page, 200, 150))).toBe(true)
      for (let i = 0; i < 3; i++) await undo(page)
      expect((await layerPixel(page, 200, 150))[0]).toBe(label === 'Esponja' ? 200 : 128)
    })
  }
})

test.describe('pluma y formas', () => {
  test('pluma: trazado cerrado → selección, relleno, contorno y forma, con deshacer', async ({ page }) => {
    await start(page)
    await tool(page, 'Pluma')
    for (const [x, y] of [[100, 50], [300, 60], [200, 250]] as const) await click(page, x, y)
    await click(page, 100, 50) // cerrar
    const opts = page.getByRole('toolbar', { name: 'Opciones de herramienta' })
    await opts.getByRole('button', { name: 'Hacer selección' }).click()
    expect(await page.evaluate(() => window.__pigmento.doc.selection?.getPixel(200, 100)[0])).toBe(255)
    await page.keyboard.press('Control+d')
    await page.evaluate(() => window.__pigmento.setFg([0, 128, 255]))
    await opts.getByRole('button', { name: 'Rellenar' }).click()
    expect(await composite(page, 200, 100)).toEqual([0, 128, 255, 255])
    await opts.getByRole('button', { name: 'Contornear (pincel)' }).click()
    await opts.getByRole('button', { name: 'Crear forma' }).click()
    expect(await page.evaluate(() => { const l = window.__pigmento.doc.activeLayer!; return l.kind === 'raster' && !!l.shape })).toBe(true)
    expect(await historyLabels(page)).toEqual(['Trazado a selección', 'Deseleccionar', 'Rellenar trazado', 'Contornear trazado', 'Nueva forma'])
    await page.screenshot({ path: 'docs/capturas/fase-3-pluma.png' })
    for (let i = 0; i < 5; i++) await undo(page)
    expect(await composite(page, 200, 100)).toEqual([255, 255, 255, 255])
  })

  test('rectángulo y elipse: capas de forma con estilo editable y deshacer', async ({ page }) => {
    await start(page)
    await page.evaluate(() => window.__pigmento.setFg([10, 160, 60]))
    await tool(page, 'Rectángulo')
    await drag(page, [[50, 50], [150, 150]])
    expect(await composite(page, 100, 100)).toEqual([10, 160, 60, 255])
    await page.getByLabel('Color de relleno').fill('#ff0000')
    await expect.poll(() => composite(page, 100, 100)).toEqual([255, 0, 0, 255])
    await tool(page, 'Elipse')
    await drag(page, [[200, 50], [300, 150]])
    expect(await composite(page, 250, 100)).toEqual([10, 160, 60, 255])
    expect(await composite(page, 205, 55)).toEqual([255, 255, 255, 255])
    expect(await historyLabels(page)).toEqual(['Nueva forma', 'Estilo de forma', 'Nueva forma'])
    await undo(page); await undo(page)
    expect(await composite(page, 100, 100)).toEqual([10, 160, 60, 255])
  })
})

test('estilos de capa: sombra y trazo en vivo; cancelar y deshacer', async ({ page }) => {
  await start(page)
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await rect(page, 100, 100, 200, 200, [255, 0, 0])
  await menu(page, 'Capa', 'Estilo de capa…')
  const dlg = page.getByRole('dialog', { name: 'Estilo de capa' })
  await dlg.getByLabel('Sombra paralela').check()
  await expect.poll(async () => (await composite(page, 205, 205))[0], { timeout: 10_000 }).toBeLessThan(200)
  await dlg.getByLabel('Trazo').check()
  await expect.poll(async () => (await composite(page, 98, 150))[0], { timeout: 10_000 }).toBeLessThan(60)
  await page.screenshot({ path: 'docs/capturas/fase-3-estilos.png' })
  await dlg.getByRole('button', { name: 'Cancelar' }).click()
  await expect.poll(() => composite(page, 205, 205), { timeout: 10_000 }).toEqual([255, 255, 255, 255])
  await menu(page, 'Capa', 'Estilo de capa…')
  await dlg.getByLabel('Trazo').check()
  await dlg.getByRole('button', { name: 'Aceptar' }).click()
  await expect.poll(async () => (await composite(page, 98, 150))[0], { timeout: 10_000 }).toBeLessThan(60)
  await undo(page)
  await expect.poll(() => composite(page, 98, 150), { timeout: 10_000 }).toEqual([255, 255, 255, 255])
})

test('PSD: exportar y volver a abrir conserva capas, grupos y máscaras; informe de compatibilidad', async ({ page }) => {
  await start(page)
  await page.getByLabel('Nueva capa', { exact: true }).click()
  await rect(page, 50, 50, 150, 150, [0, 0, 255])
  await page.evaluate(() => { const ed = window.__pigmento; ed.setLayer(ed.doc.activeLayerId!, { blendMode: 'multiply', opacity: 0.5 }); ed.addMask('reveal'); ed.groupActive() })
  await tool(page, 'Texto')
  await click(page, 220, 60)
  await page.getByRole('textbox', { name: 'Texto' }).fill('PSD')
  await page.getByRole('textbox', { name: 'Texto' }).press('Control+Enter')
  const before = await composite(page, 100, 100)
  const [dl] = await Promise.all([page.waitForEvent('download'), menu(page, 'Archivo', 'Exportar PSD')])
  expect(dl.suggestedFilename()).toBe('Sin título.psd')
  await expect(page.getByRole('region', { name: 'Informe de compatibilidad' })).toContainText('texto')
  await page.getByRole('button', { name: 'Entendido' }).click()
  const buf = await readFile((await dl.path())!)
  await page.getByTestId('abrir').setInputFiles({ name: 'prueba.psd', mimeType: 'image/vnd.adobe.photoshop', buffer: buf })
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.allLayers().map(l => `${l.kind}:${l.name}`))).toEqual(['raster:Fondo', 'group:Grupo', 'raster:Capa 2', 'raster:PSD'])
  expect(await page.evaluate(() => { const l = window.__pigmento.doc.allLayers()[2]!; return [l.blendMode, l.opacity.toFixed(2), !!l.mask] })).toEqual(['multiply', '0.50', true])
  // El PSD guarda la opacidad en un byte (0,5 → 128/255): ±1 nivel
  const after = await composite(page, 100, 100)
  after.forEach((v, i) => expect(Math.abs(v - before[i]!)).toBeLessThanOrEqual(1))
  await expect(page.getByRole('dialog', { name: /Abrir PSD/ })).toBeVisible()
})
