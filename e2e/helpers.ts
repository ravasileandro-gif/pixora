import { expect, type Page } from '@playwright/test'
import type { Editor } from '../src/app/editor'

declare global { interface Window { __pigmento: Editor } }

/** Abre la app con un documento nuevo (sin diálogo de recuperación). */
export async function start(page: Page, w = 400, h = 300, fill: 'white' | 'transparent' = 'white') {
  await page.goto('/')
  await page.evaluate(async () => { const root = await navigator.storage.getDirectory(); await root.removeEntry('autosave', { recursive: true }).catch(() => {}) })
  await page.reload()
  await expect(page.getByTestId('lienzo-entrada')).toBeVisible()
  await page.evaluate(([w, h, fill]) => { window.__pigmento.newDocument(w as number, h as number, fill as 'white'); window.__pigmento.zoomActual() }, [w, h, fill])
}

/** Coordenadas de pantalla (CSS) de un píxel del documento. */
export async function toClient(page: Page, x: number, y: number) {
  return page.evaluate(([x, y]) => {
    const ed = window.__pigmento, v = ed.renderer!.view
    const r = document.querySelector('[data-testid=lienzo-entrada]')!.getBoundingClientRect()
    const dpr = v.width / r.width
    const [sx, sy] = v.toScreen(x!, y!)
    return { x: r.left + sx / dpr, y: r.top + sy / dpr }
  }, [x, y])
}

export async function drag(page: Page, pts: [number, number][], mods: ('Shift' | 'Alt')[] = []) {
  for (const m of mods) await page.keyboard.down(m)
  const first = await toClient(page, ...pts[0]!)
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (const p of pts.slice(1)) { const c = await toClient(page, ...p); await page.mouse.move(c.x, c.y, { steps: 8 }) }
  await page.mouse.up()
  for (const m of mods) await page.keyboard.up(m)
}

export async function click(page: Page, x: number, y: number, mods: ('Shift' | 'Alt')[] = []) {
  const c = await toClient(page, x, y)
  for (const m of mods) await page.keyboard.down(m)
  await page.mouse.click(c.x, c.y)
  for (const m of mods) await page.keyboard.up(m)
}

/** Píxel del compuesto (lo que se ve), RGBA 0..255. */
export const composite = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => [...window.__pigmento.renderer!.compositor.readRegion({ x: x!, y: y!, w: 1, h: 1 })], [x, y])

export const layerPixel = (page: Page, x: number, y: number) =>
  page.evaluate(([x, y]) => (window.__pigmento.doc.activeLayer as import('../src/core/document').RasterLayer).pixels.getPixel(x!, y!), [x, y])

export const historyLabels = (page: Page) => page.evaluate(() => window.__pigmento.doc.history.stack.slice(0, window.__pigmento.doc.history.index).map(c => c.label))

export async function tool(page: Page, label: string) { await page.getByRole('button', { name: label, exact: true }).click() }
export async function setOption(page: Page, label: string, value: number) {
  await page.getByRole('spinbutton', { name: label }).fill(String(value))
}
export const undo = (page: Page) => page.keyboard.press('Control+z')
export const redo = (page: Page) => page.keyboard.press('Control+Shift+z')
