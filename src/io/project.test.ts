import { describe, expect, it } from 'vitest'
import { defaultAdjustment } from '../core/adjust'
import { PigmentoDocument, newAdjustmentLayer, newGroup, newRasterLayer, type RasterLayer } from '../core/document'
import { fillMasked } from '../core/paint'
import { polygonMask, rectPoints } from '../core/selection'
import { TileRecorder, TiledSurface } from '../core/surface'
import { loadProject, saveProject, validateHeader } from './project'

async function sample() {
  const doc = new PigmentoDocument(700, 300)
  const a = newRasterLayer('A'), b = newRasterLayer('B')
  fillMasked(a.pixels, new TileRecorder(), doc.bounds, null, null, [10, 20, 30], 1)
  fillMasked(b.pixels, new TileRecorder(), { x: 300, y: 0, w: 100, h: 100 }, null, null, [200, 100, 0], 0.5)
  b.blendMode = 'screen'; b.opacity = 0.7; b.visible = false; b.locked = true; b.clipped = true
  b.mask = new TiledSurface(1, 255)
  fillMasked(b.mask, new TileRecorder(), { x: 0, y: 0, w: 50, h: 50 }, null, null, [0, 0, 0], 1)
  b.text = { text: 'Hola', x: 5, y: 6, font: 'serif', size: 30, bold: true, italic: false, align: 'left', color: [1, 2, 3] }
  const adj = newAdjustmentLayer('Curvas', { ...defaultAdjustment('curves'), rgb: [[0, 0], [128, 160], [255, 255]] } as never)
  const g = newGroup('G', [b, adj])
  g.passThrough = false
  doc.layers.push(a, g)
  doc.activeLayerId = b.id
  doc.selection = polygonMask(rectPoints(5, 5, 50, 50), doc.bounds)
  return doc
}

describe('proyecto .pigmento', () => {
  it('guarda y vuelve a abrir sin perder nada (grupos, máscaras, recorte, ajustes, texto)', async () => {
    const doc = await sample()
    const back = await loadProject(await (await saveProject(doc)).arrayBuffer())
    expect([back.width, back.height, back.activeLayerId]).toEqual([700, 300, doc.activeLayerId])
    const strip = (d: PigmentoDocument) => d.allLayers().map(l => ({ ...l, pixels: undefined, mask: l.mask ? l.mask.fill : null, children: undefined }))
    expect(strip(back)).toEqual(strip(doc))
    const ra = (d: PigmentoDocument) => d.allLayers().filter((l): l is RasterLayer => l.kind === 'raster')
    for (const [i, l] of ra(doc).entries()) for (const [k, t] of l.pixels.tiles) expect(ra(back)[i]!.pixels.tiles.get(k)!.data).toEqual(t.data)
    const bb = back.layerById(doc.activeLayerId)!
    expect(bb.mask!.getPixel(10, 10)).toEqual([0])
    expect(bb.mask!.getPixel(400, 200)).toEqual([255])
    expect(back.selection!.getPixel(20, 20)).toEqual([255])
  })

  it('abre proyectos v1 (capas planas)', () => {
    const h = validateHeader({ app: 'pigmento', version: 1, width: 10, height: 10, format: 'rgba8', activeLayerId: 'x', selection: null,
      layers: [{ id: 'x', name: 'x', visible: true, locked: false, opacity: 1, blendMode: 'normal', tiles: [] }] })
    expect(h.layers[0]!.kind).toBe('raster')
  })

  it('rechaza archivos que no son de Pigmento, truncados o con encabezado manipulado', async () => {
    await expect(loadProject(new TextEncoder().encode('hola').buffer as ArrayBuffer)).rejects.toThrow('No es un archivo')
    const good = new Uint8Array(await (await saveProject(await sample())).arrayBuffer())
    await expect(loadProject(good.slice(0, good.length - 10).buffer)).rejects.toThrow()
    const base = { app: 'pigmento', version: 2, width: 1, height: 1, format: 'rgba8', activeLayerId: null, selection: null }
    const layer = { kind: 'raster', id: 'x', name: 'x', visible: true, locked: false, opacity: 1, blendMode: 'normal', maskEnabled: true, clipped: false, mask: null, tiles: [] }
    expect(() => validateHeader({ ...base, width: 1e9, layers: [] })).toThrow('tamaño')
    expect(() => validateHeader({ ...base, version: 99, layers: [] })).toThrow('versión')
    expect(() => validateHeader({ ...base, layers: [{ ...layer, blendMode: 'evil' }] })).toThrow('modo de fusión')
    expect(() => validateHeader({ ...base, layers: [{ ...layer, kind: 'adjustment', adjustment: { type: 'nada' } }] })).toThrow('ajuste')
    expect(() => validateHeader({ ...base, layers: [{ ...layer, mask: { fill: 7, tiles: [] } }] })).toThrow('máscara')
    expect(() => validateHeader({ ...base, layers: [{ ...layer, text: { text: 1 } }] })).toThrow('texto')
  })
})
