import { describe, expect, it } from 'vitest'
import { compositePixel } from './blend'
import { addLayer, commitPixels, deleteLayer, moveLayer, setLayerProps } from './commands'
import { PigmentoDocument, newRasterLayer } from './document'
import { Stroke, fillMasked, floodMask, type BrushOptions } from './paint'
import { combineSelection, contentBounds, ellipsePoints, fullMask, maskAt, polygonMask, rectPoints } from './selection'
import { TILE, TileRecorder, TiledSurface, clipSurface, tileKey, translateSurface } from './surface'

const brush = (o: Partial<BrushOptions> = {}): BrushOptions => ({
  size: 20, hardness: 1, opacity: 1, spacing: 0.25, pressureSize: false, pressureOpacity: false, erase: false, aliased: false, color: [255, 0, 0], ...o,
})

function docWithLayer(w = 600, h = 400) {
  const doc = new PigmentoDocument(w, h)
  const layer = newRasterLayer('Capa 1')
  doc.layers.push(layer)
  doc.activeLayerId = layer.id
  return { doc, layer }
}

describe('TiledSurface', () => {
  it('lee y escribe rectángulos que cruzan tiles, y no crea tiles vacíos', () => {
    const s = new TiledSurface(4)
    const r = { x: 250, y: 250, w: 10, h: 10 }
    const data = new Uint8ClampedArray(10 * 10 * 4).fill(200)
    s.writeRect(r, data, new TileRecorder())
    expect(s.tiles.size).toBe(4)
    expect(s.getPixel(255, 255)).toEqual([200, 200, 200, 200])
    expect(s.getPixel(256, 256)).toEqual([200, 200, 200, 200])
    expect(s.getPixel(249, 249)).toEqual([0, 0, 0, 0])
    expect(s.readRect(r)).toEqual(data)
    s.writeRect({ x: 2000, y: 2000, w: 5, h: 5 }, new Uint8ClampedArray(100), new TileRecorder())
    expect(s.tiles.size).toBe(4)
  })

  it('admite coordenadas negativas (píxeles fuera del lienzo)', () => {
    const s = new TiledSurface(4)
    s.writeRect({ x: -3, y: -3, w: 1, h: 1 }, new Uint8ClampedArray([1, 2, 3, 4]), new TileRecorder())
    expect(s.getPixel(-3, -3)).toEqual([1, 2, 3, 4])
  })

  it('traslada y recorta', () => {
    const s = new TiledSurface(4)
    s.writeRect({ x: 0, y: 0, w: 1, h: 1 }, new Uint8ClampedArray([9, 9, 9, 255]), new TileRecorder())
    const t = translateSurface(s, 300, 5)
    expect(t.getPixel(300, 5)).toEqual([9, 9, 9, 255])
    expect(t.getPixel(0, 0)).toEqual([0, 0, 0, 0])
    clipSurface(t, { x: 0, y: 0, w: 100, h: 100 }, new TileRecorder())
    expect(t.tiles.size).toBe(0)
  })
})

