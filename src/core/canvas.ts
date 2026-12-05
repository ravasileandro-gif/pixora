// Operaciones que cambian el lienzo entero: recortar, tamaño de lienzo, tamaño de imagen, acoplar, guías.
// Todas son un único paso reversible que guarda los datos de antes y de después de cada capa afectada.

import { newRasterLayer, type Layer, type PigmentoDocument, type RasterLayer, type ShapeSpec, type TextSpec } from './document'
import { command } from './history'
import type { PathData } from './path'
import { TileRecorder, clipSurface, translateSurface, type TiledSurface } from './surface'

export interface Guides { x: number[]; y: number[] }

interface LayerData { pixels?: TiledSurface; mask?: TiledSurface | null; text?: TextSpec; shape?: ShapeSpec }
export interface LayerChange { layer: Layer; before: LayerData; after: LayerData }

const take = (l: Layer): LayerData => ({ pixels: l.kind === 'raster' ? l.pixels : undefined, mask: l.mask, text: l.kind === 'raster' ? l.text : undefined, shape: l.kind === 'raster' ? l.shape : undefined })
function put(l: Layer, d: LayerData) {
  if (l.kind === 'raster') {
    if (d.pixels) l.pixels = d.pixels
    if (d.text) l.text = d.text; else delete l.text
    if (d.shape) l.shape = d.shape; else delete l.shape
  }
  if (d.mask !== undefined) l.mask = d.mask
}

/** Cambia datos de capas, tamaño, selección y guías en un solo paso. */
export function replaceDocData(doc: PigmentoDocument, label: string, changes: LayerChange[],
  o: { size?: [[number, number], [number, number]]; selection?: [TiledSurface | null, TiledSurface | null]; guides?: [Guides, Guides] } = {}) {
  const set = (d: PigmentoDocument, i: 0 | 1) => {
    for (const c of changes) put(c.layer, i ? c.after : c.before)
    if (o.size) [d.width, d.height] = o.size[i]
    if (o.selection) d.selection = o.selection[i]
    if (o.guides) d.guides = o.guides[i]
    d.emit({ all: true, structure: true, size: !!o.size, selection: !!o.selection })
  }
  const bytes = changes.reduce((n, c) => n + (c.after.pixels?.bytes ?? 0) + (c.before.pixels?.bytes ?? 0), 0)
  doc.history.run(command(label, d => set(d, 1), d => set(d, 0), bytes))
}

export const shiftPath = (p: PathData, dx: number, dy: number): PathData =>
  p.map(sp => ({ closed: sp.closed, points: sp.points.map(q => ({ x: q.x + dx, y: q.y + dy, inX: q.inX + dx, inY: q.inY + dy, outX: q.outX + dx, outY: q.outY + dy })) }))
export const scalePath = (p: PathData, kx: number, ky: number): PathData =>
  p.map(sp => ({ closed: sp.closed, points: sp.points.map(q => ({ x: q.x * kx, y: q.y * ky, inX: q.inX * kx, inY: q.inY * ky, outX: q.outX * kx, outY: q.outY * ky })) }))

/** Desplaza todo el contenido (dx, dy) y cambia el tamaño del lienzo. Con `clip`, borra lo que queda afuera. */
export function changeCanvas(doc: PigmentoDocument, label: string, w: number, h: number, dx: number, dy: number, clip: boolean) {
  const shift = (s: TiledSurface) => {
    const out = translateSurface(s, dx, dy)
    if (clip) clipSurface(out, { x: 0, y: 0, w, h }, new TileRecorder())
    return out
  }
  const changes: LayerChange[] = doc.allLayers().filter(l => l.kind === 'raster' || l.mask).map(l => {
    const before = take(l)
    const after: LayerData = {
      pixels: before.pixels ? shift(before.pixels) : undefined,
      mask: before.mask ? shift(before.mask) : before.mask,
      text: before.text ? { ...before.text, x: before.text.x + dx, y: before.text.y + dy } : undefined,
      shape: before.shape ? { ...before.shape, path: shiftPath(before.shape.path, dx, dy) } : undefined,
    }
    return { layer: l, before, after }
  })
  let sel = doc.selection ? shift(doc.selection) : null
  if (sel && !sel.tiles.size) sel = null
  replaceDocData(doc, label, changes, {
    size: [[doc.width, doc.height], [w, h]],
    selection: [doc.selection, sel],
    guides: [doc.guides, { x: doc.guides.x.map(g => g + dx), y: doc.guides.y.map(g => g + dy) }],
  })
}

/** Posición del contenido viejo según el ancla (0..1 en cada eje) al cambiar el tamaño del lienzo. */
export const anchorOffset = (oldW: number, oldH: number, w: number, h: number, ax: number, ay: number): [number, number] =>
  [Math.round((w - oldW) * ax), Math.round((h - oldH) * ay)]

/** Acoplar: reemplaza todas las capas por una con la imagen compuesta. */
export function flatten(doc: PigmentoDocument, composite: TiledSurface) {
  const before = doc.layers, beforeActive = doc.activeLayerId
  const layer: RasterLayer = newRasterLayer('Fondo', composite)
  doc.history.run(command('Acoplar imagen', d => {
    d.layers = [layer]; d.activeLayerId = layer.id; d.editTarget = 'pixels'
    d.emit({ all: true, structure: true })
  }, d => {
    d.layers = before; d.activeLayerId = beforeActive
    d.emit({ all: true, structure: true })
  }, composite.bytes))
}

/** Reemplaza las guías (agregar, mover, borrar). */
export function setGuides(doc: PigmentoDocument, guides: Guides, label: string) {
  const before = doc.guides
  doc.history.run(command(label, d => { d.guides = guides; d.emit({ structure: true }) }, d => { d.guides = before; d.emit({ structure: true }) }))
}
