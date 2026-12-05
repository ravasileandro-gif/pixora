import { expect, test, type Page } from '@playwright/test'
import { applyAdjustment, defaultAdjustment, type Adjustment } from '../src/core/adjust'
import { click, composite, drag, historyLabels, start, toClient, tool, undo } from './helpers'

const menu = async (page: Page, m: string, item: string) => {
  await page.getByRole('button', { name: m, exact: true }).click()
  await page.getByRole('menuitem', { name: item }).click()
}
const sel = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => window.__pigmento.doc.selection?.getPixel(x!, y!)[0] ?? 0, [x, y])
const fillFg = async (page: Page, rgb: [number, number, number]) => { await page.evaluate(c => window.__pigmento.setFg(c), rgb); await page.keyboard.press('Alt+Backspace') }

test.describe('máscaras, recorte y grupos', () => {
  test('máscara de capa: ocultar todo, pintar para revelar, deshacer', async ({ page }) => {
    await start(page)
    await page.getByLabel('Nueva capa', { exact: true }).click()
    await fillFg(page, [255, 0, 0])
    await menu(page, 'Capa', 'Máscara: ocultar todo')
    expect(await composite(page, 100, 100)).toEqual([255, 255, 255, 255])
    expect(await page.evaluate(() => window.__pigmento.doc.editTarget)).toBe('mask')
    await page.evaluate(() => window.__pigmento.setFg([255, 255, 255]))
    await tool(page, 'Pincel')
    await drag(page, [[50, 100], [350, 100]])
    expect(await composite(page, 200, 100)).toEqual([255, 0, 0, 255])
    expect(await composite(page, 200, 250)).toEqual([255, 255, 255, 255])
    await page.screenshot({ path: 'docs/capturas/fase-2-mascara.png' })
    await undo(page)
    expect(await composite(page, 200, 100)).toEqual([255, 255, 255, 255])
    await undo(page)
    expect(await composite(page, 200, 100)).toEqual([255, 0, 0, 255])
  })

  test('máscara desde la selección, aplicar y eliminar', async ({ page }) => {
    await start(page, 400, 300, 'transparent')
    await fillFg(page, [0, 0, 255])
    await tool(page, 'Marco rectangular')
    await drag(page, [[0, 0], [100, 100]])
    await menu(page, 'Capa', 'Máscara desde la selección')
    expect((await composite(page, 50, 50))[3]).toBe(255)
    expect((await composite(page, 200, 200))[3]).toBe(0)
    await menu(page, 'Capa', 'Aplicar máscara')
    expect(await page.evaluate(() => window.__pigmento.doc.activeLayer!.mask)).toBeNull()
    expect(await page.evaluate(() => { const l = window.__pigmento.doc.activeLayer!; return l.kind === 'raster' ? l.pixels.getPixel(200, 200)[3] : -1 })).toBe(0)
    await undo(page)
    expect(await page.evaluate(() => !!window.__pigmento.doc.activeLayer!.mask)).toBe(true)
  })

  test('máscara de recorte: la capa de arriba solo se ve donde hay base', async ({ page }) => {
    await start(page)
    await page.getByLabel('Nueva capa', { exact: true }).click()
    await tool(page, 'Marco rectangular')
    await drag(page, [[0, 0], [100, 100]])
    await fillFg(page, [0, 255, 0])
    await page.keyboard.press('Control+d')
    await page.getByLabel('Nueva capa', { exact: true }).click()
    await fillFg(page, [255, 0, 0])
    await page.keyboard.press('Control+Alt+g')
    expect(await composite(page, 50, 50)).toEqual([255, 0, 0, 255])
    expect(await composite(page, 200, 200)).toEqual([255, 255, 255, 255])
    await undo(page)
    expect(await composite(page, 200, 200)).toEqual([255, 0, 0, 255])
  })

  test('grupos: agrupar, opacidad, paso a través vs aislado, desagrupar', async ({ page }) => {
    await start(page)
    await page.getByLabel('Nueva capa', { exact: true }).click()
    await fillFg(page, [255, 0, 0])
    await page.evaluate(() => window.__pigmento.setLayer(window.__pigmento.doc.activeLayerId!, { blendMode: 'multiply' }))
    await page.keyboard.press('Control+g')
    expect(await page.evaluate(() => window.__pigmento.doc.layers.map(l => l.kind))).toEqual(['raster', 'group'])
    // Paso a través: multiplicar contra el fondo blanco = rojo
    expect(await composite(page, 10, 10)).toEqual([255, 0, 0, 255])
    // Aislado: el multiplicar se resuelve dentro del grupo (sobre transparente) → rojo igual; opacidad 50 % → rosa
    await page.evaluate(() => window.__pigmento.setLayer(window.__pigmento.doc.activeLayerId!, { passThrough: false, opacity: 0.5 }))
    const c = await composite(page, 10, 10)
    expect(c[0]).toBe(255); expect(c[1]).toBeGreaterThan(120); expect(c[1]).toBeLessThan(135)
    await page.keyboard.press('Control+Shift+g')
    expect(await page.evaluate(() => window.__pigmento.doc.layers.map(l => l.kind))).toEqual(['raster', 'raster'])
    await undo(page)
    expect(await page.evaluate(() => window.__pigmento.doc.layers.map(l => l.kind))).toEqual(['raster', 'group'])
    await page.screenshot({ path: 'docs/capturas/fase-2-grupos.png' })
  })
})