describe('historial y copy-on-write', () => {
  it('rehacer un paso viejo después de otra edición sobre el mismo tile devuelve el contenido correcto', () => {
    const { doc, layer } = docWithLayer()
    const paint = (v: number) => {
      const rec = new TileRecorder()
      rec.mutable(layer.pixels, 0, 0).fill(v)
      commitPixels(doc, 'p' + v, rec)
    }
    paint(10); paint(20); paint(30)
    doc.history.undo(); doc.history.undo(); doc.history.undo()
    expect(layer.pixels.tiles.size).toBe(0)
    doc.history.redo()
    expect(layer.pixels.getPixel(5, 5)[0]).toBe(10)
    doc.history.redo(); doc.history.redo()
    expect(layer.pixels.getPixel(5, 5)[0]).toBe(30)
    doc.history.goto(1)
    expect(layer.pixels.getPixel(5, 5)[0]).toBe(10)
  })

  it('un paso nuevo descarta el rehacer y respeta el máximo de pasos', () => {
    const { doc, layer } = docWithLayer()
    doc.history.maxSteps = 3
    for (let i = 1; i <= 5; i++) setLayerProps(doc, layer.id, i % 2 ? { name: 'n' + i } : { visible: i % 4 === 0 })
    expect(doc.history.stack.length).toBe(3)
    expect(doc.history.dropped).toBe(2)
    doc.history.undo()
    setLayerProps(doc, layer.id, { locked: true })
    expect(doc.history.canRedo).toBe(false)
  })

  it('arrastrar el deslizador de opacidad deja un solo paso', () => {
    const { doc, layer } = docWithLayer()
    for (const o of [0.9, 0.7, 0.5]) setLayerProps(doc, layer.id, { opacity: o })
    expect(doc.history.stack.length).toBe(1)
    expect(layer.opacity).toBe(0.5)
    doc.history.undo()
    expect(layer.opacity).toBe(1)
    doc.history.redo()
    expect(layer.opacity).toBe(0.5)
  })

  it('crear, borrar y reordenar capas son reversibles', () => {
    const { doc, layer } = docWithLayer()
    const b = newRasterLayer('B')
    addLayer(doc, b)
    expect(doc.layers.map(l => l.name)).toEqual(['Capa 1', 'B'])
    moveLayer(doc, b.id, 0)
    expect(doc.layers.map(l => l.name)).toEqual(['B', 'Capa 1'])
    deleteLayer(doc, layer.id)
    expect(doc.layers.map(l => l.name)).toEqual(['B'])
    doc.history.goto(0)
    expect(doc.layers.map(l => l.name)).toEqual(['Capa 1'])
    expect(doc.activeLayerId).toBe(layer.id)
  })
})

describe('pincel', () => {
  it('la opacidad es un techo: repasar dentro del mismo trazo no acumula', () => {
    const { doc, layer } = docWithLayer()
    const st = new Stroke(layer.pixels, brush({ opacity: 0.5 }), null, doc.bounds)
    for (let i = 0; i < 10; i++) st.addPoint(50 + (i % 2), 50, 1)
    expect(layer.pixels.getPixel(50, 50)[3]).toBe(128)
    commitPixels(doc, 'Pincel', st.rec)
    doc.history.undo()
    expect(layer.pixels.tiles.size).toBe(0)
  })

  it('interpola entre puntos alejados y respeta el borde del documento', () => {
    const { doc, layer } = docWithLayer()
    const st = new Stroke(layer.pixels, brush({ size: 10 }), null, doc.bounds)
    st.addPoint(10, 10, 1)
    st.addPoint(590, 10, 1)
    expect(layer.pixels.getPixel(300, 10)).toEqual([255, 0, 0, 255])
    const b = contentBounds(layer.pixels)!
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.x + b.w).toBeLessThanOrEqual(600)
  })

  it('la presión cambia el tamaño', () => {
    const { doc, layer } = docWithLayer()
    new Stroke(layer.pixels, brush({ size: 40, pressureSize: true }), null, doc.bounds).addPoint(100, 100, 0.25)
    expect(layer.pixels.getPixel(100 + 8, 100)[3]).toBe(0)
    expect(layer.pixels.getPixel(100 + 3, 100)[3]).toBe(255)
  })

  it('el borrador reduce el alfa y no pinta fuera de la selección', () => {
    const { doc, layer } = docWithLayer()
    fillMasked(layer.pixels, new TileRecorder(), doc.bounds, null, null, [0, 0, 255], 1)
    const sel = polygonMask(rectPoints(0, 0, 100, 100), doc.bounds)
    new Stroke(layer.pixels, brush({ size: 30, erase: true }), sel, doc.bounds).addPoint(100, 50, 1)
    expect(layer.pixels.getPixel(95, 50)[3]).toBe(0)
    expect(layer.pixels.getPixel(105, 50)[3]).toBe(255)
  })

  it('el lápiz no tiene antialias', () => {
    const { doc, layer } = docWithLayer()
    new Stroke(layer.pixels, brush({ size: 9, aliased: true }), null, doc.bounds).addPoint(50, 50, 1)
    const alphas = new Set<number>()
    for (let x = 40; x < 60; x++) alphas.add(layer.pixels.getPixel(x, 50)[3]!)
    expect([...alphas].sort()).toEqual([0, 255])
  })
})

