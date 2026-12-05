import { describe, expect, it } from 'vitest'
import { PigmentoDocument, newRasterLayer } from '../core/document'
import { fillMasked } from '../core/paint'
import { polygonMask, rectPoints } from '../core/selection'
import { TileRecorder } from '../core/surface'
import { loadProject, saveProject, validateHeader } from './project'

async function sample() {
  const doc = new PigmentoDocument(700, 300)
  const a = newRasterLayer('A'), b = newRasterLayer('B')
  fillMasked(a.pixels, new TileRecorder(), doc.bounds, null, null, [10, 20, 30], 1)
  fillMasked(b.pixels, new TileRecorder(), { x: 300, y: 0, w: 100, h: 100 }, null, null, [200, 100, 0], 0.5)
  b.blendMode = 'screen'; b.opacity = 0.7; b.visible = false; b.locked = true
  doc.layers.push(a, b)
  doc.activeLayerId = b.id
  doc.selection = polygonMask(rectPoints(5, 5, 50, 50), doc.bounds)
  return doc
}

describe('proyecto .pigmento', () => {
  it('guarda y vuelve a abrir sin perder nada', async () => {
    const doc = await sample()
    const back = await loadProject(await (await saveProject(doc)).arrayBuffer())
    expect([back.width, back.height, back.activeLayerId]).toEqual([700, 300, doc.activeLayerId])
    expect(back.layers.map(l => [l.name, l.blendMode, l.opacity, l.visible, l.locked])).toEqual(doc.layers.map(l => [l.name, l.blendMode, l.opacity, l.visible, l.locked]))
    for (let i = 0; i < 2; i++) {
      expect(back.layers[i]!.pixels.tiles.size).toBe(doc.layers[i]!.pixels.tiles.size)
      for (const [k, t] of doc.layers[i]!.pixels.tiles) expect(back.layers[i]!.pixels.tiles.get(k)!.data).toEqual(t.data)
    }
    expect(back.selection!.getPixel(20, 20)).toEqual([255])
  })

  it('rechaza archivos que no son de Pigmento, truncados o con encabezado manipulado', async () => {
    await expect(loadProject(new TextEncoder().encode('hola').buffer as ArrayBuffer)).rejects.toThrow('No es un archivo')
    const good = new Uint8Array(await (await saveProject(await sample())).arrayBuffer())
    await expect(loadProject(good.slice(0, good.length - 10).buffer)).rejects.toThrow()
    expect(() => validateHeader({ app: 'pigmento', version: 1, width: 1e9, height: 10, format: 'rgba8', activeLayerId: null, layers: [], selection: null })).toThrow('tamaño')
    expect(() => validateHeader({ app: 'pigmento', version: 99, width: 1, height: 1, format: 'rgba8', activeLayerId: null, layers: [], selection: null })).toThrow('versión')
    expect(() => validateHeader({ app: 'pigmento', version: 1, width: 1, height: 1, format: 'rgba8', activeLayerId: null, selection: null,
      layers: [{ id: 'x', name: 'x', visible: true, locked: false, opacity: 1, blendMode: 'evil', tiles: [] }] })).toThrow('modo de fusión')
  })
})