test('capas de ajuste: los 5 tipos coinciden con la referencia en CPU', async ({ page }) => {
  await start(page, 256, 1, 'transparent')
  const adjustments: Adjustment[] = [
    { ...defaultAdjustment('brightnessContrast'), brightness: 40, contrast: 30 } as Adjustment,
    { ...(defaultAdjustment('levels') as Extract<Adjustment, { type: 'levels' }>), rgb: { inBlack: 20, inWhite: 230, gamma: 1.4, outBlack: 10, outWhite: 240 } },
    { ...(defaultAdjustment('curves') as Extract<Adjustment, { type: 'curves' }>), rgb: [[0, 0], [64, 40], [192, 220], [255, 255]], r: [[0, 20], [255, 235]] },
    { type: 'hueSaturation', hue: 60, saturation: 40, lightness: -20 },
    { type: 'colorBalance', shadows: [30, -20, 10], midtones: [-40, 20, 50], highlights: [10, 10, -30], preserveLuminosity: true },
  ]
  const res = await page.evaluate(async adjs => {
    const ed = window.__pigmento
    const docMod = '/src/core/document.ts', surfMod = '/src/core/surface.ts'
    const { newAdjustmentLayer } = await import(/* @vite-ignore */ docMod)
    const { TileRecorder } = await import(/* @vite-ignore */ surfMod)
    const base = ed.doc.layers[0]! as { pixels: { writeRect: (r: unknown, d: Uint8ClampedArray, rec: unknown) => void } }
    const d = new Uint8ClampedArray(256 * 4)
    for (let x = 0; x < 256; x++) d.set([x, (x * 7) % 256, 255 - x, 255], x * 4)
    base.pixels.writeRect({ x: 0, y: 0, w: 256, h: 1 }, d, new TileRecorder())
    const out: number[][] = []
    for (const a of adjs) {
      const l = newAdjustmentLayer('aj', a)
      ed.doc.layers.splice(1, 1, l)
      ed.doc.emit({ all: true })
      out.push([...ed.renderer!.compositor.readRegion({ x: 0, y: 0, w: 256, h: 1 })])
    }
    return { out, src: [...d] }
  }, adjustments)
  adjustments.forEach((a, k) => {
    let worst = 0
    for (let x = 0; x < 256; x++) {
      const c = res.src.slice(x * 4, x * 4 + 3).map(v => v / 255) as [number, number, number]
      const ref = applyAdjustment(a, c).map(v => v * 255)
      for (let ch = 0; ch < 3; ch++) worst = Math.max(worst, Math.abs(ref[ch]! - res.out[k]![x * 4 + ch]!))
    }
    expect.soft(worst, a.type).toBeLessThanOrEqual(2)
  })
})

test('capa de ajuste desde el menú, editar en el panel y deshacer', async ({ page }) => {
  await start(page)
  await page.evaluate(() => window.__pigmento.setFg([100, 100, 100]))
  await page.keyboard.press('Alt+Backspace')
  await menu(page, 'Capa', 'Ajuste: Brillo/contraste')
  await page.getByRole('spinbutton', { name: 'Brillo' }).fill('100')
  expect((await composite(page, 10, 10))[0]).toBeGreaterThan(130)
  await undo(page)
  expect((await composite(page, 10, 10))[0]).toBe(100)
  await page.screenshot({ path: 'docs/capturas/fase-2-ajuste.png' })
})