describe('bote de pintura', () => {
  it('rellena solo la región contigua dentro de la tolerancia', () => {
    const w = 10, h = 10, src = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) { const p = (y * w + 5) * 4; src[p] = src[p + 1] = src[p + 2] = 0; src[p + 3] = 255 } // pared
    const m = floodMask(src, w, h, 1, 1, 0, true)
    expect(m[1 * w + 1]).toBe(255)
    expect(m[1 * w + 5]).toBe(0)
    expect(m[1 * w + 8]).toBe(0)
    expect(floodMask(src, w, h, 1, 1, 0, false)[1 * w + 8]).toBe(255)
  })
})

describe('selección', () => {
  it('rectángulo y elipse con el área esperada', () => {
    const clip = { x: 0, y: 0, w: 1000, h: 1000 }
    const area = (s: TiledSurface) => { let n = 0; for (const t of s.tiles.values()) for (const v of t.data) n += v / 255; return n }
    expect(area(polygonMask(rectPoints(10, 10, 110, 60), clip))).toBeCloseTo(5000, -1)
    expect(area(polygonMask(ellipsePoints(0, 0, 400, 400), clip))).toBeCloseTo(Math.PI * 200 * 200, -3)
  })

  it('sumar, restar e intersecar', () => {
    const clip = { x: 0, y: 0, w: 1000, h: 1000 }
    const a = polygonMask(rectPoints(0, 0, 100, 100), clip), b = polygonMask(rectPoints(50, 0, 150, 100), clip)
    const add = combineSelection(a, b, 'add')!
    expect(maskAt(add, 120, 50)).toBe(255)
    const sub = combineSelection(a, b, 'subtract')!
    expect([maskAt(sub, 20, 50), maskAt(sub, 70, 50)]).toEqual([255, 0])
    const inter = combineSelection(a, b, 'intersect')!
    expect([maskAt(inter, 20, 50), maskAt(inter, 70, 50)]).toEqual([0, 255])
    expect(combineSelection(a, polygonMask(rectPoints(500, 500, 600, 600), clip), 'intersect')).toBeNull()
  })

  it('seleccionar todo cubre exacto el documento', () => {
    const s = fullMask(300, 300)
    expect(maskAt(s, 299, 299)).toBe(255)
    expect(maskAt(s, 300, 10)).toBe(0)
    expect(s.tiles.get(tileKey(1, 1))!.data[(43) * TILE + 43]).toBe(255)
  })
})

describe('modos de fusión (CPU)', () => {
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 3))
  it('normal, multiplicar, trama y superponer con valores conocidos', () => {
    const b = [0.5, 0.2, 1, 1], s = [0.4, 0.4, 0.4, 1]
    near(compositePixel(b, s, 'normal', 1), [0.4, 0.4, 0.4, 1])
    near(compositePixel(b, s, 'multiply', 1), [0.2, 0.08, 0.4, 1])
    near(compositePixel(b, s, 'screen', 1), [0.7, 0.52, 1, 1])
    near(compositePixel(b, s, 'overlay', 1), [0.4, 0.16, 1, 1])
  })
  it('sobre un fondo transparente cualquier modo es normal', () => {
    near(compositePixel([0, 0, 0, 0], [0.4, 0.5, 0.6, 1], 'multiply', 0.5), [0.4, 0.5, 0.6, 0.5])
  })
  it('opacidad y alfa parcial', () => {
    near(compositePixel([1, 1, 1, 1], [0, 0, 0, 1], 'normal', 0.25), [0.75, 0.75, 0.75, 1])
  })
})
