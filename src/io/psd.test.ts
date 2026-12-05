import { initializeCanvas } from 'ag-psd'
import { describe, expect, it } from 'vitest'
import { defaultAdjustment } from '../core/adjust'
import { PigmentoDocument, newAdjustmentLayer, newGroup, newRasterLayer, type RasterLayer } from '../core/document'
import { fillMasked } from '../core/paint'
import { TileRecorder, TiledSurface } from '../core/surface'
import { exportPsd, importPsd } from './psd'

// En Node no hay canvas: ag-psd solo necesita crear ImageData (en el navegador usa el nativo)
initializeCanvas(() => { throw new Error('sin canvas en Node') }, (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData)

function sample() {
  const doc = new PigmentoDocument(300, 200)
  const bg = newRasterLayer('Fondo')
  fillMasked(bg.pixels, new TileRecorder(), doc.bounds, null, null, [250, 240, 230], 1)
  const a = newRasterLayer('Rojo')
  fillMasked(a.pixels, new TileRecorder(), { x: 20, y: 30, w: 100, h: 50 }, null, null, [200, 10, 10], 1)
  a.blendMode = 'multiply'; a.opacity = 0.8; a.clipped = false
  a.mask = new TiledSurface(1, 255)
  fillMasked(a.mask, new TileRecorder(), { x: 20, y: 30, w: 30, h: 50 }, null, null, [0, 0, 0], 1)
  a.effects = { dropShadow: { enabled: true, color: [0, 0, 0], opacity: 0.5, angle: 120, distance: 8, size: 6, spread: 10 }, stroke: { enabled: true, color: [0, 0, 255], opacity: 1, size: 3, position: 'outside' } }
  const t = newRasterLayer('Texto')
  t.text = { text: 'x', x: 0, y: 0, font: 'serif', size: 10, bold: false, italic: false, align: 'left', color: [0, 0, 0] }
  const adj = newAdjustmentLayer('Curvas', { ...defaultAdjustment('curves'), rgb: [[0, 0], [100, 140], [255, 255]] } as never)
  const g = newGroup('Grupo', [a, t, adj])
  g.passThrough = false; g.blendMode = 'screen'
  doc.layers.push(bg, g)
  return doc
}

describe('PSD', () => {
  it('exportar e importar conserva árbol, modos, opacidad, máscaras, ajustes, estilos y píxeles', () => {
    const doc = sample()
    const { data, report } = exportPsd(doc, new Uint8ClampedArray(300 * 200 * 4))
    expect(report.rasterized.some(r => r.includes('Texto'))).toBe(true)
    const { doc: back, report: r2 } = importPsd(data)
    expect([back.width, back.height]).toEqual([300, 200])
    const names = (d: PigmentoDocument) => d.allLayers().map(l => `${l.kind}:${l.name}:${l.blendMode}`)
    expect(names(back)).toEqual(names(doc))
    const ga = back.allLayers().find(l => l.name === 'Rojo') as RasterLayer
    expect(ga.opacity).toBeCloseTo(0.8, 2)
    expect(ga.pixels.getPixel(60, 50)).toEqual([200, 10, 10, 255])
    expect(ga.mask!.getPixel(25, 40)).toEqual([0])
    expect(ga.mask!.getPixel(200, 150)).toEqual([255])
    expect(ga.effects?.dropShadow?.distance).toBe(8)
    expect(ga.effects?.stroke?.color).toEqual([0, 0, 255])
    const adj = back.allLayers().find(l => l.kind === 'adjustment')
    expect(adj?.kind === 'adjustment' && adj.adjustment.type === 'curves' && adj.adjustment.rgb).toEqual([[0, 0], [100, 140], [255, 255]])
    expect(back.allLayers().find(l => l.kind === 'group')?.kind === 'group').toBe(true)
    expect(r2.lost).toEqual([])
  })

  it('un archivo que no es PSD da un error claro', () => {
    expect(() => importPsd(new TextEncoder().encode('no soy un psd').buffer as ArrayBuffer)).toThrow('No se pudo leer el PSD')
  })
})