test.describe('selección avanzada', () => {
  test('varita mágica: selecciona la zona parecida y deshace', async ({ page }) => {
    await start(page)
    await tool(page, 'Marco rectangular')
    await drag(page, [[0, 0], [150, 300]])
    await fillFg(page, [0, 0, 0])
    await page.keyboard.press('Control+d')
    await tool(page, 'Varita mágica')
    await click(page, 50, 50)
    expect(await sel(page, 100, 100)).toBe(255)
    expect(await sel(page, 300, 100)).toBe(0)
    await undo(page)
    expect(await page.evaluate(() => window.__pigmento.doc.selection)).toBeNull()
  })

  test('selección rápida: crece por color parecido y deshace', async ({ page }) => {
    await start(page)
    await tool(page, 'Marco rectangular')
    await drag(page, [[200, 0], [400, 300]])
    await fillFg(page, [30, 60, 200])
    await page.keyboard.press('Control+d')
    await tool(page, 'Selección rápida')
    await drag(page, [[300, 150], [320, 160]])
    expect(await sel(page, 380, 20)).toBe(255)
    expect(await sel(page, 150, 150)).toBe(0)
    await undo(page)
    expect(await sel(page, 380, 20)).toBe(0)
  })

  test('lazo poligonal: clics y Enter', async ({ page }) => {
    await start(page)
    await tool(page, 'Lazo poligonal')
    for (const [x, y] of [[50, 50], [300, 50], [300, 250]] as const) await click(page, x, y)
    await page.keyboard.press('Enter')
    expect(await sel(page, 250, 100)).toBe(255)
    expect(await sel(page, 60, 200)).toBe(0)
    await undo(page)
    expect(await sel(page, 250, 100)).toBe(0)
  })

  test('invertir, expandir, contraer y calar', async ({ page }) => {
    await start(page)
    await tool(page, 'Marco rectangular')
    await drag(page, [[100, 100], [200, 200]])
    await page.keyboard.press('Control+Shift+i')
    expect([await sel(page, 150, 150), await sel(page, 50, 50)]).toEqual([0, 255])
    await undo(page)
    for (const [item, x, expected] of [['Expandir…', 202, 255], ['Contraer…', 102, 0]] as const) {
      await menu(page, 'Selección', item)
      await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click()
      await expect.poll(() => sel(page, x, 150)).toBe(expected)
      await undo(page)
    }
    await page.keyboard.press('Shift+F6')
    await page.getByRole('dialog').getByRole('button', { name: 'Aceptar' }).click()
    await expect.poll(async () => { const v = await sel(page, 100, 150); return v > 60 && v < 200 }).toBe(true)
    expect(await historyLabels(page)).toEqual(['Marco rectangular', 'Calar selección'])
  })
})

test('transformación libre: escalar, rotar y perspectiva con deshacer', async ({ page }) => {
  await start(page, 400, 300, 'transparent')
  await tool(page, 'Marco rectangular')
  await drag(page, [[100, 100], [200, 200]])
  await fillFg(page, [255, 0, 0])
  await page.keyboard.press('Control+d')
  await page.keyboard.press('Control+t')
  await expect.poll(() => page.evaluate(() => window.__pigmento.toolId)).toBe('transform')
  // Esquina inferior derecha de (200,200) a (300,250): escala no proporcional
  await drag(page, [[200, 200], [300, 250]])
  await page.keyboard.press('Enter')
  await expect.poll(() => composite(page, 280, 230)).toEqual([255, 0, 0, 255])
  expect((await composite(page, 90, 90))[3]).toBe(0)
  expect(await historyLabels(page)).toContain('Transformación libre')
  await undo(page)
  expect((await composite(page, 280, 230))[3]).toBe(0)
  // Rotar 45°: un punto que antes estaba fuera queda adentro
  await page.keyboard.press('Control+t')
  await drag(page, [[230, 150], [210, 210]], ['Shift']) // 45° desde el centro (150, 150)
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await composite(page, 150, 80))[3]).toBe(255)
  await undo(page)
  // Perspectiva
  await page.keyboard.press('Control+t')
  await page.getByRole('toolbar', { name: 'Opciones de herramienta' }).getByRole('combobox').selectOption('perspective')
  await drag(page, [[100, 100], [130, 100]])
  await page.screenshot({ path: 'docs/capturas/fase-2-transformar.png' })
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await composite(page, 105, 105))[3]).toBe(0)
  expect((await composite(page, 150, 190))[3]).toBe(255)
})

