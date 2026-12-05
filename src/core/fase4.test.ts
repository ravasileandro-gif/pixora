import { describe, expect, it } from 'vitest'
import { validateMacros } from '../app/macros'
import { anchorOffset, changeCanvas, flatten } from './canvas'
import { PigmentoDocument, newRasterLayer } from './document'
import { Stroke, fillMasked, type BrushOptions } from './paint'
import { rectPath } from './path'
import { TileRecorder, TiledSurface } from './surface'

const brush = (o: Partial<BrushOptions> = {}): BrushOptions => ({
  size: 40, hardness: 1, opacity: 1, spacing: 0.25, pressureSize: false, pressureOpacity: false, erase: false, aliased: false, color: [0, 0, 0], ...o,
})
const alphaRow = (s: TiledSurface, y: number, x0: number, x1: number) => { const r: number[] = []; for (let x = x0; x < x1; x++) r.push(s.getPixel(x, y)[3]!); return r }

describe('dinámicas de pincel', () => {
  it('la misma semilla da el mismo trazo; otra semilla, otro', () => {
    const run = (seed: number) => {
      const s = new TiledSurface(4)
      const st = new Stroke(s, brush({ sizeJitter: 0.8, scatter: 0.5, opacityJitter: 0.5, seed }), null, { x: 0, y: 0, w: 400, h: 200 })
      st.addPoint(20, 100, 1); st.addPoint(380, 100, 1)
      return s.readRect({ x: 0, y: 0, w: 400, h: 200 })
    }
    expect(run(7)).toEqual(run(7))
    expect(run(7)).not.toEqual(run(8))
  })

  it('redondez y ángulo: punta elíptica', () => {
    const s = new TiledSurface(4)
    new Stroke(s, brush({ roundness: 0.25 }), null, { x: 0, y: 0, w: 200, h: 200 }).addPoint(100, 100, 1)
    expect(s.getPixel(115, 100)[3]).toBe(255) // ancho: radio 20
    expect(s.getPixel(100, 110)[3]).toBe(0)   // alto: radio 5
    const t = new TiledSurface(4)
    new Stroke(t, brush({ roundness: 0.25, angle: 90 }), null, { x: 0, y: 0, w: 200, h: 200 }).addPoint(100, 100, 1)
    expect(t.getPixel(100, 115)[3]).toBe(255)
    expect(t.getPixel(110, 100)[3]).toBe(0)
  })

  it('con flujo bajo, repasar acumula hasta la opacidad', () => {
    const s = new TiledSurface(4)
    const st = new Stroke(s, brush({ flow: 0.2, spacing: 0.05 }), null, { x: 0, y: 0, w: 200, h: 200 })
    st.addPoint(100, 100, 1)
    const once = s.getPixel(100, 100)[3]!
    for (let i = 0; i < 30; i++) st.addPoint(100 + (i % 2), 100, 1)
    expect(once).toBeLessThan(80)
    expect(s.getPixel(100, 100)[3]).toBeGreaterThan(200)
    expect(alphaRow(s, 100, 70, 72).every(a => a === 0)).toBe(true)
  })
})

describe('lienzo', () => {
  it('cambiar el lienzo mueve píxeles, texto, forma, selección y guías; se deshace', () => {
    const doc = new PigmentoDocument(100, 100)
    const l = newRasterLayer('A')
    fillMasked(l.pixels, new TileRecorder(), { x: 10, y: 10, w: 5, h: 5 }, null, null, [1, 2, 3], 1)
    l.text = { text: 't', x: 10, y: 20, font: 'serif', size: 10, bold: false, italic: false, align: 'left', color: [0, 0, 0] }
    const sh = newRasterLayer('B')
    sh.shape = { path: rectPath(0, 0, 10, 10), fill: [0, 0, 0], stroke: null, strokeWidth: 0 }
    doc.layers.push(l, sh)
    doc.guides = { x: [50], y: [] }
    const [dx, dy] = anchorOffset(100, 100, 200, 120, 0.5, 0.5)
    expect([dx, dy]).toEqual([50, 10])
    changeCanvas(doc, 'Tamaño de lienzo', 200, 120, dx, dy, true)
    expect([doc.width, doc.height]).toEqual([200, 120])
    expect(l.pixels.getPixel(60, 20)).toEqual([1, 2, 3, 255])
    expect([l.text!.x, l.text!.y]).toEqual([60, 30])
    expect(sh.shape!.path[0]!.points[0]!.x).toBe(50)
    expect(doc.guides.x).toEqual([100])
    doc.history.undo()
    expect([doc.width, l.text!.x, doc.guides.x[0], l.pixels.getPixel(10, 10)[3]]).toEqual([100, 10, 50, 255])
  })

  it('acoplar reemplaza las capas y se deshace', () => {
    const doc = new PigmentoDocument(10, 10)
    doc.layers.push(newRasterLayer('A'), newRasterLayer('B'))
    flatten(doc, new TiledSurface(4))
    expect(doc.layers.map(l => l.name)).toEqual(['Fondo'])
    doc.history.undo()
    expect(doc.layers.map(l => l.name)).toEqual(['A', 'B'])
  })
})

describe('acciones', () => {
  it('valida acciones importadas y rechaza pasos desconocidos o con parámetros raros', () => {
    const ok = validateMacros([{ id: 'x', name: 'Web', steps: [{ op: 'imageSize', w: 800, h: 600, keep: true }, { op: 'filter', name: 'sharpen', params: { amount: 80, radius: 1, threshold: 0 } }] }])
    expect(ok[0]!.steps).toHaveLength(2)
    expect(() => validateMacros([{ name: 'x', steps: [{ op: 'borrarTodo' }] }])).toThrow()
    expect(() => validateMacros([{ name: 'x', steps: [{ op: 'imageSize', w: 1e9, h: 1, keep: false }] }])).toThrow()
    expect(() => validateMacros([{ name: 'x', steps: [{ op: 'layerProps', props: { evil: 1 } }] }])).toThrow()
    expect(() => validateMacros({ no: 'lista' })).toThrow()
  })
})