test.describe('filtros (worker, vista previa y deshacer)', () => {
  for (const [label, check] of [
    ['Desenfoque gaussiano…', (c: number[]) => c[0]! > 0 && c[0]! < 255],
    ['Desenfoque de movimiento…', (c: number[]) => c[0]! > 0 && c[0]! < 255],
    ['Enfocar (máscara de enfoque)…', (c: number[]) => c[0] === 0],
    ['Añadir ruido…', (c: number[]) => c[0] !== 128 || c[1] !== 128],
    ['Pixelar (mosaico)…', (c: number[]) => c[0]! > 0 && c[0]! < 255],
  ] as const) {
    test(label, async ({ page }) => {
      await start(page, 200, 100)
      await tool(page, 'Marco rectangular')
      await drag(page, [[0, 0], [100, 100]])
      await fillFg(page, label.startsWith('Añadir') ? [128, 128, 128] : [0, 0, 0])
      await page.keyboard.press('Control+d')
      const at: [number, number] = label.startsWith('Añadir') ? [50, 50] : label.startsWith('Enfocar') ? [99, 50] : [101, 50]
      const before = await composite(page, ...at)
      await menu(page, 'Filtro', label)
      const dlg = page.getByRole('dialog')
      if (label.startsWith('Pixelar')) await dlg.getByRole('slider').fill('8')
      await dlg.getByRole('button', { name: 'Aplicar' }).click()
      await expect.poll(async () => check(await composite(page, ...at)), { timeout: 10_000 }).toBe(true)
      await undo(page)
      expect(await composite(page, ...at)).toEqual(before)
    })
  }

  test('cancelar el filtro deja todo igual y sin historial', async ({ page }) => {
    await start(page, 200, 100)
    await fillFg(page, [10, 20, 30])
    await menu(page, 'Filtro', 'Añadir ruido…')
    await page.waitForTimeout(500)
    await page.getByRole('dialog').getByRole('button', { name: 'Cancelar' }).click()
    expect(await composite(page, 50, 50)).toEqual([10, 20, 30, 255])
    expect(await historyLabels(page)).toEqual(['Rellenar'])
  })
})

test('degradado lineal frontal → fondo y deshacer', async ({ page }) => {
  await start(page)
  await page.evaluate(() => { window.__pigmento.setFg([0, 0, 0]); window.__pigmento.setBg([255, 255, 255]) })
  await tool(page, 'Degradado')
  await drag(page, [[0, 150], [400, 150]])
  const mid = await composite(page, 200, 150)
  expect(mid[0]).toBeGreaterThan(110); expect(mid[0]).toBeLessThan(145)
  expect((await composite(page, 5, 10))[0]).toBeLessThan(10)
  await undo(page)
  expect(await composite(page, 200, 150)).toEqual([255, 255, 255, 255])
})

test('texto: crear, volver a editar y deshacer', async ({ page }) => {
  await start(page)
  await page.evaluate(() => window.__pigmento.setFg([200, 0, 0]))
  await tool(page, 'Texto')
  await click(page, 40, 60)
  const area = page.getByRole('textbox', { name: 'Texto' })
  await area.fill('Hola')
  await area.press('Control+Enter')
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.activeLayer?.name)).toBe('Hola')
  const red = await page.evaluate(() => { const l = window.__pigmento.doc.activeLayer!; return l.kind === 'raster' ? l.pixels.tiles.size > 0 && !!l.text : false })
  expect(red).toBe(true)
  await page.screenshot({ path: 'docs/capturas/fase-2-texto.png' })
  // Volver a editar
  const c = await toClient(page, 50, 75)
  await page.mouse.click(c.x, c.y)
  await area.fill('Chau')
  await area.press('Control+Enter')
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.activeLayer?.name)).toBe('Chau')
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.activeLayer?.name)).toBe('Hola')
  await undo(page)
  expect(await page.evaluate(() => window.__pigmento.doc.allLayers().length)).toBe(1)
})

test('rasterizar texto: después se puede pintar encima; deshacer vuelve a texto', async ({ page }) => {
  await start(page)
  await tool(page, 'Texto')
  await click(page, 40, 60)
  await page.getByRole('textbox', { name: 'Texto' }).fill('Hola')
  await page.getByRole('textbox', { name: 'Texto' }).press('Control+Enter')
  await expect.poll(() => page.evaluate(() => window.__pigmento.doc.activeLayer?.name)).toBe('Hola')
  // Sobre una capa de texto el pincel no pinta (avisa)
  await tool(page, 'Pincel')
  await drag(page, [[20, 200], [300, 200]])
  await expect(page.getByRole('contentinfo')).toContainText('capa de texto')
  expect(await historyLabels(page)).toEqual(['Texto'])
  await menu(page, 'Capa', 'Rasterizar (texto o forma)')
  await drag(page, [[20, 200], [300, 200]])
  expect(await historyLabels(page)).toEqual(['Texto', 'Rasterizar texto', 'Pincel'])
  await undo(page)
  await undo(page)
  expect(await page.evaluate(() => { const l = window.__pigmento.doc.activeLayer!; return l.kind === 'raster' && !!l.text })).toBe(true)
})
